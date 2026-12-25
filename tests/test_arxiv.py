from pipeline.arxiv import parse_arxiv

# Quick smoke test for arxiv.py
def test_parse_arxiv_extracts_paper_and_pdf():
    xml = b"""\
    <feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <id>https://arxiv.org/abs/2412.01234v2</id>
        <title>Example Paper</title>
        <summary>An example abstract.</summary>
        <published>2024-12-02T12:00:00Z</published>
        <author><name>Jane Doe</name></author>
        <category term="cs.LG" />
        <link href="https://arxiv.org/abs/2412.01234v2"
              type="text/html" rel="alternate" />
        <link href="http://arxiv.org/pdf/2412.01234v2"
              type="application/pdf" rel="related" />
      </entry>
    </feed>
    """

    papers = parse_arxiv(xml)

    assert len(papers) == 1
    paper = papers[0]
    assert paper["id"] == "2412.01234"
    assert paper["title"] == "Example Paper"
    assert paper["authors"] == ["Jane Doe"]
    assert paper["pdfUrl"] == "https://arxiv.org/pdf/2412.01234v2"