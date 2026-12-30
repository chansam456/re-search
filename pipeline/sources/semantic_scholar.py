from collections import defaultdict
from datetime import date
from pathlib import Path
from random import Random

import httpx

from pipeline.config import DROPOUT, SAMPLES, POOL_LIMIT
from pipeline.merge import normalize
from pipeline.models import Result
from pipeline.sources.common import read, save

GRAPH = "https://api.semanticscholar.org/graph/v1/paper"
RECOMMEND = "https://api.semanticscholar.org/recommendations/v1/papers/"
FIELDS = "externalIds,title,abstract,authors,publicationDate,url,openAccessPdf"


def dropout_samples(seed_ids, edition_id):
    ids = sorted(set(seed_ids))
    if len(ids) < 2:
        return [ids] if ids else []
    samples = []
    for call in range(SAMPLES):
        rng = Random(f"research-v1/{edition_id}/{call}")
        size = len(ids) * (1 - DROPOUT)
        keep = int(size)
        if size > keep and rng.random() < size - keep:
            keep += 1
        samples.append(rng.sample(ids, keep))
    return samples


def paper_record(row):
    external = row.get("externalIds") or {}
    identifier = row["paperId"]
    ids = {"s2": identifier}
    if external.get("ArXiv"):
        ids["arxiv"] = external["ArXiv"]
    if external.get("DOI"):
        ids["doi"] = external["DOI"]
    paper = {
        "id": "s2:" + identifier, "externalIds": ids, "title": row["title"],
        "authors": [a["name"] for a in row.get("authors") or [] if a.get("name")],
        "url": f"https://www.semanticscholar.org/paper/{identifier}",
        "summary": row.get("abstract") or "", "evidence": [],
    }
    if row.get("publicationDate"):
        paper["publishedAt"] = row["publicationDate"] + "T00:00:00Z"
    pdf = (row.get("openAccessPdf") or {}).get("url")
    if pdf and pdf.startswith("https://"):
        paper["pdfUrl"] = pdf
    return paper


def load_legacy_seeds():
    return read(Path(__file__).parents[1] / "seeds.json", [])


def retrieve(client, now, cache, config, baseline=False):
    edition = now.date().isoformat()
    result = Result()
    resolved = read(cache / "seeds.json", {})
    missing = [seed for seed in config if seed["id"] not in resolved]
    if missing:
        try:
            rows = client.request(GRAPH + "/batch", params={"fields": FIELDS},
                                  json={"ids": ["ARXIV:" + s["id"] for s in missing]}).json()
            for seed, row in zip(missing, rows, strict=True):
                if row and row.get("paperId") and normalize(row.get("title") or "") == normalize(seed["title"]):
                    resolved[seed["id"]] = paper_record(row)
            save(cache / "seeds.json", resolved)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            result.errors.append(str(error))
    seeds = {}
    for item in config:
        seed = resolved.get(item["id"])
        if seed and normalize(seed["title"]) == normalize(item["title"]):
            seeds[seed["externalIds"]["s2"]] = seed
        else:
            result.errors.append("Unresolved seed " + item["id"])
    samples = dropout_samples(seeds, edition)
    if baseline and samples:
        samples = [sorted(seeds)] * len(samples)
    result.checkpoint = {"samples": samples, "seeds": list(seeds.values())}
    records = {}
    graph = defaultdict(set)

    def add(row, method, seed_ids, **extra):
        if not row or not row.get("title") or not row.get("paperId") or row["paperId"] in seeds:
            return
        identifier = row["paperId"]
        if identifier not in records:
            records[identifier] = paper_record(row)
        paper = records[identifier]
        evidence = {"source": "scholar", "method": method, "seedIds": seed_ids,
                    "firstSeen": edition, "url": paper["url"], **extra}
        if evidence not in paper["evidence"]:
            paper["evidence"].append(evidence)
        if method != "recommendation":
            graph[identifier].update(seed_ids)

    for call, sample in enumerate(samples):
        try:
            rows = client.request(RECOMMEND, params={"fields": FIELDS, "limit": POOL_LIMIT},
                                  json={"positivePaperIds": sample, "negativePaperIds": []}).json()
            for rank, row in enumerate(rows["recommendedPapers"], 1):
                add(row, "recommendation", sample, call=call, rank=rank)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            result.errors.append(str(error))

    for identifier, seed in sorted(seeds.items()):
        for endpoint, field, method in (("references", "citedPaper", "reference"),
                                        ("citations", "citingPaper", "followup")):
            path = cache / f"{identifier}-{endpoint}.json"
            stored = read(path, {})
            if not stored or (now.date() - date.fromisoformat(stored["date"])).days >= 7:
                try:
                    rows = client.request(f"{GRAPH}/{identifier}/{endpoint}",
                                          params={"fields": FIELDS, "limit": 100}).json()["data"]
                    stored = {"date": edition, "papers": [row[field] for row in rows]}
                    save(path, stored)
                except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
                    result.errors.append(str(error))
            for row in stored.get("papers", []):
                add(row, method, [identifier], seedTitle=seed["title"], seedUrl=seed["url"])

    incomplete = [key for key, paper in records.items() if not paper["authors"] or not paper["summary"]]
    for start in range(0, min(len(incomplete), 500), 100):
        try:
            rows = client.request(GRAPH + "/batch", params={"fields": FIELDS},
                                  json={"ids": incomplete[start:start + 100]}).json()
            for row in rows:
                if row and row.get("title") and row.get("paperId") in records:
                    old = records[row["paperId"]]
                    fresh = paper_record(row)
                    old.update({key: value for key, value in fresh.items() if value})
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
            result.errors.append(str(error))
            break
    for identifier, paper in records.items():
        if len(graph[identifier]) > 1:
            add({"paperId": identifier, "title": paper["title"]}, "bridge", sorted(graph[identifier]))
        paper["fusion"] = sum(1 / (60 + e["rank"]) for e in paper["evidence"] if "rank" in e)
        paper["links"] = len(graph[identifier])
    result.papers = list(records.values())
    return result
