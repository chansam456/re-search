from datetime import date
from html.parser import HTMLParser
import re
from urllib.parse import urljoin, urlparse

import httpx

from pipeline.config import VENUES
from pipeline.merge import normalize
from pipeline.models import Result
from pipeline.sources.arxiv import parse_arxiv
from pipeline.sources.common import read, save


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
        if not catalog or (now.date() - date.fromisoformat(old["checked"])).days >= 7:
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
                        save(path, {"year": year, "checked": now.date().isoformat(), "papers": catalog})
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
        result.checkpoint[venue] = len(catalog)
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
            except httpx.HTTPError:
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
    path = cache / "neurips-arxiv.json"
    known = read(path, {})
    for paper in papers:
        if not any(venue["name"] == "NeurIPS" for venue in paper.get("venues", [])):
            continue
        if paper["externalIds"].get("arxiv"):
            continue
        url = paper["url"]
        identifier = known.get(url)
        if not identifier:
            title_words = re.findall(r"[^\W_]+", paper["title"])[:6]
            author_words = re.findall(r"[^\W_]+", paper["authors"][0]) if paper["authors"] else []
            if not title_words or not author_words:
                continue
            query = f'ti:"{" ".join(title_words)}" AND au:"{" ".join(author_words)}"'
            try:
                response = client.request("https://export.arxiv.org/api/query", params={
                    "search_query": query, "max_results": 5,
                })
                records = parse_arxiv(response.content)
            except (httpx.HTTPError, ValueError, KeyError, AttributeError, IndexError):
                continue
            matches = [record["id"] for record in records if record["authors"]
                       and normalize(record["title"]) == normalize(paper["title"])
                       and normalize(record["authors"][0]) == normalize(paper["authors"][0])]
            if len(set(matches)) != 1:
                continue
            identifier = matches[0]
            if not re.fullmatch(r"(?:\d{4}\.\d{4,5}|[a-z.-]+/\d{7})", identifier, re.I):
                continue
            known[url] = identifier
        paper["externalIds"]["arxiv"] = identifier
    save(path, known)
