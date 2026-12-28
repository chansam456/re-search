# Set up seed papers

Choose 5 to 10 arXiv papers you like or papers you contributed to or wrote. Semantic Scholar uses them as starting points for recommendations in your shared feed. The [pipeline guide](../README.md#seed-papers) explains how ReSearch uses seeds to find and rank papers.

## Edit the seed list

Use the [annotated template](../seeds.example.json) to edit [`pipeline/seeds.json`](../seeds.json). Add one object per paper and use each arXiv ID once.

| Field | What to enter |
| --- | --- |
| `id` | The bare arXiv ID as a string. For `https://arxiv.org/abs/1706.03762v2`, enter `"1706.03762"`. |
| `title` | The title as listed on Semantic Scholar. The pipeline checks it against the resolved record. |
| `area` | An optional label for your own reference, such as `"Robotics"`. |
| `_comment` | Optional notes. |

## Check your seeds

Validate the JSON from the repository root.

```sh
python -m json.tool pipeline/seeds.json > /dev/null
```

Follow the steps to [preview an edition locally](../README.md#preview-an-edition-locally). In `.local/preview/feed.json`, `sourceStatus.scholar` reports the retrieval status and `counts.scholar` shows how many Semantic Scholar papers the pipeline selected. If the run logs `Unresolved seed`, check the arXiv ID and copy the title from the matching Semantic Scholar record.

Commit your updated seed list. Once the change is on `main`, the [refresh workflow](../README.md#github-actions-refresh) uses it to build the feed.
