"""Summarize a publication and optionally check the public refresh deadline."""

import argparse
from datetime import date, datetime, timedelta, timezone
import json
from pathlib import Path

from pipeline.config import CATALOG_REFRESH_DAYS, SETTINGS, VENUES
from pipeline.diagnostics import ENRICHMENT_STAGES
from pipeline.schedule import edition_time


def refresh_overdue(feed, now):
    # Match the dashboard's one-day grace period.
    due = edition_time(now - timedelta(days=1))
    edition = date.fromisoformat(feed["editionId"])
    generated = datetime.fromisoformat(feed["generatedAt"])
    return due, edition < due.date() or generated < due


def number(value):
    return str(value) if type(value) is int and value >= 0 else "Unknown"


def publication_report(feed, now):
    edition = date.fromisoformat(feed["editionId"])
    generated = datetime.fromisoformat(feed["generatedAt"])
    lines = [
        "## Feed publication",
        "",
        f"Edition **{edition.isoformat()}**. Last refresh **{generated.isoformat()}**.",
        "",
        "| Source | Status | Picks |",
        "| --- | --- | ---: |",
    ]
    statuses = feed.get("sourceStatus", {})
    counts = feed.get("counts", {})
    known = ("ok", "partial", "cached", "failed", "disabled")
    for source in SETTINGS["weights"]:
        status = statuses.get(source)
        lines.append(f"| {source} | {status if status in known else 'Unknown'} | {number(counts.get(source))} |")

    lines.extend(["", "| Conference | Catalog year | Last validated edition | Age in UTC days | Catalog papers |",
                  "| --- | ---: | --- | ---: | ---: |"])
    catalogs = feed.get("conferenceCatalogs", {})
    for venue in VENUES:
        catalog = catalogs.get(venue)
        if not catalog:
            lines.append(f"| {venue} | Unknown | Unknown | Unknown | Unknown |")
            continue
        checked = date.fromisoformat(catalog["checked"])
        age = (now.date() - checked).days
        age_label = f"{age} (check due)" if age >= CATALOG_REFRESH_DAYS else number(age)
        lines.append(f"| {venue} | {number(catalog['year'])} | {checked.isoformat()} | "
                     f"{age_label} | {number(catalog['papers'])} |")

    lines.extend(["", "### Enrichment warnings", ""])
    warnings = feed.get("enrichmentWarnings")
    if warnings is None:
        lines.append("This publication has no enrichment diagnostics.")
    elif not warnings:
        lines.append("No enrichment warnings recorded.")
    else:
        lines.extend(f"- {label}: {number(warnings[stage])}" for stage, label in ENRICHMENT_STAGES.items()
                     if warnings.get(stage))
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("feed", type=Path)
    parser.add_argument("--check-schedule", action="store_true",
                        help="Fail if the latest edition due after the one-day grace period is missing")
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    feed = json.loads(args.feed.read_text())
    print(publication_report(feed, now))
    if args.check_schedule:
        due, overdue = refresh_overdue(feed, now)
        print(f"\n**Schedule check:** {'Overdue' if overdue else 'Up to date'}. "
              f"Expected edition {due.date().isoformat()} or newer.")
        return int(overdue)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
