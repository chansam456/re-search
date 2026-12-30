from datetime import datetime, timezone

from pipeline.config import POOL_LIMIT
from pipeline.rank import match_topics
from pipeline.select import build_pool


def test_match_topics_normalizes_whitespace_and_counts_each_topic_once():
    topics = {
        "Reinforcement Learning": ["GRPO", "RLVR"],
        "Efficient Architectures": ["linear attention"],
        "Language Models": ["LLM"],
    }
    paper = {"title": "grpo and RLVR", "summary": "Linear\nattention for LLMware"}
    assert match_topics(paper, topics) == ["Reinforcement Learning", "Efficient Architectures"]


def test_conference_abstracts_change_ranking_with_a_bounded_fetch():
    papers = {
        f"paper:{index:03}": {
            "id": f"paper:{index:03}",
            "title": "Example paper",
            "summary": "",
            "evidence": [{"source": "conference"}],
            "venues": [{"name": "CVPR"}],
        }
        for index in range(POOL_LIMIT + 1)
    }
    promoted = f"paper:{POOL_LIMIT - 1:03}"

    def enrich(candidates):
        assert [paper["id"] for paper in candidates] == list(papers)[:POOL_LIMIT]
        candidates[-1]["summary"] = "An approach to linear attention."

    pool = build_pool(papers, set(), datetime(2026, 1, 1, tzinfo=timezone.utc),
                      {"Architectures": ["linear attention"]}, enrich_conference_abstracts=enrich)

    assert pool["lists"]["conference"][0] == promoted
    assert pool["papers"][promoted]["tags"] == ["Architectures"]
    assert pool["papers"][promoted]["signals"]["conference"][0] == 0.5
