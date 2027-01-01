# ReSearch pipeline

The pipeline builds the shared research feed and a larger candidate pool. Python fetches, deduplicates, and enriches papers. The publisher and the browser use the same ranking code to choose up to 30 papers per edition.

## Paper sources

| Bucket | Where the papers come from |
| --- | --- |
| arXiv | The Atom API at `export.arxiv.org/api/query`, queried by category from the selected [TOML profile](../profiles/default.toml). The first run looks back seven days. Later runs resume from each category's last successful checkpoint with a one-day overlap. |
| Conferences | CVPR tries CVF Open Access, a [pinned mirror of the 2026 main proceedings](https://github.com/firetix/awesome-cvpr-2026-papers/tree/3d707941cd0a97065f165aec22a8847d3b301a98), then the official CVPR program export. ICLR tries its official program export, then the OpenReview Notes API. Truncated program exports are rejected so retrieval can fall back to an earlier year. ICML tries PMLR proceedings first, then OpenReview. NeurIPS tries OpenReview first, then the NeurIPS proceedings. The pipeline checks cached catalogs for updates after seven days. |
| Semantic Scholar | When the profile has seeds, the Graph API resolves them and fetches their references and citations. The Recommendations API finds related papers from samples of the seed list. The default profile has no seeds. The pipeline still uses the Graph API to enrich candidate citations. |

The [request client](sources/common.py) spaces requests by host and retries transient errors. If you have a Semantic Scholar API key, set `SEMANTIC_SCHOLAR_API_KEY` in your shell for local runs or add it as a GitHub Actions secret for scheduled runs.

The pipeline can reuse recent candidates and conference catalogs when a source fails. Check `sourceStatus` and `counts` in `feed.json` to see what the run found and selected. If the run has no eligible candidates, it fails before publishing a new feed.

## Seed papers

To choose or update seeds for your feed, follow the [seed paper setup guide](seeds/README.md).

The [Semantic Scholar loader](sources/semantic_scholar.py) resolves the seeds by arXiv ID. For each edition, it uses the date to draw three reproducible samples that each keep about half the resolved seeds. Each sample goes to the Recommendations API as positive examples. The Graph API looks up references and citations for every resolved seed. A paper linked to more than one seed can fill a bridge slot. The seed papers themselves are excluded from the recommendations.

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

1. [Merge records](merge.py) that share an external identifier or have a matching normalized title and first author with compatible identifiers. Keep the source evidence and stable paper IDs across editions.
2. [Build shortlists](select.py) after excluding seeds and papers published in the shared feed in the previous 90 days. Tag titles and abstracts using the profile's keywords. Keep up to 50 candidates per bucket. arXiv prioritizes new arrivals and rotates through categories. Conference lists give each venue room in the shortlist. Semantic Scholar favors papers with recommendation or citation evidence.
3. Fill in missing abstracts for shortlisted proceedings papers where available, then [embed](embeddings.py) each candidate and seed. The pipeline downloads the SPECTER2 base model and retrieval adapter from Hugging Face and runs them locally on the title and abstract. It stores each 768-dimensional vector as compact integers and reuses it when the paper text and model match. Without a usable embedding, a paper can still rank using its other signals.
4. Rank and select the edition. For selected CVPR, ICLR, and NeurIPS papers, try to match missing arXiv IDs using the title and first author. Use arXiv metadata when available and keep the source metadata if the fetch fails. Check missing author affiliations for the full shortlist and look up citation links for the candidate pool through Semantic Scholar.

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

[Refresh ReSearch](../.github/workflows/refresh.yml) runs on Mondays and Thursdays at 14:17 UTC (`17 14 * * 1,4`). Pushes to `main` and manual runs also trigger it. The workflow restores caches, runs tests, fetches the previous publication, and publishes the new website and JSON to GitHub Pages. For the first publication, run **Refresh ReSearch** manually with **Start with an empty feed history** checked. Leave it unchecked for normal refreshes.

Before deployment, Actions validates the staged feed, candidate pool, state and every declared archive. It requires the scheduled edition for that run, matching publication IDs and a full arXiv and conference allocation at the configured quota. Cached picks count toward the quota. Semantic Scholar is optional. The validator reports source status and conference venue shortages in the log. If validation or the subsequent build fails, Actions skips deployment and Pages continues serving the previous publication.

After deployment, Actions fetches the same JSON files from Pages and compares a fingerprint of their contents with the validated build. The smoke check retries to allow for propagation. A passing check saves a verification record. Both the record and the original Pages artifact have a 30-day retention period.

The refresh job summary reports source status, the number of picks per source, and each conference catalog's year, last validated edition date, age and paper count. An age of seven days means the catalog is due for another check. The summary counts enrichment warnings by stage. The refresh log has the individual warnings.

[Check published feed health](../.github/workflows/feed-health.yml) reads the public feed on Tuesdays and Fridays at 14:37 UTC, after the 24-hour grace period for the Monday and Thursday editions. It reports the same details for the live publication and fails if the feed is overdue or unreadable. A new refresh timestamp on an older edition still counts as overdue. Older publications show unknown catalog ages and mark enrichment diagnostics as unavailable.

### Restore a verified publication

In **Actions → Roll back ReSearch Pages → Run workflow**, use the `main` branch. Leave the run ID blank to restore the latest successful refresh, or enter an earlier successful refresh run ID if you need to undo a publication that passed its smoke check. The source run must have both its Pages artifact and verification record. Runs from before the verification record was added and runs with expired artifacts cannot be restored.

The workflow validates the old artifact before deploy, restores the built site and publisher state together, and checks the public files against the original fingerprint. It does not run retrieval or rebuild the site. If the artifact fails validation, the current site stays live. If the public check fails, inspect the rollback run before starting a refresh. Once the restore passes, a normal refresh uses the restored feed and state as its starting point.

If you change the schedule, update `on.schedule` in the refresh and feed-health workflows, `SCHEDULE` in [`config.py`](config.py), the hour and minute in [`schedule.py`](schedule.py), and the dashboard's [staleness check](../web/src/lib/feedStatus.ts). The pipeline labels a run with the most recent scheduled edition, so a manual run or push between scheduled times can republish the same edition. [GitHub Actions schedule syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule)
