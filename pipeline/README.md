# ReSearch pipeline

The pipeline builds the shared research feed and a larger candidate pool. Python fetches, deduplicates, and enriches papers. The publisher and the browser use the same ranking code to choose up to 30 papers per edition.

## Paper sources

| Bucket | Where the papers come from |
| --- | --- |
| arXiv | The Atom API at `export.arxiv.org/api/query`, queried by category from the selected [TOML profile](../profiles/default.toml). The first run looks back seven days. Later runs resume from each category's last successful checkpoint with a one-day overlap. |
| Conferences | CVPR comes from CVF Open Access. ICLR uses the OpenReview Notes API at `api2.openreview.net/notes`. ICML tries PMLR proceedings first, then OpenReview. NeurIPS tries OpenReview first, then the NeurIPS proceedings. The pipeline checks cached catalogs for updates after seven days. |
| Semantic Scholar | The Graph API at `api.semanticscholar.org/graph/v1` resolves seeds, fetches papers they cite and papers that cite them, and fills in missing metadata. The Recommendations API at `api.semanticscholar.org/recommendations/v1/papers/` finds related papers from samples of the seed list. |

The [request client](sources/common.py) spaces requests by host and retries transient errors. If you have a Semantic Scholar API key, set `SEMANTIC_SCHOLAR_API_KEY` in your shell for local runs or add it as a GitHub Actions secret for scheduled runs.

The pipeline can reuse recent candidates and conference catalogs when a source fails. Check `sourceStatus` and `counts` in `feed.json` to see what the run found and selected. If the run has no eligible candidates, it fails before publishing a new feed.

## Seed papers

Start with 5 to 10 arXiv papers you like or papers you contributed to or wrote. These seeds shape the shared feed. Use the [annotated template](seeds.example.json) to edit [`seeds.json`](seeds.json). Add one object per paper and use each arXiv ID once.

| Field | What to enter |
| --- | --- |
| `id` | The bare arXiv ID as a string. For `https://arxiv.org/abs/1706.03762v2`, enter `"1706.03762"`. |
| `title` | The title as listed on Semantic Scholar. The pipeline checks it against the resolved record. |
| `area` | An optional label for your own reference, such as `"Robotics"`. |
| `_comment` | Optional notes. |

The [Semantic Scholar loader](sources/semantic_scholar.py) resolves the seeds by arXiv ID. For each edition, it uses the date to draw three reproducible samples that each keep about half the resolved seeds. Each sample goes to the Recommendations API as positive examples. The Graph API looks up references and citations for every resolved seed. A paper linked to more than one seed can fill a bridge slot. The seed papers themselves are excluded from the recommendations.

If a run logs `Unresolved seed`, check the arXiv ID and copy the title from the matching Semantic Scholar record.

## Candidate selection and embeddings

1. [Merge records](merge.py) that share an external identifier or have a matching normalized title and first author with compatible identifiers. Keep the source evidence and stable paper IDs across editions.
2. [Build shortlists](select.py) after excluding seeds and papers published in the shared feed in the previous 90 days. Tag titles and abstracts using the profile's keywords. Keep up to 50 candidates per bucket. arXiv prioritizes new arrivals and rotates through categories. Conference lists give each venue room in the shortlist. Semantic Scholar favors papers with recommendation or citation evidence.
3. Fill in missing abstracts for shortlisted proceedings papers where available, then [embed](embeddings.py) each candidate and seed. The pipeline downloads the SPECTER2 base model and retrieval adapter from Hugging Face and runs them locally on the title and abstract. It stores each 768-dimensional vector as compact integers and reuses it when the paper text and model match. Without a usable embedding, a paper can still rank using its other signals.
4. Rank and select the edition. After selection, the pipeline looks up citation links for the candidate pool through Semantic Scholar and attempts to extract missing author affiliations for selected papers from their PDFs.

## How scoring works

The [shared selector](../web/src/lib/ranking.ts) adds four weighted signals and subtracts a penalty for similarity to papers the reader dismissed.

| Signal | How it is calculated |
| --- | --- |
| Interest | The mean cosine similarity to the three closest compatible seed embeddings, or fewer when fewer are available. Without a seed score, the publisher falls back to topic matches. In the browser, saved and finished papers supply a local interest score. If both seed and local scores exist, the browser averages them. |
| Source quality | For arXiv and conferences, one matching topic contributes 0.5 and two or more reach 1. For Semantic Scholar, the score is the larger of two normalized signals. One rewards papers ranked highly across recommendation calls. The other counts how many distinct seeds are linked by citations or references. |
| Recency | The score halves every three days for arXiv and every 365 days for the other buckets. If a paper has no publication date, it gets 0.5. |
| Diversity | A candidate gets less credit when its embedding is similar to a paper already selected for the edition. |

The publisher ranks without a personal reading history. The browser applies local reading history, excludes recently shown, finished, and dismissed papers, and keeps the selected order while the same edition's picks still resolve. Reading history stays on the device.

The selector aims for 10 unique papers per bucket. When the pool allows it, conference picks include at least two papers from each venue, and Semantic Scholar picks cover bridges, references, follow-ups, and recommendations. The last two arXiv slots prefer adjacent topics when available.

### What to change

| To change | Edit |
| --- | --- |
| Topic keywords and arXiv categories | Edit [`profiles/default.toml`](../profiles/default.toml) or pass another file with `--profile`, such as [`profiles/robotics.toml`](../profiles/robotics.toml). To use another profile in production, pass it to each pipeline invocation in the refresh workflow. |
| Relative weight of each scoring signal | Edit `SETTINGS["weights"]` in [`config.py`](config.py). Each row is ordered as interest, source quality, recency, and diversity. The defaults are `[0.50, 0.30, 0.05, 0.15]` for Semantic Scholar, `[0.60, 0.15, 0.05, 0.20]` for conferences, and `[0.45, 0.10, 0.30, 0.15]` for arXiv. |
| Number and mix of picks | Edit `quota`, `venueMinimum`, and `exploration` in `SETTINGS`. `POOL_LIMIT` controls the candidates available per bucket. `HISTORY_DAYS` controls the repeat window. |
| How strongly dismissals affect the browser | Edit `SETTINGS["negativePenalty"]`. The default of `0.15` scales the highest positive similarity to a dismissed paper. |
| Semantic Scholar sampling | Edit `DROPOUT` and `SAMPLES` in [`config.py`](config.py). `DROPOUT` is the fraction to leave out of each sampled seed list. |
| Recency half-lives and seed similarity | Edit `build_pool` and `score_seeds` in [`select.py`](select.py). |

`RELEVANCE_WEIGHT` and `RECENCY_WEIGHT` in `config.py` belong to the older `rank_papers` helper. Adjust `SETTINGS["weights"]` to change the published edition and browser ranking.

## Preview an edition locally

From the repository root, use Python 3.13 and Node.js 24, the versions used in GitHub Actions. Activate a Python virtual environment and install the dependencies. The first run may download SPECTER2 model files.

```sh
python -m pip install -r requirements.txt
python -m json.tool pipeline/seeds.json > /dev/null &&
python -m pipeline --bootstrap \
  --out .local/seed-preview/feed.json \
  --cache .local/seed-preview/retrieval
```

Check `sourceStatus.scholar` and `counts.scholar` in the preview feed after editing seeds. `--bootstrap` starts with empty feed history. To carry history forward, use `--previous PATH` with a previous `feed.json` and its matching `state.json` beside it. Use `--edition YYYY-MM-DD` to set the edition date explicitly.

| Output | What it contains |
| --- | --- |
| `feed.json` | The default picks, source counts and status, paper ID aliases, and links to the candidate pool and available archives. |
| `candidates-YYYY-MM-DD.json` | Candidates, per-source lists, embeddings, scoring signals, and the settings the browser uses to rerank. |
| `state.json` | Publisher history, arXiv checkpoints, aliases, sampled seed IDs, and reserve candidates for future runs. |
| `archive-<venue>.json` | Available conference catalogs for browsing. |

## GitHub Actions refresh

[Refresh ReSearch](../.github/workflows/refresh.yml) runs on Mondays and Thursdays at 14:17 UTC (`17 14 * * 1,4`). Pushes to `main` and manual runs also trigger it. The workflow restores caches, runs tests, fetches the previous publication, and publishes the new website and JSON to GitHub Pages. For the first publication, run **Refresh ReSearch** manually with **Start with an empty feed history** checked. Leave it unchecked for normal refreshes.

If you change the schedule, update both the workflow and the pipeline's edition clock. Change `on.schedule` in `refresh.yml`, then update `SCHEDULE` in [`config.py`](config.py) for the new weekdays and the hour and minute in `edition_time()` in [`__main__.py`](__main__.py). Python numbers weekdays from Monday `0` through Sunday `6`. The pipeline labels a run with the most recent scheduled edition, so a manual run or push between scheduled times can republish the same edition. [GitHub Actions schedule syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule)
