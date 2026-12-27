from dataclasses import dataclass, field
from typing import TypedDict, NotRequired


class Evidence(TypedDict):
    source: str
    method: str
    url: str
    firstSeen: str
    seedIds: NotRequired[list[str]]
    rank: NotRequired[int]


class Paper(TypedDict):
    id: str
    title: str
    authors: list[str]
    url: str
    summary: str
    externalIds: dict[str, str]
    evidence: list[Evidence]
    venues: NotRequired[list[dict]]
    publishedAt: NotRequired[str]


@dataclass
class Result:
    papers: list[Paper] = field(default_factory=list)
    checkpoint: dict = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)

    @property
    def status(self):
        if not self.errors:
            return "ok" if self.papers else "failed"
        return "partial" if self.papers else "failed"
