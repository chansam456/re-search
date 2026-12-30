from urllib.parse import urljoin

from pipeline.sources.conferences import Elements, entry


def fetch(client, year):
    base = "https://proceedings.mlr.press/"
    index = Elements(client.request(base).text, {"li", "a"})
    volume = next((links[0] for _, _, text, links in index.rows
                   if links and text.endswith(f"Proceedings of ICML {year}")), None)
    if not volume:
        return []
    url = urljoin(base, volume).rstrip("/") + "/"
    papers = []
    title = ""
    authors = []
    for _, attrs, text, links in Elements(client.request(url).text, {"p", "span"}).rows:
        classes = attrs.get("class", "").split()
        if "title" in classes:
            title = text
            authors = []
        elif "authors" in classes:
            authors = [name.strip() for name in text.split(",") if name.strip()]
        elif "links" in classes and title:
            page = next((urljoin(url, link) for link in links if link.endswith(".html")), None)
            pdf = next((urljoin(url, link) for link in links if link.endswith(".pdf")), None)
            if page:
                papers.append(entry("ICML", year, title, authors, page, pdf))
                title = ""
    return papers
