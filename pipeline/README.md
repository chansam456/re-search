# Choose seed papers for Semantic Scholar

Start with 5 to 10 arXiv papers you like or papers you contributed to or wrote. ReSearch sends samples from this list to Semantic Scholar to find related papers for the shared feed.

## Edit the seed list

Use the [annotated template](seeds.example.json) to edit [`seeds.json`](seeds.json). Add one object per paper and use each arXiv ID once.

| Field | What to enter |
| --- | --- |
| `id` | The bare arXiv ID as a string. For `https://arxiv.org/abs/1706.03762v2`, enter `"1706.03762"`. |
| `title` | The full title as listed on Semantic Scholar. |
| `area` | An optional label for your own reference, such as `"Robotics"`. |

Use the optional `_comment` field for notes. The pipeline reads `id` and `title` from each object.

## Preview an edition

Run these commands from the repository root with the project's Python environment active.

```bash
python -m json.tool pipeline/seeds.json > /dev/null &&
python -m pipeline --bootstrap \
  --out .local/seed-preview/feed.json \
  --cache .local/seed-preview/retrieval
```

Open `.local/seed-preview/feed.json` and check `sourceStatus.scholar` and `counts.scholar` for the retrieval status and number of selected papers. If the pipeline logs `Unresolved seed`, look up the arXiv ID on Semantic Scholar and copy the title from that record.

GitHub Actions reads the committed seed list on the next refresh. To change the topic keywords or the arXiv categories that ReSearch searches, edit the [TOML profile](../profiles/default.toml).
