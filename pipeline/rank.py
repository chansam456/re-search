import re


def match_topics(paper: dict, topics: dict[str, list[str]]) -> list[str]:
    """Return each configured topic matched by the title or abstract once."""
    text = " ".join(f"{paper['title']} {paper['summary']}".split()).lower()
    matches = []
    for topic, keywords in topics.items():
        for keyword in keywords:
            if re.search(rf"\b{re.escape(keyword.lower())}\b", text):
                matches.append(topic)
                break
    return matches
