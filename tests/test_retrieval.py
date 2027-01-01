from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import sys

import httpx
import pytest

from pipeline import __main__ as refresh
from pipeline.config import CATEGORIES
from pipeline.diagnostics import enrichment_warning
from pipeline.merge import merge_candidates
from pipeline.profile import DEFAULT_PROFILE, load_topics
from pipeline.sources import arxiv, conferences, cvpr, openreview, pmlr, semantic_scholar, virtual_program
from pipeline.sources.common import read

NOW = datetime(2026, 12, 24, 14, 17, tzinfo=timezone.utc)
TOPICS = load_topics(DEFAULT_PROFILE)
FIXTURE_SEEDS = [{"id": f"2501.{i:05d}", "title": f"Seed paper {i}"} for i in range(1, 13)]


@pytest.fixture
def scholar_seeds(monkeypatch):
    def read_with_fixture(path, default):
        if path == Path(semantic_scholar.__file__).parents[1] / "seeds.json":
            return FIXTURE_SEEDS
        return read(path, default)

    monkeypatch.setattr(semantic_scholar, "read", read_with_fixture)


def test_schedule_and_dropout():
    assert refresh.edition_time(NOW + timedelta(days=1)) == NOW
    assert refresh.edition_time(NOW - timedelta(minutes=1)) == NOW - timedelta(days=3)
    sample = semantic_scholar.dropout_samples
    ids = list(range(16))
    calls = sample(ids, "a")
    assert calls == sample(ids[::-1] + ids, "a") != sample(ids, "b")
    assert len(calls) == 3
    assert all(len(set(row)) == len(row) == 8 for row in calls)
    assert all(len(row) in (7, 8) for row in sample(ids[:-1], "a"))
    assert sample([], "a") == [] and sample([1], "a") == [[1]]


def test_duplicate_identity_and_provenance():
    def row(identifier, ids, author="A"):
        return dict(id=identifier, externalIds=ids, authors=[author, "C"], title="One Paper",
                    evidence=[{"method": identifier}])
    state = {}
    merged = merge_candidates([
        {**row("123", {"arxiv": "123v2"}), "authorAffiliations": [["First University"], []]},
        {**row("s2:abc", {"s2": "abc", "doi": "https://doi.org/X"}),
         "authorAffiliations": [[], ["Second University"]]},
        row("conference", {"doi": "x"}),
        row("unrelated", {}, "B"),
    ], state)
    assert set(merged) == {"123", "unrelated"}
    assert len(merged["123"]["evidence"]) == 3
    assert merged["123"]["authorAffiliations"] == [["First University"], ["Second University"]]
    assert list(merge_candidates([row("s2:abc", {"s2": "abc"})], state)) == ["123"]


class FixtureClient:
    def __init__(self):
        self.now = NOW
        self.samples = []

    def request(self, url, **kwargs):
        params = kwargs.get("params", {})
        if url == "https://arxiv.org/search/":
            return httpx.Response(200, text="<html></html>")
        if "export.arxiv" in url:
            if "id_list" in params:
                return httpx.Response(200, text='''<feed xmlns="http://www.w3.org/2005/Atom">
                    <entry><id>https://arxiv.org/abs/2601.09999v2</id><title>shared</title>
                    <summary>Study</summary><published>2026-01-01T00:00:00Z</published>
                    <author><name>Arxiv Author</name></author></entry></feed>''')
            category = params["search_query"][4:]
            if category == "cs.MA":
                raise httpx.ReadTimeout("offline")
            entries = "".join(f"""
                <entry><id>https://arxiv.org/abs/2612.{i:05}v1</id>
                <title>Robot manipulation {i}</title><summary>Robot manipulation</summary>
                <published>{(self.now - timedelta(hours=3)).isoformat()}</published>
                <author><name>Jane Doe</name></author><category term="{category}"/></entry>"""
                for i in range(60))
            return httpx.Response(200, text=f'<feed xmlns="http://www.w3.org/2005/Atom">{entries}</feed>')
        if "openreview" in url:
            venue = params["content.venueid"]
            notes = []
            for i in range(101):
                fields = dict(title=f"{venue} study {i}", authors=["Jane"], abstract="GRPO",
                              venueid=venue, venue="Poster" if i else "Withdrawn")
                notes.append({"id": venue + str(i), "content": {k: {"value": v} for k, v in fields.items()}})
            return httpx.Response(200, json={"notes": notes, "count": len(notes)})
        if "/static/virtual/data/" in url:
            raise httpx.ReadTimeout("fixture has no program export")
        if "thecvf" in url:
            return httpx.Response(200, text="".join(
                f'<dt class="ptitle"><a href="/content/CVPR2026/html/{i}.html">CVPR {i}</a></dt>'
                f'<dd>Ali, Bo</dd><dd><a href="/content/CVPR2026/papers/{i}.pdf">[pdf]</a></dd>'
                for i in range(100)))
        if "mlr.press" in url:
            if url.endswith("v306/"):
                return httpx.Response(200, text="".join(
                    f'<p class="title">ICML {i}</p><span class="authors">Ali, Bo</span>'
                    f'<p class="links"><a href="{i}.html">abs</a></p>' for i in range(100)))
            return httpx.Response(200, text='<li><a href="/v306/"><b>Volume 306</b></a> Proceedings of ICML 2026</li>')
        if "neurips.cc" in url:
            if "vol38" in url:
                return httpx.Response(200, text='<li><a href="p-Abstract.html">Paper</a> Lin, Lee Main Conference Track</li>')
            return httpx.Response(200, text='<a href="/paper/2025/vol38-main-conference">Main Conference</a>')
        if url.endswith("/batch"):
            requested = set(kwargs["json"]["ids"])
            return httpx.Response(200, json=[dict(paperId=f"seed{i}", title=s["title"],
                externalIds={"ArXiv": s["id"]}, abstract="seed", authors=[{"name": "Ali"}])
                for i, s in enumerate(FIXTURE_SEEDS) if "ARXIV:" + s["id"] in requested])
        if "recommendations" in url:
            self.samples.append(kwargs["json"]["positivePaperIds"])
            return httpx.Response(200, json={"recommendedPapers": [self.record(f"rec{i}") for i in range(50)]})
        field = "citedPaper" if url.endswith("references") else "citingPaper"
        seed = url.split("/")[-2]
        return httpx.Response(200, json={"data": [{field: self.record("shared")}, {field: self.record(field + seed)}]})

    @staticmethod
    def record(key):
        return {"paperId": key, "title": key, "abstract": "Learning", "authors": [{"name": "Bo"}],
                "externalIds": {"ArXiv": "2601.09999"} if key == "shared" else {}}


def test_adapters():
    client = FixtureClient()
    result = arxiv.retrieve(client, NOW, {})
    assert len(result.papers) == 60
    assert set(result.checkpoint) == set(CATEGORIES) - {"cs.MA"}
    assert cvpr.fetch(client, 2026)[0]["authors"] == ["Ali", "Bo"]
    assert pmlr.fetch(client, 2026)[0]["url"].endswith("/v306/0.html")
    assert conferences.neurips(client, 2025)[0]["authors"] == ["Lin", "Lee"]
    assert len(openreview.fetch(client, 2026, "ICLR")) == 100


def test_cvpr_2026_mirror_requires_complete_main_proceedings(monkeypatch):
    proceedings = "https://openaccess.thecvf.com/content/CVPR2026/html/Paper.html"

    class MirrorClient:
        def request(self, url):
            assert url == cvpr.MIRROR_URL
            return httpx.Response(200, json=[{
                "title": "A conference paper", "authors": "Jane Doe; Alex Lee",
                "cvf_html": proceedings, "abstract": "Paper abstract",
                "poster_url": "https://cvpr.thecvf.com/virtual/2026/poster/10",
            }])

    client = MirrorClient()
    assert cvpr.fetch_mirror(client, 2025) == []
    with pytest.raises(ValueError, match="incomplete CVPR 2026 mirror"):
        cvpr.fetch_mirror(client, 2026)
    monkeypatch.setattr(cvpr, "MIRROR_PAPER_COUNT", 1)
    paper, = cvpr.fetch_mirror(client, 2026)
    assert paper["id"] == "CVPR:2026:/content/CVPR2026/html/Paper.html"
    assert paper["url"] == "https://cvpr.thecvf.com/virtual/2026/poster/10"
    assert paper["authors"] == ["Jane Doe", "Alex Lee"]
    assert paper["summary"] == "Paper abstract"


def test_virtual_program_rejects_partial_export_and_preserves_paper_identity():
    class ProgramClient:
        def request(self, url):
            if url.endswith("-abstracts.json"):
                return httpx.Response(200, json={"10": "Paper abstract"})
            event = {
                "id": 10, "name": "A conference paper", "eventtype": "Poster",
                "authors": [{"fullname": "Jane Doe"}], "virtualsite_url": "/virtual/2026/poster/10",
                "paper_url": "https://openreview.net/forum?id=abc", "decision": "Accept (Oral)",
            }
            if "cvpr-2026" in url:
                return httpx.Response(200, json={"count": 5300, "next": "page2", "results": [event]})
            if "cvpr-2025" in url:
                event.update(virtualsite_url="/virtual/2025/poster/10", paper_url="",
                             paper_pdf_url="https://openaccess.thecvf.com/content/CVPR2025/html/Paper.html")
            return httpx.Response(200, json={"count": 2, "next": None,
                                            "results": [event, {**event, "eventtype": "Oral"}]})

    client = ProgramClient()
    with pytest.raises(ValueError, match="incomplete CVPR program export"):
        virtual_program.fetch(client, 2026, "CVPR")
    paper, = virtual_program.fetch(client, 2026, "ICLR")
    assert paper["id"] == "openreview:abc"
    assert paper["url"] == "https://iclr.cc/virtual/2026/poster/10"
    assert paper["pdfUrl"] == "https://openreview.net/pdf?id=abc"
    assert paper["authors"] == ["Jane Doe"]
    assert paper["summary"] == "Paper abstract"
    assert paper["venues"][0]["presentation"] == "oral"
    cvpr_paper, = virtual_program.fetch(client, 2025, "CVPR")
    assert cvpr_paper["id"] == "CVPR:2025:/content/CVPR2025/html/Paper.html"
    assert cvpr_paper["url"] == "https://cvpr.thecvf.com/virtual/2025/poster/10"
    assert cvpr_paper["pdfUrl"].endswith("/CVPR2025/papers/Paper.pdf")


@pytest.mark.parametrize("venue", ["NeurIPS", "CVPR", "ICLR"])
def test_conference_arxiv_link_requires_a_unique_title_and_author_match(tmp_path, venue):
    candidates = {
        "Matching paper": [("2501.00001", "Another paper", "Lin"), ("2501.01234", "Matching paper", "Lin")],
        "Different author": [("2501.00002", "Different author", "Someone else")],
        "Ambiguous paper": [("2501.00003", "Ambiguous paper", "Lin"), ("2501.00004", "Ambiguous paper", "Lin")],
        "Different title": [("2501.00005", "Different paper", "Someone else")],
    }

    class MatchClient:
        def request(self, url, **kwargs):
            params = kwargs["params"]
            if url == "https://arxiv.org/search/":
                assert params["searchtype"] == "title"
                links = "".join(f'<a href="https://arxiv.org/abs/{identifier}">arXiv</a>'
                                for identifier, _, _ in candidates[params["query"]])
                return httpx.Response(200, text=links)
            assert url == "https://export.arxiv.org/api/query"
            requested = set(params["id_list"].split(","))
            rows = "".join(
                f"<entry><id>https://arxiv.org/abs/{identifier}v1</id><title>{title}</title>"
                f"<summary>Study</summary><published>2025-01-01T00:00:00Z</published>"
                f"<author><name>{author}</name></author></entry>"
                for entries in candidates.values() for identifier, title, author in entries if identifier in requested
            )
            return httpx.Response(200, text=f'<feed xmlns="http://www.w3.org/2005/Atom">{rows}</feed>')

    papers = [
        conferences.entry(venue, 2025, "Matching paper", ["Lin", "Lee"], "https://example.org/paper/match"),
        conferences.entry(venue, 2025, "Different author", ["Lee"], "https://example.org/paper/other"),
        conferences.entry(venue, 2025, "Different title", ["Someone else"], "https://example.org/paper/title"),
        conferences.entry(venue, 2025, "Ambiguous paper", ["Lin"], "https://example.org/paper/ambiguous"),
    ]
    conferences.add_arxiv_ids(MatchClient(), papers, tmp_path)
    assert papers[0]["externalIds"]["arxiv"] == "2501.01234"
    assert papers[1]["externalIds"] == {}
    assert papers[2]["externalIds"] == {}
    assert papers[3]["externalIds"] == {}


def test_conference_arxiv_links_reuse_existing_neurips_cache(tmp_path):
    paper = conferences.entry("NeurIPS", 2025, "Matching paper", ["Lin"], "https://example.org/paper/match")
    (tmp_path / "neurips-arxiv.json").write_text(json.dumps({paper["url"]: "2501.01234"}))

    conferences.add_arxiv_ids(None, [paper], tmp_path)

    assert paper["externalIds"]["arxiv"] == "2501.01234"


def test_arxiv_metadata_replaces_abstract_and_stale_names_only_for_matching_records():
    class AtomClient:
        def request(self, url, **kwargs):
            assert kwargs["params"]["id_list"] == "2501.00001,2501.00002,2501.00003"
            return httpx.Response(200, text='''<feed xmlns="http://www.w3.org/2005/Atom">
                <entry><id>https://arxiv.org/abs/2501.00001v2</id><title>Matching paper</title>
                <summary>Summary</summary><published>2025-01-01T00:00:00Z</published>
                <author><name>New Author</name></author></entry>
                <entry><id>https://arxiv.org/abs/2501.00002v1</id><title>Another paper</title>
                <summary>Summary</summary><published>2025-01-01T00:00:00Z</published>
                <author><name>Wrong Match</name></author></entry></feed>''')

    papers = [
        {"id": "one", "bucket": "conference", "title": "Matching paper", "authors": ["Old Author"],
         "summary": "Proceedings abstract", "venues": [{"name": "NeurIPS"}],
         "externalIds": {"arxiv": "2501.00001"}, "authorAffiliations": [["Old University"]],
         "affiliationsAttemptedAt": "2025-01-01T00:00:00Z"},
        {"id": "two", "bucket": "scholar", "title": "Another paper", "authors": ["Source Author"],
         "summary": "Source abstract",
         "externalIds": {"arxiv": "2501.00002"}},
        {"id": "three", "bucket": "conference", "title": "Missing paper", "authors": ["Source Author"],
         "summary": "Missing abstract",
         "externalIds": {"arxiv": "2501.00003"}},
    ]
    arxiv.enrich_metadata(AtomClient(), papers)
    assert papers[0]["authors"] == ["New Author"]
    assert papers[0]["summary"] == "Summary"
    assert "authorAffiliations" not in papers[0] and "affiliationsAttemptedAt" not in papers[0]
    assert papers[1]["authors"] == ["Wrong Match"]
    assert papers[2]["authors"] == ["Source Author"]
    assert papers[1]["summary"] == "Source abstract"
    assert papers[2]["summary"] == "Missing abstract"


def test_arxiv_metadata_lookup_failure_keeps_source_names_and_abstract():
    class OfflineClient:
        def request(self, url, **kwargs):
            raise httpx.ReadTimeout("offline")

    paper = {"id": "one", "bucket": "scholar", "title": "Paper", "authors": ["Source Author"],
             "summary": "Source abstract",
             "externalIds": {"arxiv": "2501.00001"}}
    arxiv.enrich_metadata(OfflineClient(), [paper])
    assert paper["authors"] == ["Source Author"]
    assert paper["summary"] == "Source abstract"


def test_bootstrap_replay_and_rotation(tmp_path, monkeypatch, scholar_seeds):
    client = FixtureClient()
    monkeypatch.setattr(refresh, "enrich_embeddings", lambda *args: None)
    monkeypatch.setattr(refresh, "enrich_citations", lambda *args: None)
    monkeypatch.setattr(refresh, "enrich_affiliations", lambda *args, **kwargs: None)
    path = tmp_path / "feed.json"
    cache = tmp_path / "cache"

    def run(previous, state):
        feed = refresh.publish(path, client.now, previous, state, cache, client, topics=TOPICS)
        assert feed["counts"] == {"arxiv": 10, "scholar": 10, "conference": 10}
        assert len(feed["archives"]) == 4
        assert len({p["id"] for p in feed["items"]}) == 30
        pool = read(tmp_path / feed["candidateUrl"], {})
        saved_state = read(tmp_path / "state.json", {})
        assert feed["sourceStatus"]["scholar"] == "ok"
        scholar_methods = {evidence["method"] for paper in pool["papers"].values()
                           for evidence in paper["evidence"] if evidence["source"] == "scholar"}
        assert {"recommendation", "reference", "followup"} <= scholar_methods
        assert all(len(ids) <= 50 for ids in pool["lists"].values())
        assert feed["publicationId"] == pool["publicationId"] == saved_state["publicationId"]
        assert feed["editionId"] == pool["editionId"] == saved_state["editionId"]
        assert feed["publicationId"] in feed["candidateUrl"]
        return feed

    first = run({}, {})
    enriched = next(p for p in first["items"] if p["id"] == "2601.09999")
    assert enriched["authors"] == ["Arxiv Author"]
    pool = read(tmp_path / first["candidateUrl"], {})
    assert pool["papers"][enriched["id"]]["authors"] == ["Arxiv Author"]
    assert len(client.samples) == 3 and all(len(s) == 6 for s in client.samples)
    reasons = [p.get("reason", "") for p in first["items"]]
    assert any(r.startswith("Cited by") for r in reasons)
    assert any(r.startswith("Cites ") for r in reasons)
    assert "Connected to 12 seed papers" in reasons
    replay = run(first, json.loads((tmp_path / "state.json").read_text()))
    assert first["editionId"] == replay["editionId"]
    assert first["publicationId"] != replay["publicationId"]
    assert first["candidateUrl"] != replay["candidateUrl"]
    assert pool == read(tmp_path / first["candidateUrl"], {})
    assert first["items"] == replay["items"]
    client.now += timedelta(days=4)
    second = run(replay, json.loads((tmp_path / "state.json").read_text()))
    assert not {p["id"] for p in first["items"]}.intersection(p["id"] for p in second["items"])


def test_empty_refresh_preserves_site(tmp_path, monkeypatch):
    path = tmp_path / "feed.json"
    path.write_text("previous")
    monkeypatch.setattr(refresh, "collect", lambda *args: ([], {}, []))
    with pytest.raises(RuntimeError):
        refresh.publish(path, NOW, {}, {}, tmp_path, None, topics=TOPICS)
    assert path.read_text() == "previous"


@pytest.mark.parametrize(("feed_fields", "state_fields", "valid"), [
    ({"publicationId": "first"}, {"publicationId": "second"}, False),
    ({"publicationId": "second"}, {"publicationId": "first"}, False),
    ({"publicationId": "first"}, {}, False),
    ({}, {"publicationId": "first"}, False),
    ({"publicationId": None}, {"publicationId": None}, False),
    ({"publicationId": ""}, {"publicationId": ""}, False),
    ({"publicationId": "first"}, {"publicationId": "first"}, True),
    ({}, {}, True),
])
def test_cli_checks_previous_publication_before_refresh(tmp_path, monkeypatch, feed_fields, state_fields, valid):
    edition = NOW.date().isoformat()
    feed = {"schemaVersion": 2, "editionId": edition, **feed_fields}
    state = {"editionId": edition, **state_fields}
    path = tmp_path / "feed.json"
    path.write_text(json.dumps(feed))
    path.with_name("state.json").write_text(json.dumps(state))
    monkeypatch.setattr(sys, "argv", ["pipeline", "--previous", str(path), "--out", str(path)])
    published = []

    def record_publication(output, now, previous, state, *args, **kwargs):
        published.append((previous, state))

    monkeypatch.setattr(refresh, "publish", record_publication)

    if valid:
        refresh.main()
        assert published == [(feed, state)]
    else:
        with pytest.raises(ValueError, match="Mismatched previous publication and state"):
            refresh.main()
        assert published == []
        assert read(path, {}) == feed


def test_cli_uses_custom_profile_to_prioritize_candidates(tmp_path, monkeypatch, scholar_seeds):
    profile = tmp_path / "custom.toml"
    profile.write_text(
        'arxiv_categories = ["cs.RO"]\n'
        '[topics]\n"Robot study 59" = ["robot manipulation 59"]\n'
        '[[seed_papers]]\nid = "2501.00001"\ntitle = "Seed paper 1"\n'
    )
    path = tmp_path / "feed.json"
    monkeypatch.setattr(sys, "argv", [
        "pipeline", "--bootstrap", "--edition", NOW.date().isoformat(),
        "--profile", str(profile), "--out", str(path), "--cache", str(tmp_path / "cache"),
    ])
    client = FixtureClient()
    monkeypatch.setattr(refresh, "Client", lambda http: client)
    for name in ("enrich_embeddings", "enrich_affiliations"):
        monkeypatch.setattr(refresh, name, lambda *args, **kwargs: None)
    monkeypatch.setattr(refresh, "enrich_citations", lambda *args: enrichment_warning("citations", "Rate limited"))

    refresh.main()

    feed = read(path, {})
    pool = read(path.with_name(feed["candidateUrl"]), {})
    assert pool["lists"]["arxiv"][0] == "2612.00059"
    assert set(read(path.with_name("state.json"), {})["checkpoints"]) == {"cs.RO"}
    assert pool["papers"]["2612.00059"]["tags"] == ["Robot study 59"]
    assert pool["papers"]["2612.00000"]["tags"] == []
    assert client.samples == [["seed0"]]
    assert feed["enrichmentWarnings"] == {"citations": 1}
    assert all(catalog["checked"] == feed["editionId"] and catalog["papers"] >= 100
               for catalog in feed["conferenceCatalogs"].values())
    assert set(feed["conferenceCatalogs"]) == {"CVPR", "ICLR", "ICML", "NeurIPS"}


def test_cli_default_profile_falls_back_to_legacy_seeds_until_cleared(tmp_path, monkeypatch, scholar_seeds):
    profile = tmp_path / "default.toml"
    profile.write_text('[topics]\nRobotics = ["robot manipulation"]\n')
    path = tmp_path / "feed.json"
    cache = tmp_path / "cache"
    monkeypatch.setattr(refresh, "DEFAULT_PROFILE", profile)
    monkeypatch.setattr(sys, "argv", [
        "pipeline", "--bootstrap", "--edition", NOW.date().isoformat(),
        "--out", str(path), "--cache", str(cache),
    ])
    client = FixtureClient()
    monkeypatch.setattr(refresh, "Client", lambda http: client)
    for name in ("enrich_embeddings", "enrich_affiliations", "enrich_citations"):
        monkeypatch.setattr(refresh, name, lambda *args, **kwargs: None)

    refresh.main()
    assert read(path, {})["counts"]["scholar"] == 10
    assert [len(sample) for sample in client.samples] == [6, 6, 6]
    client.samples.clear()
    profile.write_text('seed_papers = []\n[topics]\nRobotics = ["robot manipulation"]\n')

    refresh.main()
    feed = read(path, {})
    assert feed["sourceStatus"]["scholar"] == "disabled"
    assert feed["counts"]["scholar"] == 0
    assert client.samples == []


def test_cache_only_recovery_and_baseline(tmp_path, monkeypatch, scholar_seeds):
    from pipeline.evaluate import compare
    from pipeline.models import Result

    client = FixtureClient()
    for name in ("enrich_embeddings", "enrich_affiliations", "enrich_citations"):
        monkeypatch.setattr(refresh, name, lambda *args, **kwargs: None)
    path = tmp_path / "default/feed.json"
    baseline = tmp_path / "fixed/feed.json"
    refresh.publish(path, NOW, {}, {}, tmp_path / "cache", client, topics=TOPICS)
    refresh.publish(baseline, NOW, {}, {}, tmp_path / "fixed-cache", client, baseline=True, topics=TOPICS)
    assert [len(sample) for sample in client.samples] == [6, 6, 6, 12, 12, 12]
    output = tmp_path / "review.json"
    compare(path, baseline, output)
    assert len(read(output, {})["fixed"]["review"]) == 10
    for source in (arxiv, semantic_scholar, conferences):
        monkeypatch.setattr(source, "retrieve", lambda *args: Result(errors=["offline"]))
    previous = read(path, {})
    state = read(path.with_name("state.json"), {})
    feed = refresh.publish(
        path, NOW + timedelta(days=4), previous, state, tmp_path / "empty", client, topics=TOPICS,
    )
    assert set(feed["sourceStatus"].values()) == {"cached"}
    assert len(feed["items"]) == 30
    assert not feed["archives"]
