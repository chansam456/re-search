import io
import json
from pathlib import Path
import re
from datetime import datetime, timezone
from urllib.parse import urlsplit

import httpx

from pipeline.diagnostics import enrichment_warning
from pipeline.sources.common import read, save


AUTHOR_LIMIT = 3
PDF_LIMIT_BYTES = 40 * 1024 * 1024
PDFS_PER_REFRESH = 30
PDF_HOSTS = {
    "arxiv.org", "export.arxiv.org", "openreview.net", "proceedings.neurips.cc",
    "papers.nips.cc", "proceedings.mlr.press", "openaccess.thecvf.com",
    "aclanthology.org", "pdfs.semanticscholar.org",
}
NEURIPS_ABSTRACT = re.compile(
    r"https://proceedings\.neurips\.cc(/paper_files/paper/\d{4})/hash/"
    r"([0-9a-f]+)-Abstract-Conference\.html"
)
SUPERSCRIPTS = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹", "0123456789")
ORGANIZATION = re.compile(
    r"\b(?:universit\w*|institute|college|laborator\w*|labs?|research|academy|"
    r"google|microsoft|openai|anthropic|deepmind|nvidia|meta|amazon|ibm|alibaba|amd|mmlab)\b",
    re.IGNORECASE,
)
BODY_START = re.compile(r"^\s*(?:abstract\b|(?:1\.?\s+)?introduction\b)", re.IGNORECASE)
DEFINITION_MARKER = re.compile(r"(?<!\S)([0-9]{1,2})[.)]?\s*(?=[A-Z])")
CORRESPONDENCE = re.compile(r"\bcorrespon(?:-\s*)?dence to:", re.IGNORECASE)
CONTRIBUTION_NOTE = re.compile(r"^(?:[*∗†‡]\s*(?:equal contribution|corresponding author)\s*)+", re.IGNORECASE)
EMAIL = re.compile(r"<?[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+>?")


def numbered_organizations(lines: list[str], markers: set[str]) -> dict[str, set[str]]:
    definitions: dict[str, set[str]] = {}
    # PDF text extraction sometimes puts a superscript at the end of one
    # line and the text it labels at the start of the next.
    text = "\n".join(lines)
    for line in re.sub(r"(?<!\S)([0-9]{1,2})\n(?=[A-Z])", r"\1 ", text).splitlines():
        matches = list(DEFINITION_MARKER.finditer(line))
        if not matches or matches[0].start() != 0:
            continue
        for index, match in enumerate(matches):
            end = matches[index + 1].start() if index + 1 < len(matches) else len(line)
            name = line[match.end():end].strip(" ;.")
            if match[1] in markers and ORGANIZATION.search(name) and "@" not in name:
                definitions.setdefault(match[1], set()).add(name)
    return definitions


def extract_affiliations(text: str, authors: list[str]) -> list[list[str]]:
    """Match numbered affiliations, author-specific blocks, and shared bylines."""
    lines = [" ".join(line.translate(SUPERSCRIPTS).split()) for line in text.splitlines() if line.strip()]
    body_start = next((index for index, line in enumerate(lines) if BODY_START.match(line)), len(lines))

    matches = [[] for _ in authors[:AUTHOR_LIMIT]]
    header = "\n".join(lines[:body_start])
    byline = []
    for author in authors:
        name = r"\s+".join(re.escape(word) for word in author.split())
        pattern = (rf"(?<!\w){name}(?![^\W\d_])"
                   rf"(?P<markers>[ \t*∗†‡]*[0-9]{{1,2}}(?:[ \t]*,[ \t]*[0-9]{{1,2}})*"
                   rf"(?=$|[\s*∗†‡,;]))?")
        byline.append(list(re.finditer(pattern, header, re.IGNORECASE)) if name else [])

    byline_end = max((occurrence.end() for found in byline for occurrence in found), default=0)
    tail = [line.strip() for line in header[byline_end:].splitlines() if line.strip(" *∗†‡,")]
    markers = {
        number
        for found in byline
        for occurrence in found
        for number in re.findall(r"[0-9]+", occurrence["markers"] or "")
    }

    if markers:
        definitions = numbered_organizations(tail, markers)
        # Some conference templates put affiliations in the correspondence
        # footnote, interleaved with the body by PDF text extraction.
        body = "\n".join(lines[body_start:])
        for note in CORRESPONDENCE.finditer(body):
            preceding = [CONTRIBUTION_NOTE.sub("", line) for line in body[:note.start()].splitlines()[-6:]]
            start = next((i for i, line in enumerate(preceding) if DEFINITION_MARKER.match(line)), None)
            if start is not None:
                footnote = re.sub(r"(?<=\w)-\s+(?=[a-z])", "", " ".join(preceding[start:]))
                for marker, names in numbered_organizations([footnote], markers).items():
                    definitions.setdefault(marker, set()).update(names)
        for index, found in enumerate(byline[:AUTHOR_LIMIT]):
            if len(found) != 1 or not found[0]["markers"]:
                continue
            author_markers = re.findall(r"[0-9]+", found[0]["markers"])
            if all(len(definitions.get(marker, ())) == 1 for marker in author_markers):
                matches[index] = list(dict.fromkeys(next(iter(definitions[marker])) for marker in author_markers))
        return matches

    author_starts = sorted(occurrence.start() for found in byline for occurrence in found)
    for index, found in enumerate(byline[:AUTHOR_LIMIT]):
        if len(found) != 1:
            continue
        occurrence = found[0]
        line_start = header.rfind("\n", 0, occurrence.start()) + 1
        next_author = next((start for start in author_starts if start >= occurrence.end()), len(header))
        name_line_tail, _, remainder = header[occurrence.end():next_author].partition("\n")
        tail_text = name_line_tail.strip(" *∗†‡,")
        if header[line_start:occurrence.start()].strip() or (tail_text and not EMAIL.fullmatch(tail_text)):
            continue
        for line in remainder.splitlines():
            line = line.strip()
            if not line or "@" in line or not ORGANIZATION.search(line):
                break
            matches[index].append(line)

    # A single organization after the entire byline can apply to everyone.
    if (
        byline
        and all(len(found) == 1 for found in byline)
        and not ORGANIZATION.search(header[min(found[0].end() for found in byline):byline_end])
        and tail
        and ORGANIZATION.search(tail[0])
        and "@" not in tail[0]
        and all("@" in line for line in tail[1:])
    ):
        matches = [[tail[0]] for _ in matches]

    return matches


def read_pdf_header(client: httpx.Client, url: str) -> str:
    from pypdf import PdfReader

    pdf = io.BytesIO()
    with client.stream("GET", url) as response:
        response.raise_for_status()
        length = response.headers.get("Content-Length", "")
        if length.isdigit() and int(length) > PDF_LIMIT_BYTES:
            raise ValueError("PDF exceeds the download limit")
        for chunk in response.iter_bytes():
            if pdf.tell() + len(chunk) > PDF_LIMIT_BYTES:
                raise ValueError("PDF exceeds the download limit")
            pdf.write(chunk)

    reader = PdfReader(pdf)
    return "\n".join(page.extract_text() or "" for page in reader.pages[:2])


def affiliation_pdf_urls(paper: dict, arxiv_pdf: str) -> list[str]:
    proceedings_pdf = ""
    for venue in paper.get("venues", []):
        match = NEURIPS_ABSTRACT.fullmatch(venue.get("url", ""))
        if match:
            directory, identifier = match.groups()
            proceedings_pdf = f"https://proceedings.neurips.cc{directory}/file/{identifier}-Paper-Conference.pdf"
            break
    urls = []
    for url in (arxiv_pdf, paper.get("pdfUrl") or "", proceedings_pdf):
        parsed = urlsplit(url)
        pmlr_asset = (
            parsed.netloc == "raw.githubusercontent.com"
            and parsed.path.startswith("/mlresearch/")
            and parsed.path.endswith(".pdf")
        )
        if parsed.scheme == "https" and (parsed.netloc in PDF_HOSTS or pmlr_asset) and url not in urls:
            urls.append(url)
    return urls


def enrich_affiliations(
    papers: list[dict], previous: list[dict], arxiv_pdfs: dict[str, str] | None = None,
    *, cache: Path | None = None,
) -> None:
    arxiv_pdfs = arxiv_pdfs or {}
    pdf_cache = cache / "pdf-affiliations.json" if cache is not None else None
    cached_pdfs = read(pdf_cache, {}) if pdf_cache is not None else {}
    previous_by_id = {paper["id"]: paper for paper in previous}
    remaining = PDFS_PER_REFRESH
    with httpx.Client(timeout=8.0, follow_redirects=True) as client:
        for paper in papers:
            authors = paper["authors"]
            empty = [[] for _ in authors[:AUTHOR_LIMIT]]
            affiliations = paper.get("authorAffiliations", empty)
            arxiv_pdf = arxiv_pdfs.get(paper["id"], "")
            old = previous_by_id.get(paper["id"], {})
            if (
                (not arxiv_pdf or arxiv_pdf == paper.get("pdfUrl"))
                and old.get("url") == paper.get("url")
                and old.get("pdfUrl") == paper.get("pdfUrl")
                and old.get("authors", []) == authors
            ):
                cached = old.get("authorAffiliations", empty)
                affiliations = [current or prior for current, prior in zip(affiliations, cached, strict=True)]
                if "affiliationsAttemptedAt" in old:
                    paper["affiliationsAttemptedAt"] = old["affiliationsAttemptedAt"]

            for url in affiliation_pdf_urls(paper, arxiv_pdf):
                if all(affiliations):
                    break
                key = json.dumps([url, authors], ensure_ascii=False)
                extracted = cached_pdfs.get(key)
                if extracted is None:
                    if not remaining:
                        continue
                    remaining -= 1
                    paper["affiliationsAttemptedAt"] = datetime.now(timezone.utc).isoformat()
                    try:
                        extracted = extract_affiliations(read_pdf_header(client, url), authors)
                    except Exception as error:
                        enrichment_warning("affiliations", f"{paper['id']}: {type(error).__name__}")
                        continue
                    if any(extracted):
                        cached_pdfs[key] = extracted
                affiliations = [known or found for known, found in zip(affiliations, extracted, strict=True)]
            if any(affiliations):
                paper["authorAffiliations"] = affiliations
    if pdf_cache is not None:
        save(pdf_cache, dict(list(cached_pdfs.items())[-500:]))
