"""Build a twice-weekly static edition with independently recoverable sources."""
import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from shutil import copytree
from uuid import uuid4

import httpx

from pipeline.affiliations import enrich_affiliations
from pipeline.citations import enrich_citations
from pipeline.config import CATEGORIES, HISTORY_DAYS, SETTINGS, VENUES
from pipeline.diagnostics import count_enrichment_warnings
from pipeline.embeddings import enrich_embeddings
from pipeline.merge import merge_candidates
from pipeline.models import Result
from pipeline.profile import DEFAULT_PROFILE, load_profile
from pipeline.evaluate import compare
from pipeline.schedule import edition_time
from pipeline.select import build_pool, score_seeds, select_edition
from pipeline.sources import arxiv, conferences, semantic_scholar
from pipeline.sources.common import Client, read, save


def collect(client, now, cache, state, baseline=False, arxiv_categories=CATEGORIES, seed_papers=None):
    if seed_papers is None:
        seed_papers = semantic_scholar.load_legacy_seeds()
    sources = {
        "arxiv": lambda: arxiv.retrieve(client, now, state.get("checkpoints", {}), arxiv_categories),
        "scholar": lambda: semantic_scholar.retrieve(client, now, cache, seed_papers, baseline),
        "conference": lambda: conferences.retrieve(client, now, cache),
    }
    records = []
    seen = state.setdefault("firstSeen", {})
    statuses = {}
    seeds = []
    for name, fetch in sources.items():
        if name == "scholar" and seed_papers == []:
            state["samples"] = []
            statuses[name] = "disabled"
            print("scholar: disabled (no seed papers)", flush=True)
            continue
        print(f"{name}: starting retrieval", flush=True)
        try:
            result = fetch()
        except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError) as error:
            print(f"{name}: invalid source response ({error})")
            result = Result(errors=[str(error)])
        rows = result.papers
        for paper in rows:
            if name != "conference":
                key = name + ":" + paper["id"]
                first = seen.setdefault(key, now.date().isoformat())
                for evidence in paper["evidence"]:
                    evidence["firstSeen"] = first
        status = result.status
        cached = 0
        if name == "arxiv" and result.checkpoint:
            state["checkpoints"] = result.checkpoint
        if name == "scholar":
            seeds = result.checkpoint.get("seeds", [])
            state["samples"] = result.checkpoint.get("samples", [])
        if name != "conference":
            path = cache / f"{name}-pool.json"
            previous = read(path, state.get("reserve", {}).get(name, []))
            ids = {p["id"] for p in rows}
            cutoff = (now - timedelta(days=30 if name == "arxiv" else 7)).date().isoformat()
            for old in previous:
                if name == "arxiv" and not any(c in arxiv_categories for c in old.get("categories", [])):
                    continue
                if old["id"] not in ids and old["evidence"][0]["firstSeen"] >= cutoff:
                    old.pop("signals", None)
                    old.pop("curated", None)
                    rows.append(old)
                    cached += 1
            if rows:
                save(path, rows)
            if cached and cached == len(rows):
                status = "cached"
        elif not rows:
            rows = state.get("reserve", {}).get("conference", [])
            if rows:
                status = "cached"
                cached = len(rows)
            else:
                state["conferenceCatalogs"] = {}
        else:
            state["conferenceCatalogs"] = result.checkpoint
        if result.errors:
            print(f"{name}: {len(result.errors)} warnings, first: {result.errors[0]}")
        print(f"{name}: {len(rows) - cached} fetched, {cached} cached, {status}")
        statuses[name] = status
        records.extend(rows)
    oldest = (now - timedelta(days=HISTORY_DAYS)).date().isoformat()
    state["firstSeen"] = {key: day for key, day in seen.items() if day >= oldest}
    return records, statuses, seeds


def publish(output, now, previous, state, cache, client, baseline=False, *,
            topics: dict[str, list[str]], arxiv_categories=CATEGORIES, seed_papers=None,
            enrichment_warnings=None):
    edition = now.date().isoformat()
    print(f"Building edition {edition}", flush=True)
    identities = state.setdefault("identities", {})
    old_items = previous.get("items", [])
    if old_items and "editionId" not in previous:
        legacy = [{**p, "externalIds": {"arxiv": p["id"]}} for p in old_items]
        merge_candidates(legacy, identities)
        state["history"] = {previous["generatedAt"][:10]: [p["id"] for p in legacy]}
    cutoff = (now - timedelta(days=HISTORY_DAYS)).date().isoformat()
    history = {day: ids for day, ids in state.get("history", {}).items() if cutoff <= day < edition}
    records, statuses, seeds = collect(client, now, cache, state, baseline, arxiv_categories, seed_papers)
    print(f"Merging and shortlisting {len(records)} retrieved records", flush=True)
    merge_candidates(seeds, identities)
    merged = merge_candidates(records, identities)
    # A graph response directly verifies the seed-to-candidate relationship.
    seed_ids = {s["externalIds"]["s2"]: s["externalIds"].get("arxiv", s["id"]) for s in seeds}
    for paper in merged.values():
        for evidence in paper["evidence"]:
            if evidence["method"] in ("reference", "followup"):
                evidence["seedPaperId"] = seed_ids.get(evidence["seedIds"][0], "s2:" + evidence["seedIds"][0])
    aliases = identities["aliases"]
    excluded = {aliases.get(i, i) for ids in history.values() for i in ids}
    excluded.update(aliases.get(s["id"], s["id"]) for s in seeds)

    def enrich_conference_abstracts(candidates):
        print(f"Enriching abstracts for {len(candidates)} shortlisted conference candidates", flush=True)
        conferences.add_abstracts(client, candidates, cache)

    pool = build_pool(merged, excluded, now, topics, arxiv_categories,
                      enrich_conference_abstracts=enrich_conference_abstracts)
    candidates = list(pool["papers"].values())
    if not candidates:
        raise RuntimeError("No eligible papers. Keeping the previous deployment.")

    vector_cache = cache / "vectors.json"
    print(f"Preparing embeddings for {len(candidates)} candidates and {len(seeds)} seeds", flush=True)
    enrich_embeddings(candidates + seeds, old_items + read(vector_cache, []))
    save(vector_cache, [{k: p[k] for k in ("id", "title", "summary", "embedding", "embeddingModel")}
                        for p in candidates + seeds if p.get("embedding")])
    score_seeds(pool, seeds)
    print("Ranking candidates and filling source quotas", flush=True)
    items = select_edition(pool)
    if not baseline:
        conferences.add_arxiv_ids(client, items, cache)
        arxiv_pdfs = arxiv.enrich_metadata(client, items)
        selected_ids = {item["id"] for item in items}
        affiliation_papers = items + [paper for paper in candidates if paper["id"] not in selected_ids]
        print(f"Checking author affiliations for {len(affiliation_papers)} shortlisted papers", flush=True)
        enrich_affiliations(affiliation_papers, old_items, arxiv_pdfs, cache=cache)
        for item in items:
            original = pool["papers"][item["id"]]
            original["externalIds"] = item["externalIds"]
            original["authors"] = item["authors"]
            original["summary"] = item["summary"]
            for field in ("authorAffiliations", "affiliationsAttemptedAt"):
                if field in item:
                    original[field] = item[field]
                else:
                    original.pop(field, None)
        print(f"Checking citations for {len(candidates)} candidates", flush=True)
        enrich_citations(candidates, old_items, client)
    for candidate in candidates:
        if "references" in candidate:
            candidate["references"] = sorted({aliases.get(i, i) for i in candidate["references"]})
    for item in items:
        original = pool["papers"][item["id"]]
        for field in ("references", "referencesCheckedAt"):
            if field in original:
                item[field] = original[field]

    counts = Counter(p["bucket"] for p in items)
    if len({p["id"] for p in items}) != len(items) or any(v > SETTINGS["quota"] for v in counts.values()):
        raise ValueError("Invalid edition allocation")
    history[edition] = [p["id"] for p in items]
    state["history"] = history
    trials = state.setdefault("comparisonEditions", [])
    if not baseline and statuses["scholar"] == "ok" and previous and edition not in trials and len(trials) < 4:
        trials.append(edition)
    state["editionId"] = edition
    publication_id = uuid4().hex
    state["publicationId"] = publication_id
    pool["publicationId"] = publication_id
    state["reserve"] = {
        name: [{**pool["papers"][key], "evidence": [
            e for e in pool["papers"][key]["evidence"] if e["source"] == name
        ]} for key in pool["lists"][name] if key not in history[edition]]
        for name in ("arxiv", "scholar", "conference")
    }
    feed = {
        "schemaVersion": 2, "editionId": edition, "publicationId": publication_id,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "items": items, "sourceStatus": statuses, "archives": {},
        "conferenceCatalogs": state.get("conferenceCatalogs", {}),
        "enrichmentWarnings": dict(enrichment_warnings or {}),
        "aliases": {key: value for key, value in aliases.items() if key != value},
        "counts": {name: counts[name] for name in SETTINGS["weights"]},
        "candidateUrl": f"candidates-{edition}-{publication_id}.json",
    }
    print(f"{len(merged)} unique papers, {len(candidates)} shortlisted, "
          f"{sum(bool(p.get('embedding')) for p in candidates)} embedded")
    for source, ids in pool["lists"].items():
        print(f"{source}: {len(ids)} eligible, {counts[source]}/{SETTINGS['quota']} selected")

    print("Writing the feed, candidate pool, state, and available archives", flush=True)
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as directory:
        stage = Path(directory)
        for venue in VENUES:
            archive = [{k: paper[k] for k in ("id", "title", "authors", "url", "pdfUrl", "venues", "tags", "publishedAt")
                        if k in paper} for paper in merged.values()
                       if any(v["name"] == venue for v in paper["venues"])]
            if archive and statuses["conference"] != "cached":
                filename = f"archive-{venue}.json"
                feed["archives"][venue] = filename
                save(stage / filename, archive)
        save(stage / feed["candidateUrl"], pool)
        save(stage / "state.json", state)
        save(stage / output.name, feed)
        for path in stage.iterdir():
            if path.name != output.name:
                path.replace(output.parent / path.name)
        (stage / output.name).replace(output)
    return feed


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=Path("web/public/data/feed.json"))
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--bootstrap", action="store_true")
    mode.add_argument("--previous", type=Path)
    parser.add_argument("--edition")
    parser.add_argument("--cache", type=Path, default=Path(".local/retrieval"))
    parser.add_argument("--profile", type=Path, default=DEFAULT_PROFILE,
                        help="TOML research profile with topics, arXiv categories, and seeds (default: profiles/default.toml)")
    parser.add_argument("--baseline", action="store_true", help="Run a fixed-seed comparison outside the site")
    args = parser.parse_args()
    try:
        profile = load_profile(args.profile)
    except (OSError, ValueError) as error:
        parser.error(f"invalid --profile {args.profile}: {error}")
    now = edition_time(datetime.now(timezone.utc), args.edition)
    previous = {}
    state = {}
    if not args.bootstrap:
        path = args.previous or args.out
        previous = json.loads(path.read_text())
        if previous.get("schemaVersion") == 2:
            state = json.loads(path.with_name("state.json").read_text())
            if state["editionId"] != previous["editionId"]:
                raise ValueError("Mismatched previous edition and state")
            if "publicationId" in previous or "publicationId" in state:
                publication_id = previous.get("publicationId")
                if (
                    not isinstance(publication_id, str)
                    or not publication_id.strip()
                    or publication_id != state.get("publicationId")
                ):
                    raise ValueError("Mismatched previous publication and state")
    published_path = args.out
    if args.baseline:
        state.get("reserve", {}).pop("scholar", None)
        if args.bootstrap:
            raise ValueError("Use the same previous feed for the baseline and dropout")
        args.out = Path(".local/baseline") / now.date().isoformat() / "feed.json"
        # Share the same conference catalogs and public graph cache. Isolate
        # the baseline candidate pool and vector writes from the primary run.
        baseline_cache = args.cache.parent / "fixed-seed-cache"
        if args.cache.exists():
            copytree(args.cache, baseline_cache, dirs_exist_ok=True,
                     ignore=lambda path, names: {"scholar-pool.json"})
        args.cache = baseline_cache
    with count_enrichment_warnings() as warnings, httpx.Client(timeout=30, follow_redirects=True) as http:
        publish(args.out, now, previous, state, args.cache, Client(http), args.baseline,
                topics=profile.topics, arxiv_categories=profile.arxiv_categories, seed_papers=profile.seed_papers,
                enrichment_warnings=warnings)
    if args.baseline:
        compare(published_path, args.out, Path(".local/comparison.json"))


if __name__ == "__main__":
    main()
