import re
from datetime import datetime, timezone

from pipeline.config import RECENCY_WEIGHT, RELEVANCE_WEIGHT

def match_topics(paper: dict, topics: dict[str, list[str]]) -> list[str]:
    """Return each configured topic matched by the title or abstract once."""
    text = " ".join(f"{paper['title']} {paper['summary']}".split()).lower()
    matches = []
    for topic, keywords in topics.items():
        for keyword in keywords:
            if re.search(rf"\b{re.escape(keyword.lower())}\b", text):
                matches.append(topic)
                break
    return matches


def score_paper(paper: dict, now: datetime, topics: dict[str, list[str]]) -> float:
    """Combine topic relevance and publication recency using the configured weights."""
    tags = paper["tags"] if "tags" in paper else match_topics(paper, topics)
    published = datetime.fromisoformat(paper["publishedAt"])
    age_days = max(0, (now - published).total_seconds() / 86400)

    relevance = RELEVANCE_WEIGHT * min(len(tags) / 2, 1)
    recency = RECENCY_WEIGHT * 2 ** (-age_days / 3)
    return relevance + recency


def rank_papers(
    papers: list[dict], topics: dict[str, list[str]], *, now: datetime | None = None,
) -> list[dict]:
    """Refresh tags and scores, then rank by score, newest publication, and ID."""
    now = now or datetime.now(timezone.utc)
    ranked = []
    for paper in papers:
        item = {**paper, "tags": match_topics(paper, topics)}
        item["score"] = score_paper(item, now, topics)
        ranked.append(item)

    ranked.sort(key=lambda item: (
        -item["score"],
        -datetime.fromisoformat(item["publishedAt"]).timestamp(),
        item["id"],
    ))
    return ranked
