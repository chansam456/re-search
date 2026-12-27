"""Keep fixed-seed comparisons in Actions artifacts, separate from publication."""
from pathlib import Path

from pipeline.sources.common import read, save


def metrics(feed, pool):
    picks = [p for p in feed["items"] if p["bucket"] == "scholar"]
    scholar = set(pool["lists"]["scholar"])
    others = set(pool["lists"]["arxiv"]) | set(pool["lists"]["conference"])
    return {
        "uniqueCandidates": len(scholar),
        "overlapWithOtherSources": len(scholar & others),
        "topics": sorted({tag for paper in picks for tag in paper["tags"]}),
        "review": [{"id": p["id"], "title": p["title"], "url": p["url"],
                    "reason": p.get("reason"), "relevant": None} for p in picks],
    }


def compare(current: Path, baseline: Path, output: Path):
    results = {}
    for name, path in (("dropout", current), ("fixed", baseline)):
        feed = read(path, {})
        pool = read(path.parent / feed["candidateUrl"], {})
        results[name] = metrics(feed, pool)
    save(output, results)
