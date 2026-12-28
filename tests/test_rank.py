from datetime import datetime, timedelta, timezone

from pipeline.profile import DEFAULT_PROFILE, load_topics
from pipeline.rank import match_topics, rank_papers, score_paper


NOW = datetime(2026, 12, 25, tzinfo=timezone.utc)
TOPICS = load_topics(DEFAULT_PROFILE)


def test_match_topics_normalizes_whitespace_and_counts_each_topic_once():
    paper = {"title": "grpo and RLVR", "summary": "Linear\nattention for LLMware"}
    assert match_topics(paper, TOPICS) == ["Reinforcement Learning", "Efficient Architectures"]


def test_score_paper_recency_and_caps():
    assert score_paper({"tags": ["a"], "publishedAt": NOW.isoformat()}, NOW, TOPICS) == 70
    older = NOW - timedelta(days=3)
    assert score_paper({"tags": [], "publishedAt": older.isoformat()}, NOW, TOPICS) == 20
    future = NOW + timedelta(hours=1)
    assert score_paper({"tags": ["a", "b", "c"], "publishedAt": future.isoformat()}, NOW, TOPICS) == 100


def test_rank_papers_rescores_history_and_breaks_ties_by_date_then_id():
    paper = {"title": "Example", "summary": "", "publishedAt": NOW.isoformat()}
    older = (NOW - timedelta(days=6)).isoformat()
    ranked = rank_papers([
        dict(paper, id="z", tags=["stale"], score=99),
        dict(paper, id="a", title="GRPO", publishedAt=older),
        dict(paper, id="b"),
        dict(paper, id="c", summary="human feedback"),
    ], TOPICS, now=NOW)

    assert [item["id"] for item in ranked] == ["c", "b", "z", "a"]
    assert [item["score"] for item in ranked] == [70, 40, 40, 40]
    assert ranked[2]["tags"] == []
