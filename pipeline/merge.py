from datetime import datetime, timezone, timedelta

def merge_papers(previous: list[dict], incoming: list[dict], retention_days: int = 30) -> list[dict]:
    papers = {}

    # add previously fetched papers
    for paper in previous:
        papers[paper["id"]] = paper

    # add new papers and update existing ones
    for paper in incoming:
        papers[paper["id"]] = paper

    # calculate the retention cutoff
    cutoff = datetime.now(timezone.utc) - timedelta(days=retention_days)

    # remove expired papers
    recent = []

    for paper in papers.values():
        published = datetime.fromisoformat(paper["publishedAt"])

        if published >= cutoff:
            recent.append(paper)

    # sort newest first
    recent.sort(
        key=lambda paper: datetime.fromisoformat(paper["publishedAt"]),
        reverse=True
    )

    return recent