from datetime import datetime, timezone
from pathlib import Path
import json

import feedparser
import httpx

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
            "max_results": 5,
        },
        timeout=15.0,
    )

    if response.status_code == 429:
        print("Retry-After:", response.headers.get("Retry-After"))

    response.raise_for_status()
    return response.content

def main():
    papers = parse_arxiv(fetch_arxiv())
    if not papers:
        raise RuntimeError("arXiv returned no papers...")

    feed = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "items": papers,
    }

    output = Path("web/public/data/feed.json")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(feed, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {len(papers)} papers to {output}")

if __name__ == "__main__":
    main()