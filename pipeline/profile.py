from dataclasses import dataclass
from pathlib import Path
import re
import tomllib
from typing import TypedDict

from pipeline.config import CATEGORIES


DEFAULT_PROFILE = Path(__file__).resolve().parents[1] / "profiles" / "default.toml"


class SeedPaper(TypedDict):
    id: str
    title: str


@dataclass
class ResearchProfile:
    topics: dict[str, list[str]]
    arxiv_categories: list[str]
    seed_papers: list[SeedPaper] | None


def load_topics(path: Path) -> dict[str, list[str]]:
    return load_profile(path).topics


def load_profile(path: Path) -> ResearchProfile:
    with path.open("rb") as file:
        profile = tomllib.load(file)

    topics = profile.get("topics")
    if not isinstance(topics, dict) or not topics:
        raise ValueError("expected a non-empty [topics] table")
    if profile.keys() - {"topics", "arxiv_categories", "seed_papers"}:
        raise ValueError("supported top-level keys are 'topics', 'arxiv_categories', and 'seed_papers'")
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
    seeds = None
    if "seed_papers" in profile:
        seeds = parse_seed_papers(profile["seed_papers"])
    return ResearchProfile(topics, list(dict.fromkeys(categories)), seeds)


def parse_seed_papers(value: object) -> list[SeedPaper]:
    if not isinstance(value, list):
        raise ValueError("'seed_papers' must be an array of tables")
    seeds = []
    ids = set()
    for entry in value:
        if not isinstance(entry, dict):
            raise ValueError("each seed paper must be a table with an 'id' and a 'title'")
        identifier = entry.get("id")
        title = entry.get("title")
        if not isinstance(identifier, str) or not re.fullmatch(r"(?:\d{4}\.\d{4,5}|[a-z.-]+/\d{7})", identifier, re.I):
            raise ValueError("each seed paper must use a bare arXiv ID without a version")
        if not isinstance(title, str) or not title.strip():
            raise ValueError(f"seed paper {identifier!r} requires a non-blank title")
        if identifier.casefold() in ids:
            raise ValueError(f"duplicate seed paper {identifier!r}")
        ids.add(identifier.casefold())
        seeds.append(SeedPaper(id=identifier, title=title.strip()))
    return seeds
