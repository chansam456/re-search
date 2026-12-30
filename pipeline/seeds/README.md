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
