from datetime import datetime, timedelta
import re
from xml.etree import ElementTree

import feedparser
import httpx

from pipeline.affiliations import AUTHOR_LIMIT
from pipeline.config import CATEGORIES
from pipeline.merge import normalize
from pipeline.models import Result


def parse_author_affiliations(xml: bytes) -> dict[str, list[list[str]]]:
    # feedparser flattens arXiv's author affiliation elements onto the entry.
    namespaces = {"atom": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}
    try:
        root = ElementTree.fromstring(xml)
    except ElementTree.ParseError:
        return {}

    affiliations = {}
    for entry in root.findall("atom:entry", namespaces):
        entry_id = entry.findtext("atom:id", namespaces=namespaces)
        if not entry_id:
            continue
        authors = entry.findall("atom:author", namespaces)[:AUTHOR_LIMIT]
        affiliations[entry_id.strip()] = [
            list(dict.fromkeys(
                node.text.strip()
                for node in author.findall("arxiv:affiliation", namespaces)
                if node.text and node.text.strip()
            ))
            for author in authors
        ]
    return affiliations


def parse_arxiv(xml: bytes) -> list[dict]:
    feed = feedparser.parse(xml)
    affiliations_by_entry = parse_author_affiliations(xml)
    papers = []

    for entry in feed.entries:
        url = entry.id # arxiv url
        version_id = url.split("/abs/", 1)[1]

        id, sep, version = version_id.rpartition("v")
        paper_id = version_id
        if sep and version.isdigit(): # assign the most basic paper id
            paper_id = id

        paper = {
            "id": paper_id,
            "title": entry.title,
            "summary": entry.summary,
            "authors": [author.name for author in entry.get("authors", [])],
            "publishedAt": entry.published,
            "categories": [tag.term for tag in entry.get("tags", [])],
            "url": url.replace("http://", "https://", 1),
        }
        affiliations = affiliations_by_entry.get(url, [])
        if len(affiliations) == len(paper["authors"][:AUTHOR_LIMIT]) and any(affiliations):
            paper["authorAffiliations"] = affiliations

        for link in entry.get("links", []):
            if link.get("type") == "application/pdf" and link.get("href"):
                paper["pdfUrl"] = link.href.replace("http://", "https://", 1)
                break

        papers.append(paper)

    return papers


def fetch_by_ids(client, ids):
    try:
        response = client.request("https://export.arxiv.org/api/query", params={
            "id_list": ",".join(sorted(ids)), "max_results": len(ids),
        })
        return parse_arxiv(response.content)
    except (httpx.HTTPError, ValueError, KeyError, AttributeError, IndexError):
        return []


def enrich_metadata(client, papers) -> dict[str, str]:
    by_id = {}
    for paper in papers:
        identifier = paper.get("externalIds", {}).get("arxiv")
        if identifier and paper.get("bucket") != "arxiv":
            by_id.setdefault(re.sub(r"v\d+$", "", identifier), []).append(paper)
    if not by_id:
        return {}
    pdfs = {}
    for record in fetch_by_ids(client, by_id):
        for paper in by_id.get(record["id"], []):
            if not record["authors"] or normalize(record["title"]) != normalize(paper["title"]):
                continue
            if any(venue["name"] == "NeurIPS" for venue in paper.get("venues", [])) and record["summary"].strip():
                paper["summary"] = record["summary"].strip()
            if paper["authors"] != record["authors"]:
                paper["authors"] = record["authors"]
                paper.pop("authorAffiliations", None)
                paper.pop("affiliationsAttemptedAt", None)
            if record.get("authorAffiliations"):
                known = paper.get("authorAffiliations", [])
                paper["authorAffiliations"] = [
                    found or (known[index] if index < len(known) else [])
                    for index, found in enumerate(record["authorAffiliations"])
                ]
            if record.get("pdfUrl"):
                pdfs[paper["id"]] = record["pdfUrl"]
    return pdfs


def fetch_arxiv() -> bytes:
    response = httpx.get(
        "https://export.arxiv.org/api/query",
        params={
            "search_query": "cat:cs.LG OR cat:cs.CL",
            "sortBy": "submittedDate",
            "sortOrder": "descending",
            "max_results": 50,
        },
        timeout=15.0,
    )

    if response.status_code == 429:
        print("Retry-After:", response.headers.get("Retry-After"))

    response.raise_for_status()
    return response.content


def retrieve(client, now, checkpoints, categories=CATEGORIES):
    result = Result(checkpoint=dict(checkpoints))
    seen = {}
    for category in categories:
        since = now - timedelta(days=7)
        if category in checkpoints:
            since = datetime.fromisoformat(checkpoints[category]) - timedelta(days=1)
        start = 0
        last_id = None
        try:
            while True:
                response = client.request("https://export.arxiv.org/api/query", params={
                    "search_query": f"cat:{category}", "sortBy": "submittedDate",
                    "sortOrder": "descending", "max_results": 200, "start": start,
                })
                batch = parse_arxiv(response.content)
                if not batch:
                    raise ValueError("empty Atom page")
                if batch[-1]["id"] == last_id:
                    raise ValueError("repeated Atom page")
                last_id = batch[-1]["id"]
                for paper in batch:
                    published = datetime.fromisoformat(paper["publishedAt"])
                    if since <= published <= now:
                        paper["externalIds"] = {"arxiv": paper["id"]}
                        paper["evidence"] = [{"source": "arxiv", "method": "submission",
                                              "url": paper["url"], "firstSeen": now.date().isoformat()}]
                        seen[paper["id"]] = paper
                start += len(batch)
                if len(batch) < 200 or datetime.fromisoformat(batch[-1]["publishedAt"]) < since:
                    result.checkpoint[category] = now.isoformat()
                    break
        except (httpx.HTTPError, KeyError, ValueError, AttributeError) as error:
            result.errors.append(f"{category}: {error}")
    result.papers = list(seen.values())
    return result
