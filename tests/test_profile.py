import sys

import pytest

from pipeline import __main__ as refresh
from pipeline.profile import load_topics


@pytest.mark.parametrize("contents", [
    "",
    "[topics]",
    "[topics]\nRL = \"GRPO\"",
    "[topics]\nRL = []",
    "[topics]\nRL = [42]",
    "[topics]\nRL = [\" \"]",
    "[topics]\n\" \" = [\"GRPO\"]",
    "unexpected = true\n[topics]\nRL = [\"GRPO\"]",
])
def test_profile_requires_a_topic_table_with_names_and_keywords(tmp_path, contents):
    path = tmp_path / "invalid.toml"
    path.write_text(contents)

    with pytest.raises(ValueError):
        load_topics(path)


@pytest.mark.parametrize("contents", [
    None,
    "[topics",
    "[topics]\nRL = []",
    'arxiv_categories = []\n[topics]\nRL = ["GRPO"]',
    'arxiv_categories = ["cs.LG OR cat:cs.CL"]\n[topics]\nRL = ["GRPO"]',
    'seed_papers = "2501.00001"\n[topics]\nRL = ["GRPO"]',
    'seed_papers = ["2501.00001"]\n[topics]\nRL = ["GRPO"]',
    'seed_papers = [{id = "2501.00001"}]\n[topics]\nRL = ["GRPO"]',
    'seed_papers = [{id = "2501.00001v2", title = "Seed paper"}]\n[topics]\nRL = ["GRPO"]',
    'seed_papers = [{id = "2501.00001", title = " "}]\n[topics]\nRL = ["GRPO"]',
    'seed_papers = [{id = "2501.00001", title = "Seed paper"}, {id = "2501.00001", title = "Duplicate"}]\n[topics]\nRL = ["GRPO"]',
])
def test_cli_rejects_invalid_profile_before_reading_previous_feed(tmp_path, monkeypatch, capsys, contents):
    profile = tmp_path / "invalid.toml"
    if contents is not None:
        profile.write_text(contents)
    previous = tmp_path / "missing-feed.json"
    monkeypatch.setattr(sys, "argv", [
        "pipeline", "--profile", str(profile), "--previous", str(previous),
    ])

    with pytest.raises(SystemExit) as error:
        refresh.main()

    assert error.value.code == 2
    message = capsys.readouterr().err
    assert "invalid --profile" in message
    assert str(profile) in message
