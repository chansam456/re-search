from datetime import datetime, timezone
from pathlib import Path
import json

import feedparser
import httpx

import argparse
from tempfile import NamedTemporaryFile

from pipeline.merge import merge_papers
from pipeline.rank import rank_papers

def parse_arxiv(xml: bytes) -> list[dict]:
    feed = feedparser.parse(xml)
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

        for link in entry.get("links", []):
            if link.get("type") == "application/pdf" and link.get("href"):
                paper["pdfUrl"] = link.href.replace("http://", "https://", 1)
                break

        papers.append(paper)

    return papers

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

def main():
    parser = argparse.ArgumentParser(description="Refresh the arXiv feed")
    parser.add_argument(
        "--out", type=Path, default=Path("web/public/data/feed.json")
    )

    history = parser.add_mutually_exclusive_group()
    history.add_argument("--previous", type=Path)
    history.add_argument("--bootstrap", action="store_true")

    args = parser.parse_args()

    output = args.out
    previous = []

    if output.exists():
        data = json.loads(output.read_text(encoding="utf-8"))
        previous = data["items"]

    if not args.bootstrap:
        previous_path = args.previous if args.previous is not None else output
        data = json.loads(previous_path.read_text(encoding="utf-8"))
        previous = data["items"]
        if not isinstance(previous, list):
            raise ValueError(f"Expected an items list in {previous_path}")

    incoming = parse_arxiv(fetch_arxiv())
    if not incoming:
        raise RuntimeError("arXiv returned no papers...")

    # merge previous and incoming papers
    papers = merge_papers(previous, incoming)

    if not papers:
        raise RuntimeError("No recent papers found.")

    now = datetime.now(timezone.utc)
    papers = rank_papers(papers, now=now)
    feed = {
        "generatedAt": now.isoformat(),
        "items": papers,
    }

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(feed, indent=2) + "\n", encoding="utf-8")

    print(f"fetched {len(incoming)} papers")
    print(f"with {len(previous)} previously stored papers")
    print(f"wrote {len(papers)} papers to {output}")

if __name__ == "__main__":
    main()