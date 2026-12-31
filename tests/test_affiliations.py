import httpx

from pipeline.affiliations import enrich_affiliations, extract_affiliations
from pipeline.arxiv import parse_arxiv
from pipeline.sources.arxiv import enrich_metadata


AUTHORS = ["Jane Doe", "John Roe", "Alex Lee", "Sam Snow"]


def test_matches_numbered_affiliations_in_author_order():
    text = """Example Paper
    Jane Doe¹,² John Roe³ Alex Lee¹ Sam Snow⁴
    ¹
    Example University
    ²Example Institute ³Example Research
    ⁴Other College
    Abstract
    """
    assert extract_affiliations(text, AUTHORS) == [
        ["Example University", "Example Institute"],
        ["Example Research"],
        ["Example University"],
    ]


def test_matches_shared_and_author_specific_affiliation_lines():
    shared = """Jane Doe, John Roe
    Example University
    Abstract
    """
    separate = """Jane Doe∗
    Example University
    jane@example.org
    John Roe∗
    Example Institute
    Abstract
    """
    assert extract_affiliations(shared, AUTHORS[:2]) == [["Example University"]] * 2
    assert extract_affiliations(separate, AUTHORS[:2]) == [["Example University"], ["Example Institute"]]


def test_matches_author_blocks_with_inline_email_and_multiple_affiliation_lines():
    text = """Example Paper
    Jane Doe jane@example.org
    CUHK MMLab
    John Roe 2john@example.org
    Institute for AI Industry Research (AIR)
    Tsinghua University
    Alex Lee alex@example.org
    Sensetime Research
    Abstract
    """
    assert extract_affiliations(text, AUTHORS[:3]) == [
        ["CUHK MMLab"],
        ["Institute for AI Industry Research (AIR)", "Tsinghua University"],
        ["Sensetime Research"],
    ]


def test_matches_numbered_affiliations_with_an_acronym():
    text = """Example Paper
    Jane Doe1,2∗ John Roe2∗ Alex Lee2
    1Johns Hopkins University 2AMD
    https://example.org/project
    Abstract
    """
    assert extract_affiliations(text, AUTHORS[:3]) == [
        ["Johns Hopkins University", "AMD"], ["AMD"], ["AMD"],
    ]


def test_matches_numbered_correspondence_footnote():
    text = """Jane Doe¹ John Roe²
    Abstract
    Example abstract.
    ¹Example University ²Example Institute
    Correspondence to: Jane Doe <jane@example.org>
    """
    assert extract_affiliations(text, AUTHORS[:2]) == [["Example University"], ["Example Institute"]]


def test_matches_icml_footnote_with_author_symbols_and_wrapped_correspondence():
    text = """Jane Doe ‡1 John Roe∗2
    Abstract
    Example abstract.
    ‡Equal contribution ∗Corresponding author 1Example Univer-
    sity 2Example Institute. Correspon-
    dence to: John Roe<john@example.org>.
    """
    assert extract_affiliations(text, AUTHORS[:2]) == [["Example University"], ["Example Institute"]]


def test_leaves_conflicting_and_missing_affiliations_blank():
    text = """Jane Doe¹ John Roe² Alex Lee³
    ¹Example University
    ¹Other University
    ²Example Institute
    Abstract
    ³Body University
    """
    assert extract_affiliations(text, AUTHORS[:3]) == [[], ["Example Institute"], []]


def test_prefers_affiliations_scoped_to_arxiv_author_elements():
    xml = b"""<feed xmlns="http://www.w3.org/2005/Atom"
          xmlns:arxiv="http://arxiv.org/schemas/atom">
      <entry>
        <id>https://arxiv.org/abs/2412.01234v2</id>
        <title>Example</title><summary>Example abstract</summary>
        <published>2024-12-02T12:00:00Z</published>
        <author><name>Jane Doe</name><arxiv:affiliation>Example University</arxiv:affiliation></author>
        <author><name>John Roe</name></author>
        <author><name>Alex Lee</name><arxiv:affiliation>Example Institute</arxiv:affiliation></author>
      </entry>
    </feed>"""
    paper, = parse_arxiv(xml)
    assert paper["authorAffiliations"] == [["Example University"], [], ["Example Institute"]]


def test_matched_conference_paper_uses_arxiv_pdf_for_missing_affiliations(monkeypatch):
    pdf_url = "https://arxiv.org/pdf/2412.01234v2"

    class AtomClient:
        def request(self, url, **kwargs):
            return httpx.Response(200, text=f'''<feed xmlns="http://www.w3.org/2005/Atom">
                <entry><id>https://arxiv.org/abs/2412.01234v2</id><title>Example Paper</title>
                <summary>Example abstract</summary><published>2024-12-02T12:00:00Z</published>
                <author><name>Jane Doe</name></author><author><name>John Roe</name></author>
                <link href="{pdf_url}" type="application/pdf"/></entry></feed>''')

    paper = {
        "id": "neurips:example",
        "bucket": "conference",
        "title": "Example Paper",
        "authors": AUTHORS[:2],
        "url": "https://proceedings.neurips.cc/paper/example",
        "venues": [{"name": "NeurIPS"}],
        "externalIds": {"arxiv": "2412.01234"},
    }

    def read_header(client, url):
        assert url == pdf_url
        return "Jane Doe¹ John Roe²\n¹ Example University\n² Example Institute\nAbstract"

    monkeypatch.setattr("pipeline.affiliations.read_pdf_header", read_header)
    arxiv_pdfs = enrich_metadata(AtomClient(), [paper])
    enrich_affiliations([paper], [], arxiv_pdfs)

    assert paper["authorAffiliations"] == [["Example University"], ["Example Institute"]]
    assert paper["url"] == "https://proceedings.neurips.cc/paper/example"


def test_conference_paper_without_arxiv_uses_proceedings_pdf(monkeypatch):
    pdf_url = "https://raw.githubusercontent.com/mlresearch/v235/main/assets/example/example.pdf"
    paper = {"id": "icml:example", "authors": AUTHORS[:2], "pdfUrl": pdf_url}

    def read_header(client, url):
        assert url == pdf_url
        return "Jane Doe, John Roe\nExample University\nAbstract"

    monkeypatch.setattr("pipeline.affiliations.read_pdf_header", read_header)
    enrich_affiliations([paper], [])

    assert paper["authorAffiliations"] == [["Example University"], ["Example University"]]


def test_cache_is_scoped_to_paper_revision_and_failed_download_can_retry(monkeypatch):
    paper = {
        "id": "2412.01234",
        "url": "https://arxiv.org/abs/2412.01234v1",
        "pdfUrl": "https://arxiv.org/pdf/2412.01234v1",
        "authors": AUTHORS[:2],
    }
    previous = {**paper, "authorAffiliations": [["Old University"], ["Old University"]]}
    calls = []

    def read_header(client, url):
        calls.append(url)
        if len(calls) == 1:
            raise httpx.ReadTimeout("example timeout")
        return "Jane Doe, John Roe\nNew University\nAbstract"

    monkeypatch.setattr("pipeline.affiliations.read_pdf_header", read_header)
    enrich_affiliations([paper], [previous])
    assert paper["authorAffiliations"] == previous["authorAffiliations"]
    assert not calls

    revised = {
        **previous,
        "url": "https://arxiv.org/abs/2412.01234v2",
        "pdfUrl": "https://arxiv.org/pdf/2412.01234v2",
    }
    revised.pop("authorAffiliations")
    enrich_affiliations([revised], [previous])
    assert "authorAffiliations" not in revised
    enrich_affiliations([revised], [revised.copy()])
    assert calls == [revised["pdfUrl"]] * 2
    assert revised["authorAffiliations"] == [["New University"]] * 2
