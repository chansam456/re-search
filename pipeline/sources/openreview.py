from pipeline.sources.conferences import entry


def fetch(client, year, venue):
    venue_id = f"{venue}.cc/{year}/Conference"
    papers = []
    offset = 0
    seen = set()
    while True:
        page = client.request("https://api2.openreview.net/notes", params={
            "content.venueid": venue_id, "limit": 500, "offset": offset,
        }).json()
        notes = page["notes"]
        for note in notes:
            if note["id"] in seen:
                raise ValueError("Duplicate OpenReview page")
            seen.add(note["id"])
            content = {key: field.get("value") for key, field in note["content"].items()}
            label = (content.get("venue") or "").lower()
            if content.get("venueid") != venue_id or any(
                word in label for word in ("withdraw", "reject", "workshop", "position paper")
            ):
                continue
            identifier = note["id"]
            paper = entry(venue, year, content["title"], content.get("authors") or [],
                          f"https://openreview.net/forum?id={identifier}",
                          f"https://openreview.net/pdf?id={identifier}",
                          content.get("abstract") or "", "openreview:" + identifier)
            paper["externalIds"]["openreview"] = identifier
            for kind in ("poster", "spotlight", "oral"):
                if kind in label:
                    paper["venues"][0]["presentation"] = kind
            papers.append(paper)
        offset += len(notes)
        if offset >= page.get("count", offset if len(notes) < 500 else offset + 1):
            return papers
        if not notes:
            raise ValueError("Incomplete OpenReview pagination")
