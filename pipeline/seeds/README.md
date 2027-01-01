# Set up seed papers

Add 5 to 10 arXiv papers you like or helped write. Semantic Scholar uses them to find related papers for your shared feed.

## Edit the profile

Open [`profiles/default.toml`](../../profiles/default.toml). Replace `seed_papers = []` with one `[[seed_papers]]` table per paper, before the `[topics]` section.

```toml
[[seed_papers]]
id = "1706.03762"
title = "Attention Is All You Need"
```

Use each bare arXiv ID once. For `https://arxiv.org/abs/1706.03762v2`, enter `1706.03762`. Copy the title from Semantic Scholar so the pipeline can verify the match.

Keep `seed_papers = []` to run without seed-based recommendations. Profiles that omit `seed_papers` still use `pipeline/seeds.json` if it exists. To migrate an older list, copy each entry's ID and title into a TOML table.

## Check your seeds

[Preview an edition locally](../README.md#preview-an-edition-locally). Check `sourceStatus.scholar` and `counts.scholar` in the generated feed. If the run logs `Unresolved seed`, check the arXiv ID and copy the title from the matching Semantic Scholar record.

### When Semantic Scholar is unavailable

Seed discovery and citation enrichment make separate Semantic Scholar requests. An empty `seed_papers` list disables seed discovery, so the feed reports `scholar: disabled` and reserves no picks for it. The publisher still tries to enrich outgoing references for eligible papers. Both paths use `SEMANTIC_SCHOLAR_API_KEY` when it is available.

If only some discovery calls succeed, the publisher can use the candidates it received and report `partial`. It also reuses cached seed graph results if a refresh request fails and can fill the bucket with eligible papers from the recent Scholar candidate pool. It reports `cached` when the entire bucket comes from that pool, or `failed` when no candidates survive. A shortage in the Scholar bucket can leave fewer than 10 Scholar picks. arXiv and conference picks can still publish if they pass their own validation.

Citation enrichment reuses references for the same paper URL and checks again after seven days. When a batch fails, the publisher skips the rest of the citation requests for that run. It keeps previously known references and their last successful check time. Papers without known references remain usable without that metadata. The refresh logs and feed health report count citation warnings separately from the Scholar discovery status.
