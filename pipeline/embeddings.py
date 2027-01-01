"""Generate reusable SPECTER2 retrieval vectors for the public feed."""

import math

from pipeline.diagnostics import enrichment_warning

MODEL = "allenai/specter2"
BASE = "allenai/specter2_base"
BATCH_SIZE = 8


def compact_vector(values: list[float]) -> list[int]:
    # Cosine is invariant to scale. Store signed bytes as JSON integers.
    peak = max(map(abs, values))
    if not math.isfinite(peak) or peak == 0:
        raise ValueError("Invalid paper embedding")
    return [round(value * 127 / peak) for value in values]


def encode(papers: list[dict]):
    import torch
    from adapters import AutoAdapterModel
    from transformers import AutoTokenizer

    print("Loading SPECTER2 from the Hugging Face cache or downloading missing model files", flush=True)
    tokenizer = AutoTokenizer.from_pretrained(BASE)
    model = AutoAdapterModel.from_pretrained(BASE)
    model.load_adapter(MODEL, source="hf", load_as="specter2", set_active=True)
    model.eval()
    for start in range(0, len(papers), BATCH_SIZE):
        batch = papers[start:start + BATCH_SIZE]
        texts = [
            paper["title"] + tokenizer.sep_token + (paper.get("summary") or "")
            for paper in batch
        ]
        inputs = tokenizer(
            texts, padding=True, truncation=True, max_length=512,
            return_tensors="pt", return_token_type_ids=False,
        )
        with torch.inference_mode():
            vectors = model(**inputs).last_hidden_state[:, 0, :].tolist()
        yield from vectors
        print(f"Encoded {start + len(batch)}/{len(papers)} new embeddings", flush=True)


def enrich_embeddings(papers: list[dict], previous: list[dict]) -> None:
    cache = {paper["id"]: paper for paper in previous}
    pending = []
    for paper in papers:
        old = cache.get(paper["id"], {})
        vector = old.get("embedding")
        if (
            old.get("embeddingModel") == MODEL
            and old.get("title") == paper["title"]
            and old.get("summary") == paper.get("summary")
            and isinstance(vector, list) and len(vector) == 768
        ):
            paper["embedding"] = vector
            paper["embeddingModel"] = MODEL
        else:
            paper.pop("embedding", None)
            paper.pop("embeddingModel", None)
            pending.append(paper)

    print(f"Embeddings: {len(papers) - len(pending)} reused, {len(pending)} to compute", flush=True)
    if not pending:
        return
    try:
        for paper, vector in zip(pending, encode(pending), strict=True):
            paper["embedding"] = compact_vector(vector)
            paper["embeddingModel"] = MODEL
    except (ImportError, OSError, RuntimeError, ValueError) as error:
        enrichment_warning("embeddings", f"Embedding generation unavailable. Will retry next refresh: {error}")
