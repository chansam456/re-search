from pathlib import Path
import re
import tomllib

from pipeline.config import CATEGORIES


DEFAULT_PROFILE = Path(__file__).resolve().parents[1] / "profiles" / "default.toml"


def load_topics(path: Path) -> dict[str, list[str]]:
    topics, _ = load_profile(path)
    return topics


def load_profile(path: Path) -> tuple[dict[str, list[str]], list[str]]:
    with path.open("rb") as file:
        profile = tomllib.load(file)

    topics = profile.get("topics")
    if not isinstance(topics, dict) or not topics:
        raise ValueError("expected a non-empty [topics] table")
    if profile.keys() - {"topics", "arxiv_categories"}:
        raise ValueError("supported top-level keys are 'topics' and 'arxiv_categories'")
    for name, keywords in topics.items():
        if not name.strip():
            raise ValueError("topic names must not be blank")
        if not isinstance(keywords, list) or not keywords or any(
            not isinstance(keyword, str) or not keyword.strip() for keyword in keywords
        ):
            raise ValueError(f"topic {name!r} must list one or more non-blank strings")
    categories = profile.get("arxiv_categories", CATEGORIES)
    if not isinstance(categories, list) or not categories or any(
        not isinstance(category, str) or not re.fullmatch(r"[a-z][a-z0-9-]*(?:\.[A-Za-z0-9-]+)?", category)
        for category in categories
    ):
        raise ValueError("'arxiv_categories' must list one or more arXiv category IDs")
    return topics, list(dict.fromkeys(categories))
