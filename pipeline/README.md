# ReSearch pipeline

The pipeline builds the shared feed and candidate pool. The publisher and browser use the same ranking code to pick up to 30 papers per edition.

## Paper sources

| Bucket | Sources and fallbacks |
| --- | --- |
| arXiv | The Atom API queries categories from the [profile](../profiles/default.toml). The first run looks back seven days. Later runs resume each category's last successful checkpoint with a one-day overlap. |
| Conferences | CVPR tries CVF Open Access, the [pinned 2026 mirror](https://github.com/firetix/awesome-cvpr-2026-papers/tree/3d707941cd0a97065f165aec22a8847d3b301a98), then the official program. ICLR tries its official program, then OpenReview. ICML tries PMLR, then OpenReview. NeurIPS tries OpenReview, then its proceedings. The pipeline rejects truncated program exports and checks catalogs again after seven days. |
| Semantic Scholar | The Graph API enriches candidate citations. Seed-based discovery is optional and off in the default profile. |

The [request client](sources/common.py) spaces requests by host and retries transient errors. If you have a Semantic Scholar API key, set `SEMANTIC_SCHOLAR_API_KEY` in your shell for local runs or add it as a GitHub Actions secret for scheduled runs.

If a source fails, the pipeline can reuse recent candidates and conference catalogs. Check `sourceStatus` and `counts` in `feed.json`. The run stops if it has no eligible candidates.

## Seed papers

Use the [seed paper setup guide](seeds/README.md) to configure seeds. The [Semantic Scholar loader](sources/semantic_scholar.py) resolves them by arXiv ID and sends three reproducible half-size samples per edition to the Recommendations API. The Graph API fetches each seed's references and citations. A paper linked to multiple seeds can fill a bridge slot. Seeds are excluded from the picks.

## Candidate selection and embeddings

```mermaid
flowchart LR
    A[Retrieve arXiv, Semantic Scholar, and conference records] --> B[Merge identities and build candidate pool]
    B --> C[Rank and select an edition]
    C --> D[Match selected CVPR, ICLR, and NeurIPS papers to arXiv]
    D --> E[Fetch arXiv metadata for selected papers with an arXiv ID]
    E --> F[Check shortlisted author affiliations]
    F --> G[Check candidate citations]
    G --> I[Publish feed and candidate pool]
    E -->|No matching arXiv record| H[Keep source metadata]
    H --> F
```

1. [Merge records](merge.py) by external ID or by normalized title and first author when the IDs do not conflict. Keep source evidence and stable paper IDs.
2. [Shortlist](select.py) up to 50 candidates per bucket. Exclude seeds and papers shown in the shared feed in the past 90 days. Tag titles and abstracts with profile keywords.
3. Fetch missing conference abstracts where available. [Embed](embeddings.py) titles and abstracts with SPECTER2. Reuse vectors when the text and model match. Candidates without a vector rank on the remaining signals.
4. Select the edition, then match selected CVPR, ICLR, and NeurIPS papers with missing arXiv IDs by title and first author. Use arXiv metadata when available. Check affiliations across the shortlist and enrich candidate citations with Semantic Scholar.

## How scoring works

The [shared selector](../web/src/lib/ranking.ts) adds four weighted signals and subtracts a penalty for similarity to papers the reader dismissed.

| Signal | How it is calculated |
| --- | --- |
| Interest | Average the cosine similarity to up to three closest compatible seeds. The publisher falls back to topic matches. The browser also scores against saved and finished papers and averages the two scores when both exist. |
| Source quality | arXiv and conferences get 0.5 for one topic match and 1 for two or more. Semantic Scholar uses the higher of the normalized recommendation rank and distinct seed links. |
| Recency | The score halves every three days for arXiv and every 365 days for the other buckets. If a paper has no publication date, it gets 0.5. |
| Diversity | A candidate gets less credit when its embedding is similar to a paper already selected for the edition. |

The browser excludes recently shown, finished, and dismissed papers. It keeps the order for the same edition while all picks still resolve. Reading history stays on the device.

The selector aims for 10 unique papers per bucket. When the pool allows it, conference picks include at least two papers from each venue, and Semantic Scholar picks cover bridges, references, follow-ups, and recommendations. The last two arXiv slots prefer adjacent topics when available.

### What to change

| To change | Edit |
| --- | --- |
| Topic keywords and arXiv categories | Follow the [profile setup guide](../profiles/README.md) to choose or create a profile and use it for local or scheduled runs. |
| Relative weight of each scoring signal | Edit `SETTINGS["weights"]` in [`config.py`](config.py). Each row is ordered as interest, source quality, recency, and diversity. The defaults are `[0.50, 0.30, 0.05, 0.15]` for Semantic Scholar, `[0.60, 0.15, 0.05, 0.20]` for conferences, and `[0.45, 0.10, 0.30, 0.15]` for arXiv. |
| Number and mix of picks | Edit `quota`, `venueMinimum`, and `exploration` in `SETTINGS`. `POOL_LIMIT` controls the candidates available per bucket. `HISTORY_DAYS` controls the repeat window. |
| How strongly dismissals affect the browser | Edit `SETTINGS["negativePenalty"]`. The default of `0.15` scales the highest positive similarity to a dismissed paper. |
| Semantic Scholar sampling | Edit `DROPOUT` and `SAMPLES` in [`config.py`](config.py). `DROPOUT` is the fraction to leave out of each sampled seed list. |
| Recency half-lives and seed similarity | Edit `build_pool` and `score_seeds` in [`select.py`](select.py). |

## Preview an edition locally

From the repository root, use Python 3.13 and Node.js 24, the versions used in GitHub Actions. Activate a Python virtual environment and install the dependencies. The first run may download SPECTER2 model files.

```sh
python -m pip install -r requirements.txt
python -m pipeline --bootstrap \
  --out .local/preview/feed.json \
  --cache .local/preview/retrieval
```

`--bootstrap` starts with empty feed history. To carry history forward, use `--previous PATH` with a previous `feed.json` and its matching `state.json` beside it. Use `--edition YYYY-MM-DD` to set the edition date explicitly.

Each refresh assigns a new `publicationId` to the feed, candidate pool and publisher state. A refresh of the same scheduled edition keeps its `editionId`. The browser checks the feed against its candidate pool, and the publisher checks the prior feed against its state. Legacy pairs without publication IDs still use the edition date.

| Output | What it contains |
| --- | --- |
| `feed.json` | The default picks, source counts and status, paper ID aliases, and links to the candidate pool and available archives. |
| `candidates-YYYY-MM-DD-<publicationId>.json` | Candidates, per-source lists, embeddings, scoring signals, and the settings the browser uses to rerank. The feed points to this file through `candidateUrl`. |
| `state.json` | Publisher history, arXiv checkpoints, aliases, sampled seed IDs, and reserve candidates for future runs. |
| `archive-<venue>.json` | Available conference catalogs. The dashboard and extension load the feed and candidate pool. |

## GitHub Actions refresh

[Refresh ReSearch](../.github/workflows/refresh.yml) runs on Mondays and Thursdays at 14:17 UTC, on pushes to `main`, and on demand. For the first publication, run it manually with **Start with an empty feed history** checked. Leave it unchecked for normal refreshes.

Before deploying, Actions checks the feed, candidate pool, state, and declared archives. It requires the expected edition, matching publication IDs, and full arXiv and conference quotas. Cached picks count. If validation or the build fails, Pages keeps serving the previous publication.

After deploying, Actions checks the public files against the validated build's fingerprint. A passing check saves a verification record. The record and Pages artifact expire after 30 days.

The run summary lists source status, pick counts, catalog ages, and enrichment warning counts. See the refresh log for individual warnings and venue shortages.

[Check published feed health](../.github/workflows/feed-health.yml) runs Tuesdays and Fridays at 14:37 UTC, after the 24-hour grace period. It fails if the public feed is unreadable or its edition is overdue, even if the refresh timestamp is recent.

### Restore a verified publication

In **Actions → Roll back ReSearch Pages → Run workflow**, select `main`. Leave the run ID blank for the latest successful refresh, or enter an earlier successful refresh run ID. The source run needs an unexpired Pages artifact and verification record.

Rollback validates the artifact, redeploys the saved site and publisher state, then checks the public files against the original fingerprint. If the public check fails, inspect the rollback run before refreshing. After a successful rollback, the next refresh uses the restored feed and state.

If you change the schedule, update `on.schedule` in the refresh and feed-health workflows, `SCHEDULE` in [`config.py`](config.py), the hour and minute in [`schedule.py`](schedule.py), and the dashboard's [staleness check](../web/src/lib/feedStatus.ts). The pipeline labels a run with the most recent scheduled edition, so a manual run or push between scheduled times can republish the same edition. [GitHub Actions schedule syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule)
