from pathlib import Path
import tomllib


DEFAULT_PROFILE = Path(__file__).resolve().parents[1] / "profiles" / "default.toml"


def load_topics(path: Path) -> dict[str, list[str]]:
    with path.open("rb") as file:
        profile = tomllib.load(file)

    topics = profile.get("topics")
    if not isinstance(topics, dict) or not topics:
        raise ValueError("expected a non-empty [topics] table")
    if profile.keys() != {"topics"}:
        raise ValueError("the only supported top-level key is 'topics'")
    for name, keywords in topics.items():
        if not name.strip():
            raise ValueError("topic names must not be blank")
        if not isinstance(keywords, list) or not keywords or any(
            not isinstance(keyword, str) or not keyword.strip() for keyword in keywords
        ):
            raise ValueError(f"topic {name!r} must list one or more non-blank strings")
    return topics
