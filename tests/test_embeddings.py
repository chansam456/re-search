from pipeline import embeddings


def test_reuse_only_matching_text_and_model(monkeypatch):
    papers = [{"id": str(i), "title": "Title", "summary": "Abstract"} for i in range(3)]
    previous = [
        {**paper, "embedding": [1] * 768, "embeddingModel": embeddings.MODEL}
        for paper in papers
    ]
    previous[1]["summary"] = "Older abstract"
    previous[2]["embeddingModel"] = "other"
    calls = []

    def encode(batch):
        calls.extend(paper["id"] for paper in batch)
        return [[1, -2] + [0] * 766 for _ in batch]

    monkeypatch.setattr(embeddings, "encode", encode)
    embeddings.enrich_embeddings(papers, previous)
    assert calls == ["1", "2"]
    assert papers[0]["embedding"] == previous[0]["embedding"]
    assert papers[1]["embedding"][:2] == [64, -127]
    assert papers[2]["embeddingModel"] == embeddings.MODEL


def test_model_failure_retains_papers_and_retries(monkeypatch):
    def unavailable(batch):
        raise OSError("offline")

    monkeypatch.setattr(embeddings, "encode", unavailable)
    paper = {"id": "a", "title": "Title"}
    embeddings.enrich_embeddings([paper], [])
    assert paper == {"id": "a", "title": "Title"}
