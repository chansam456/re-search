"""Attach verified outgoing references to public feed entries."""

import re
from datetime import datetime, timedelta, timezone

import httpx

from pipeline.diagnostics import enrichment_warning
from pipeline.sources.common import Client


def provider_id(paper):
    ids = paper.get("externalIds", {})
    if ids.get("s2"):
        return ids["s2"]
    if ids.get("doi"):
        return "DOI:" + ids["doi"]
    if ids.get("arxiv"):
        return "ARXIV:" + ids["arxiv"]
    if ":" not in paper["id"]:
        return "ARXIV:" + paper["id"]
    return None


def enrich_citations(papers: list[dict], previous: list[dict], client=None) -> None:
    if client is None:
        with httpx.Client(timeout=15) as http:
            return enrich_citations(papers, previous, Client(http))
    cached = {paper["id"]: paper for paper in previous}
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(days=7)).isoformat()
    pending = []
    for paper in papers:
        old = cached.get(paper["id"], {})
        if old.get("url") == paper["url"] and "references" in old:
            paper["references"] = old["references"]
            paper["referencesCheckedAt"] = old.get("referencesCheckedAt", "")
        if provider_id(paper) and paper.get("referencesCheckedAt", "") < cutoff:
            pending.append(paper)

    pending.sort(key=lambda paper: paper.get("referencesCheckedAt", ""))
    for start in range(0, len(pending), 25):
        batch = pending[start:start + 25]
        try:
            response = client.request(
                "https://api.semanticscholar.org/graph/v1/paper/batch",
                params={"fields": "externalIds,references.externalIds"},
                json={"ids": [provider_id(paper) for paper in batch]},
            )
            response.raise_for_status()
            records = response.json()
            if not isinstance(records, list):
                raise ValueError("Expected a batch of papers")
            by_id = {provider_id(paper): paper for paper in batch}
            for record in records:
                if not record or not isinstance(record.get("references"), list):
                    continue
                ids = record.get("externalIds") or {}
                paper = (by_id.get(record.get("paperId")) or by_id.get("ARXIV:" + (ids.get("ArXiv") or ""))
                         or by_id.get("DOI:" + (ids.get("DOI") or "").lower()))
                if not paper:
                    continue
                references = set()
                for reference in record["references"]:
                    identifier = ((reference or {}).get("externalIds") or {}).get("ArXiv")
                    if identifier:
                        references.add(re.sub(r"v\d+$", "", identifier))
                    elif reference and reference.get("paperId"):
                        references.add("s2:" + reference["paperId"])
                references.discard(paper["id"])
                paper["references"] = sorted(references)
                paper["referencesCheckedAt"] = now.isoformat()
        except (httpx.HTTPError, ValueError, AttributeError, TypeError) as error:
            enrichment_warning("citations", f"Skipping remaining citation lookups: {error}")
            break
