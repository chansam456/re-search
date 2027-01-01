from datetime import datetime

import pytest

from pipeline.diagnostics import count_enrichment_warnings, enrichment_warning
from pipeline.report import publication_report, refresh_overdue


@pytest.mark.parametrize(("now", "expected", "overdue"), [
    ("2026-12-29T14:16:59Z", "2026-12-24", False),
    ("2026-12-29T14:17:00Z", "2026-12-28", True),
    ("2027-01-01T14:16:59Z", "2026-12-28", False),
    ("2027-01-01T14:17:00Z", "2026-12-31", True),
])
def test_schedule_check_uses_the_due_edition_even_if_an_older_edition_was_just_refreshed(now, expected, overdue):
    instant = datetime.fromisoformat(now)
    previous = "2026-12-24" if instant.month == 12 else "2026-12-28"
    due, stale = refresh_overdue({"editionId": previous, "generatedAt": now}, instant)
    assert due.date().isoformat() == expected
    assert stale is overdue
    assert not refresh_overdue({"editionId": expected, "generatedAt": now}, instant)[1]


def test_report_lists_source_counts_catalog_age_and_warning_counts():
    now = datetime.fromisoformat("2027-01-01T15:00:00Z")
    feed = {
        "editionId": "2026-12-31", "generatedAt": "2026-12-31T15:00:00Z",
        "sourceStatus": {"arxiv": "cached", "scholar": "disabled"},
        "counts": {"arxiv": 10, "scholar": 0},
        "conferenceCatalogs": {"CVPR": {"year": 2026, "checked": "2026-12-24", "papers": 100}},
        "enrichmentWarnings": {"citations": 1},
    }
    report = publication_report(feed, now)
    assert "| arxiv | cached | 10 |" in report
    assert "| scholar | disabled | 0 |" in report
    assert "| CVPR | 2026 | 2026-12-24 | 8 (check due) | 100 |" in report
    assert "| ICLR | Unknown | Unknown | Unknown | Unknown |" in report
    assert "- Citations: 1" in report
    del feed["enrichmentWarnings"]
    assert "no enrichment diagnostics" in publication_report(feed, now)


def test_enrichment_warnings_are_counted_by_stage_per_run():
    with count_enrichment_warnings() as counts:
        enrichment_warning("citations", "Rate limited")
        enrichment_warning("affiliations", "PDF parse failed")
        enrichment_warning("affiliations", "PDF unavailable")
    assert counts == {"citations": 1, "affiliations": 2}
    with count_enrichment_warnings() as next_counts:
        assert not next_counts
