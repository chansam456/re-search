import re
from urllib.parse import urljoin

import httpx

from pipeline.sources.conferences import entry

HOSTS = {"CVPR": "cvpr.thecvf.com", "ICLR": "iclr.cc"}


def fetch(client, year, venue):
    base = f"https://{HOSTS[venue]}"
    data_url = f"{base}/static/virtual/data/{venue.lower()}-{year}"
    catalog = client.request(f"{data_url}-orals-posters.json").json()
    events = catalog["results"]
    if catalog.get("next") or len(events) != catalog["count"]:
        raise ValueError(f"incomplete {venue} program export ({len(events)}/{catalog['count']})")

    posters = [event for event in events if event["eventtype"] == "Poster"]
    abstracts = {}
    if any("abstract" not in event for event in posters):
        try:
            abstracts = client.request(f"{data_url}-abstracts.json").json()
        except (httpx.HTTPError, ValueError):
            pass

    papers = []
    for event in posters:
        decision = (event.get("decision") or "").lower()
        if any(word in decision for word in ("withdraw", "reject", "workshop", "position paper")):
            continue
        poster = urljoin(base, event["virtualsite_url"])
        paper_url = event.get("paper_url") or ""
        pdf = event.get("paper_pdf_url") or ""
        openreview = re.fullmatch(r"https://openreview\.net/forum\?id=([\w-]+)", paper_url)
        identifier = None
        if openreview:
            note = openreview[1]
            identifier = f"openreview:{note}"
            pdf = f"https://openreview.net/pdf?id={note}"
        elif venue == "CVPR":
            proceedings = re.fullmatch(
                rf"https://openaccess\.thecvf\.com/content/CVPR{year}/html/([^/]+)\.html", pdf
            )
            if proceedings:
                slug = proceedings[1]
                identifier = f"CVPR:{year}:/content/CVPR{year}/html/{slug}.html"
                pdf = f"https://openaccess.thecvf.com/content/CVPR{year}/papers/{slug}.pdf"
        if not pdf.endswith(".pdf") and not openreview:
            pdf = None
        paper = entry(venue, year, event["name"], [author["fullname"] for author in event["authors"]],
                      poster, pdf, event.get("abstract") or abstracts.get(str(event["id"])) or "",
                      identifier)
        if openreview:
            paper["externalIds"]["openreview"] = note
        for presentation in ("oral", "spotlight", "poster"):
            if presentation in decision:
                paper["venues"][0]["presentation"] = presentation
                break
        papers.append(paper)
    return papers
