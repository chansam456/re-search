"""Build bounded candidate pools and run the browser's selector under Node 24."""
from datetime import datetime, timezone
from itertools import zip_longest
import json
import math
from pathlib import Path
import subprocess

from pipeline.config import CATEGORIES, POOL_LIMIT, SETTINGS, VENUES
from pipeline.rank import match_topics


def shortlist(papers, bucket, edition, arxiv_categories=CATEGORIES):
    def priority(p):
        return (-len(p["tags"]), p["id"])

    if bucket == "arxiv":
        papers = sorted(papers, key=lambda p: p["publishedAt"], reverse=True)
        def arxiv_priority(paper):
            evidence = next(e for e in paper["evidence"] if e["source"] == "arxiv")
            return (evidence["firstSeen"] != edition, -len(paper["tags"]))
        papers.sort(key=arxiv_priority)
        groups = [[p for p in papers if category in p.get("categories", [])] for category in arxiv_categories]
        ordered = [p for row in zip_longest(*groups) for p in row if p] + papers
    elif bucket == "conference":
        papers = sorted(papers, key=priority)
        ordered = []
        for venue in VENUES:
            group = [p for p in papers if any(v["name"] == venue for v in p["venues"])]
            ordered.extend(group[:POOL_LIMIT // len(VENUES)])
        ordered.extend(papers)
    else:
        recommendations = sorted((p for p in papers if p.get("fusion")), key=lambda p: -p["fusion"])
        graph = sorted((p for p in papers if p.get("links")), key=lambda p: (-p["links"], *priority(p)))
        ordered = []
        for method in ("bridge", "reference", "followup"):
            ordered.extend([p for p in graph if any(e["method"] == method for e in p["evidence"])][:5])
        ordered.extend(recommendations + graph + papers)
    return list(dict.fromkeys(p["id"] for p in ordered))[:POOL_LIMIT]


def build_pool(merged, excluded, now, topics: dict[str, list[str]], arxiv_categories=CATEGORIES,
               *, enrich_conference_abstracts=None):
    groups = {source: [] for source in SETTINGS["weights"]}
    for paper in merged.values():
        if paper["id"] in excluded:
            continue
        paper["tags"] = match_topics(paper, topics)
        for source in {e["source"] for e in paper["evidence"]}:
            groups[source].append(paper)
    edition = now.date().isoformat()
    if enrich_conference_abstracts and groups["conference"]:
        # Bound proceedings requests by the preliminary conference shortlist.
        preliminary = shortlist(groups["conference"], "conference", edition)
        candidates = [merged[identifier] for identifier in preliminary]
        enrich_conference_abstracts(candidates)
        for paper in candidates:
            paper["tags"] = match_topics(paper, topics)

    lists = {name: shortlist(group, name, edition, arxiv_categories)
             for name, group in groups.items()}
    papers = {}
    for source, ids in lists.items():
        fusion = max([merged[i].get("fusion", 0) for i in ids] + [0]) or 1
        links = max([merged[i].get("links", 0) for i in ids] + [0]) or 1
        for identifier in ids:
            p = merged[identifier]
            papers[identifier] = p
            quality = min(1, len(p["tags"]) / 2)
            if source == "scholar":
                quality = max(p.get("fusion", 0) / fusion, p.get("links", 0) / links)
            recency = .5
            if p.get("publishedAt"):
                published = datetime.fromisoformat(p["publishedAt"]).astimezone(timezone.utc)
                age = max(0, (now - published).total_seconds() / 86400)
                recency = 2 ** (-age / (3 if source == "arxiv" else 365))
            p.setdefault("signals", {})[source] = [quality, recency]
    return {"editionId": now.date().isoformat(), "papers": papers, "lists": lists, "settings": SETTINGS}


def score_seeds(pool, seeds):
    def unit(paper):
        values = paper.get("embedding", [])
        norm = math.hypot(*values)
        return [x / norm for x in values] if norm else []

    vectors = [(seed.get("embeddingModel"), unit(seed)) for seed in seeds]
    for paper in pool["papers"].values():
        vector = unit(paper)
        if not vector:
            continue
        scores = [sum(a * b for a, b in zip(vector, other, strict=True))
                  for model, other in vectors
                  if model == paper.get("embeddingModel") and len(other) == len(vector)]
        if scores:
            top = sorted(scores, reverse=True)[:3]
            paper["curated"] = max(0, min(1, sum(top) / len(top)))


def select_edition(pool):
    script = """
        import { readFileSync } from 'node:fs'
        import { personalize } from './src/lib/ranking.ts'
        const pool = JSON.parse(readFileSync(0, 'utf8'))
        console.log(JSON.stringify(personalize(pool)))
    """
    result = subprocess.run(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", script],
        cwd=Path(__file__).resolve().parents[1] / "web",
        input=json.dumps(pool), capture_output=True, text=True,
    )
    if result.returncode:
        raise RuntimeError(result.stderr)
    return json.loads(result.stdout)
