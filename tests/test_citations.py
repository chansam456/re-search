import httpx

from pipeline.citations import enrich_citations


def test_citation_direction_and_cache(monkeypatch):
    paper = {"id": "2401.00001", "url": "https://arxiv.org/abs/2401.00001v1"}
    calls = []

    def post(client, url, **kwargs):
        calls.append(kwargs["json"]["ids"])
        return httpx.Response(200, request=httpx.Request("POST", url), json=[
            {"externalIds": {"ArXiv": paper["id"]}, "references": [
                {"externalIds": {"ArXiv": "2301.00002v3"}},
                {"externalIds": {"ArXiv": "2301.00002"}},
                {"externalIds": None},
            ]},
            None,
        ])

    monkeypatch.setattr(httpx.Client, "post", post)
    fresh = paper.copy()
    enrich_citations([paper], [])
    enrich_citations([fresh], [paper])
    assert fresh["references"] == ["2301.00002"]
    assert calls == [["ARXIV:2401.00001"]]


def test_rate_limit_preserves_cached_references(monkeypatch):
    def post(client, url, **kwargs):
        return httpx.Response(429, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx.Client, "post", post)
    paper = {"id": "2401.00001", "url": "https://arxiv.org/abs/2401.00001v1"}
    enrich_citations([paper], [{**paper, "references": ["2301.00002"]}])
    assert paper["references"] == ["2301.00002"]
