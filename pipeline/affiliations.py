import io
import re
from datetime import datetime, timezone
from urllib.parse import urlsplit

import httpx


AUTHOR_LIMIT = 3
PDF_LIMIT_BYTES = 12 * 1024 * 1024
PDFS_PER_REFRESH = 12
SUPERSCRIPTS = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹", "0123456789")
ORGANIZATION = re.compile(
    r"\b(?:universit\w*|institute|college|laborator\w*|labs?|research|academy|"
    r"google|microsoft|openai|anthropic|deepmind|nvidia|meta|amazon|ibm|alibaba)\b",
    re.IGNORECASE,
)
BODY_START = re.compile(r"^\s*(?:abstract\b|(?:1\.?\s+)?introduction\b)", re.IGNORECASE)
DEFINITION_MARKER = re.compile(r"(?<!\S)([0-9]{1,2})[.)]?\s*(?=[A-Z])")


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
        pattern = rf"(?<!\w){name}(?![^\W\d_])(?P<markers>[ \t]*[0-9]{{1,2}}(?:[ \t]*,[ \t]*[0-9]{{1,2}})*)?"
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
        for index in range(body_start, len(lines)):
            if lines[index].lower().startswith("correspondence to:"):
                preceding = lines[max(body_start, index - 5):index]
                start = next((i for i, line in enumerate(preceding) if DEFINITION_MARKER.match(line)), None)
                if start is not None:
                    for marker, names in numbered_organizations([" ".join(preceding[start:])], markers).items():
                        definitions.setdefault(marker, set()).update(names)
        for index, found in enumerate(byline[:AUTHOR_LIMIT]):
            if len(found) != 1 or not found[0]["markers"]:
                continue
            author_markers = re.findall(r"[0-9]+", found[0]["markers"])
            if all(len(definitions.get(marker, ())) == 1 for marker in author_markers):
                matches[index] = list(dict.fromkeys(next(iter(definitions[marker])) for marker in author_markers))
        return matches

    # Some bylines put an affiliation on a separate line after each author.
    for index, found in enumerate(byline[:AUTHOR_LIMIT]):
        if len(found) != 1:
            continue
        occurrence = found[0]
        line_start = header.rfind("\n", 0, occurrence.start()) + 1
        name_line_tail, _, remainder = header[occurrence.end():].partition("\n")
        next_line, _, _ = remainder.partition("\n")
        own_line = not header[line_start:occurrence.start()].strip() and not name_line_tail.strip(" *∗†‡,")
        if own_line and ORGANIZATION.search(next_line) and "@" not in next_line:
            matches[index] = [next_line]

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
        for chunk in response.iter_bytes():
            if pdf.tell() + len(chunk) > PDF_LIMIT_BYTES:
                raise ValueError("PDF exceeds the download limit")
            pdf.write(chunk)

    reader = PdfReader(pdf)
    return "\n".join(page.extract_text() or "" for page in reader.pages[:2])


def enrich_affiliations(papers: list[dict], previous: list[dict]) -> None:
    previous_by_id = {paper["id"]: paper for paper in previous}
    pending = []
    for paper in papers:
        authors = paper["authors"][:AUTHOR_LIMIT]
        affiliations = paper.get("authorAffiliations", [[] for _ in authors])
        old = previous_by_id.get(paper["id"], {})
        if (
            old.get("url") == paper.get("url")
            and old.get("pdfUrl") == paper.get("pdfUrl")
            and old.get("authors", [])[:AUTHOR_LIMIT] == authors
        ):
            cached = old.get("authorAffiliations", [[] for _ in authors])
            affiliations = [current or prior for current, prior in zip(affiliations, cached, strict=True)]
            if "affiliationsAttemptedAt" in old:
                paper["affiliationsAttemptedAt"] = old["affiliationsAttemptedAt"]
        if any(affiliations):
            paper["authorAffiliations"] = affiliations

        url = urlsplit(paper.get("pdfUrl", ""))
        if (
            not all(affiliations)
            and url.scheme == "https"
            and url.netloc == "arxiv.org"
            and url.path.startswith("/pdf/")
        ):
            pending.append(paper)

    # Give papers that have never been tried priority over retries.
    pending.sort(key=lambda paper: paper.get("affiliationsAttemptedAt", ""))
    with httpx.Client(timeout=8.0, follow_redirects=True) as client:
        for paper in pending[:PDFS_PER_REFRESH]:
            paper["affiliationsAttemptedAt"] = datetime.now(timezone.utc).isoformat()
            try:
                text = read_pdf_header(client, paper["pdfUrl"])
                extracted = extract_affiliations(text, paper["authors"])
                current = paper.get("authorAffiliations", [[] for _ in extracted])
                affiliations = [known or found for known, found in zip(current, extracted, strict=True)]
                if any(affiliations):
                    paper["authorAffiliations"] = affiliations
            except Exception as error:
                # A network or PDF parser failure should never block a refresh.
                print(f"Could not extract affiliations for {paper['id']}: {type(error).__name__}")
