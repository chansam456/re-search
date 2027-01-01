from datetime import date
from html.parser import HTMLParser
import re
from urllib.parse import urljoin, urlparse

import httpx

from pipeline.config import CATALOG_REFRESH_DAYS, VENUES
from pipeline.diagnostics import enrichment_warning
from pipeline.merge import normalize
from pipeline.models import Result
from pipeline.sources.arxiv import fetch_by_ids
from pipeline.sources.common import read, save


ARXIV_MATCH_VENUES = {"CVPR", "ICLR", "NeurIPS"}
ARXIV_RESULT_LINK = re.compile(
    r"(?:https://arxiv\.org)?/abs/((?:\d{4}\.\d{4,5}|[a-z.-]+/\d{7}))(?:v\d+)?"
)


class Elements(HTMLParser):
    """Collect text, attributes and links in proceedings listing elements."""
    def __init__(self, html, tags):
        super().__init__()
        self.tags = tags
        self.active = {}
        self.rows = []
        self.feed(html)
        self.close()
        for tag in list(self.active):
            self.handle_endtag(tag)

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag in self.tags:
            self.handle_endtag(tag)
            self.active[tag] = (attributes, [], [])
        if tag == "a" and attributes.get("href"):
            for _, _, links in self.active.values():
                links.append(attributes["href"])

    def handle_data(self, data):
        for _, parts, _ in self.active.values():
            parts.append(data)

    def handle_endtag(self, tag):
        if tag in self.active:
            attrs, parts, links = self.active.pop(tag)
            self.rows.append((tag, attrs, " ".join("".join(parts).split()), links))


def entry(venue, year, title, authors, url, pdf=None, summary="", identifier=None):
    paper = {
        "id": identifier or f"{venue}:{year}:{urlparse(url).path}",
        "externalIds": {}, "title": title, "authors": authors, "summary": summary,
        "url": url, "venues": [{"name": venue, "year": year, "track": "Main", "url": url}],
    }
    if pdf and pdf.startswith("https://"):
        paper["pdfUrl"] = pdf
    return paper


def neurips(client, year):
    base = "https://proceedings.neurips.cc/"
    index = Elements(client.request(base).text, {"a"})
    pages = [link for _, _, label, links in index.rows for link in links
             if f"/{year}" in link and "Creative" not in label and "Creative" not in link]
    if not pages:
        return []
    url = urljoin(base, next((p for p in pages if "main-conference" in p), pages[0]))
    papers = []
    title = ""
    for tag, _, text, links in Elements(client.request(url).text, {"li", "a"}).rows:
        if tag == "a" and links and "-Abstract" in links[0]:
            title = text
        if tag != "li" or not title or not links:
            continue
        if text.endswith(("Position Paper Track", "Datasets and Benchmarks Track", "Creative AI")):
            title = ""
            continue
        authors = text.removeprefix(title).removesuffix("Main Conference Track").strip()
        page = urljoin(url, links[0])
        papers.append(entry("NeurIPS", year, title, [a.strip() for a in authors.split(",") if a.strip()], page))
        title = ""
    return papers


def retrieve(client, now, cache):
    from pipeline.sources import cvpr, openreview, pmlr, virtual_program

    result = Result()
    loaders = {"CVPR": [cvpr.fetch, cvpr.fetch_mirror, virtual_program.fetch], "ICML": [pmlr.fetch, openreview.fetch],
               "ICLR": [virtual_program.fetch, openreview.fetch], "NeurIPS": [openreview.fetch, neurips]}
    for venue in VENUES:
        path = cache / f"{venue}.json"
        old = read(path, {})
        catalog = old.get("papers", [])
        if not catalog or (now.date() - date.fromisoformat(old["checked"])).days >= CATALOG_REFRESH_DAYS:
            failures = []
            updated = False
            for year in range(now.year, max(now.year - 3, old.get("year", 0) - 1), -1):
                for loader in loaders[venue]:
                    try:
                        if loader in (openreview.fetch, virtual_program.fetch):
                            rows = loader(client, year, venue)
                        else:
                            rows = loader(client, year)
                        unique = {p["id"]: p for p in rows if p["title"] and p["url"].startswith("https://")}
                        if len(unique) < max(100, len(catalog) * .8):
                            raise ValueError(f"incomplete catalog ({len(unique)})")
                        catalog = list(unique.values())
                        old = {"year": year, "checked": now.date().isoformat(), "papers": catalog}
                        save(path, old)
                        updated = True
                        break
                    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError) as error:
                        failures.append(f"{venue} {year}: {error}")
                if updated:
                    break
            if not updated:
                result.errors.extend(failures)
        for paper in catalog:
            paper["evidence"] = [{"source": "conference", "method": venue,
                                  "firstSeen": now.date().isoformat(), "url": paper["url"]}]
        result.papers.extend(catalog)
        if catalog:
            result.checkpoint[venue] = {"year": old["year"], "checked": old["checked"], "papers": len(catalog)}
    return result


def add_abstracts(client, candidates, cache):
    """Fetch missing abstracts only for shortlisted proceedings pages."""
    path = cache / "abstracts.json"
    abstracts = read(path, {})
    for paper in candidates:
        if paper["summary"] or not paper["venues"]:
            continue
        url = paper["venues"][0]["url"]
        host = urlparse(url).hostname
        if host not in {"openaccess.thecvf.com", "proceedings.mlr.press", "proceedings.neurips.cc"}:
            continue
        if url not in abstracts:
            try:
                rows = Elements(client.request(url).text, {"div", "p", "h4"}).rows
            except httpx.HTTPError as error:
                enrichment_warning("conferenceAbstracts", f"{paper['id']}: {type(error).__name__}")
                continue
            follows_heading = False
            for tag, attrs, text, _ in rows:
                if attrs.get("id") == "abstract" or (tag == "p" and follows_heading):
                    abstracts[url] = text
                    break
                follows_heading = text.casefold() == "abstract"
        paper["summary"] = abstracts.get(url, "")
    save(path, abstracts)


def add_arxiv_ids(client, papers, cache):
    path = cache / "conference-arxiv.json"
    known = read(path, read(cache / "neurips-arxiv.json", {}))
    pending = []
    for paper in papers:
        if not any(venue["name"] in ARXIV_MATCH_VENUES for venue in paper.get("venues", [])):
            continue
        if paper["externalIds"].get("arxiv"):
            continue
        url = paper["url"]
        if url in known:
            paper["externalIds"]["arxiv"] = known[url]
            continue
        if not paper["authors"] or not normalize(paper["title"]):
            continue
        try:
            response = client.request("https://arxiv.org/search/", params={
                "query": paper["title"], "searchtype": "title",
            })
        except httpx.HTTPError as error:
            enrichment_warning("conferenceArxiv", f"{paper['id']}: {type(error).__name__}")
            continue
        links = Elements(response.text, {"a"}).rows
        ids = {match[1] for _, _, _, urls in links for link in urls
               if (match := ARXIV_RESULT_LINK.fullmatch(link))}
        if 0 < len(ids) <= 5:
            pending.append((paper, ids))

    if pending:
        records = fetch_by_ids(client, {identifier for _, ids in pending for identifier in ids})
        by_id = {record["id"]: record for record in records if record["authors"]}
        for paper, ids in pending:
            title = normalize(paper["title"])
            author = normalize(paper["authors"][0])
            matches = [identifier for identifier in ids if identifier in by_id
                       and normalize(by_id[identifier]["title"]) == title
                       and normalize(by_id[identifier]["authors"][0]) == author]
            if len(matches) == 1:
                paper["externalIds"]["arxiv"] = known[paper["url"]] = matches[0]
    save(path, known)
