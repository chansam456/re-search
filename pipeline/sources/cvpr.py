import re
from urllib.parse import urljoin, urlsplit

from pipeline.sources.conferences import Elements, entry


def fetch(client, year):
    url = f"https://openaccess.thecvf.com/CVPR{year}?day=all"
    papers = []
    current = None
    for tag, attrs, text, links in Elements(client.request(url).text, {"dt", "dd"}).rows:
        if tag == "dt":
            current = None
            if "ptitle" in attrs.get("class", "") and links and f"/CVPR{year}/" in links[0]:
                current = entry("CVPR", year, text, [], urljoin(url, links[0]))
                papers.append(current)
        elif current:
            for link in links:
                if "/papers/" in link and link.endswith(".pdf"):
                    current["pdfUrl"] = urljoin(url, link)
            if not current["authors"] and "[" not in text:
                current["authors"] = [a.strip() for a in text.split(",") if a.strip()]
    return papers


MIRROR_YEAR = 2026
MIRROR_URL = (
    "https://raw.githubusercontent.com/firetix/awesome-cvpr-2026-papers/"
    "3d707941cd0a97065f165aec22a8847d3b301a98/data/cvpr2026_papers_with_abstracts.json"
)
MIRROR_PAPER_COUNT = 4069


def fetch_mirror(client, year):
    if year != MIRROR_YEAR:
        return []
    catalog = client.request(MIRROR_URL).json()
    papers = []
    seen = set()
    for row in catalog:
        proceedings = row["cvf_html"]
        match = re.fullmatch(
            rf"https://openaccess\.thecvf\.com/content/CVPR{year}/html/([^/]+)\.html",
            proceedings,
        )
        authors = [name.strip() for name in row["authors"].split(";") if name.strip()]
        title = row["title"].strip()
        if not match or proceedings in seen or not title or not authors:
            raise ValueError(f"invalid CVPR {year} mirror record")
        seen.add(proceedings)
        poster = row.get("poster_url") or ""
        if not re.fullmatch(rf"https://cvpr\.thecvf\.com/virtual/{year}/poster/\d+", poster):
            poster = proceedings
        paper = entry("CVPR", year, title, authors, poster, row.get("cvf_pdf"),
                      row.get("abstract") or "", f"CVPR:{year}:{urlsplit(proceedings).path}")
        papers.append(paper)
    if len(papers) != MIRROR_PAPER_COUNT:
        raise ValueError(f"incomplete CVPR {year} mirror ({len(papers)}/{MIRROR_PAPER_COUNT})")
    return papers
