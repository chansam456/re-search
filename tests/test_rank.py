from pipeline.profile import DEFAULT_PROFILE, load_topics
from pipeline.rank import match_topics


TOPICS = load_topics(DEFAULT_PROFILE)


def test_match_topics_normalizes_whitespace_and_counts_each_topic_once():
    paper = {"title": "grpo and RLVR", "summary": "Linear\nattention for LLMware"}
    assert match_topics(paper, TOPICS) == ["Reinforcement Learning", "Efficient Architectures"]
