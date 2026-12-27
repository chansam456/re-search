from urllib.parse import urljoin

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
