import httpx
import pytest

from pipeline.citations import enrich_citations
from pipeline.diagnostics import count_enrichment_warnings
from pipeline.sources.common import Client


@pytest.mark.parametrize("key", [None, "test-only-key"], ids=["anonymous", "keyed"])
def test_citation_direction_and_cache(monkeypatch, key):
    if key is None:
        monkeypatch.delenv("SEMANTIC_SCHOLAR_API_KEY", raising=False)
    else:
        monkeypatch.setenv("SEMANTIC_SCHOLAR_API_KEY", key)
    paper = {"id": "2401.00001", "url": "https://arxiv.org/abs/2401.00001v1"}
    calls = []

    def post(request):
        assert request.method == "POST"
        assert request.url.path == "/graph/v1/paper/batch"
        assert request.headers.get("x-api-key") == key
        calls.append(request)
        return httpx.Response(200, json=[
            {"externalIds": {"ArXiv": paper["id"]}, "references": [
                {"externalIds": {"ArXiv": "2301.00002v3"}},
                {"externalIds": {"ArXiv": "2301.00002"}},
                {"externalIds": None},
            ]},
            None,
        ])

    fresh = paper.copy()
    with httpx.Client(transport=httpx.MockTransport(post)) as http:
        client = Client(http)
        enrich_citations([paper], [], client)
        enrich_citations([fresh], [paper], client)
    assert fresh["references"] == ["2301.00002"]
    assert fresh["referencesCheckedAt"] == paper["referencesCheckedAt"]
    assert len(calls) == 1


@pytest.mark.parametrize("key", [None, "test-only-key"], ids=["anonymous", "keyed"])
def test_rate_limit_preserves_cached_references(monkeypatch, key):
    if key is None:
        monkeypatch.delenv("SEMANTIC_SCHOLAR_API_KEY", raising=False)
    else:
        monkeypatch.setenv("SEMANTIC_SCHOLAR_API_KEY", key)
    calls = []

    def post(request):
        assert request.headers.get("x-api-key") == key
        calls.append(request)
        return httpx.Response(429, headers={"Retry-After": "31"})

    papers = [{"id": f"2401.{i:05d}", "url": f"https://arxiv.org/abs/2401.{i:05d}v1"} for i in range(1, 31)]
    previous = {**papers[0], "references": ["2301.00002"], "referencesCheckedAt": "2020-01-01T00:00:00Z"}
    with httpx.Client(transport=httpx.MockTransport(post)) as http, count_enrichment_warnings() as warnings:
        enrich_citations(papers, [previous], Client(http))
    assert len(calls) == 1
    assert papers[0] == previous
    assert all("referencesCheckedAt" not in paper for paper in papers[1:])
    assert warnings == {"citations": 1}
