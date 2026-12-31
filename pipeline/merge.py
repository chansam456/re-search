from itertools import zip_longest
import re
import unicodedata


def normalize(value):
    return "".join(c for c in unicodedata.normalize("NFKC", value).casefold() if c.isalnum())


def external_keys(ids):
    return [value if provider == "arxiv" else f"{provider}:{value}"
            for provider, value in ids.items() if value]


def merge_candidates(records, identities):
    """Persist external aliases and conservative title/author matches across editions."""
    aliases = identities.setdefault("aliases", {})
    titles = identities.setdefault("titles", {})
    known = identities.setdefault("ids", {})
    merged = {}
    for paper in records:
        ids = dict(paper.get("externalIds", {}))
        if "doi" in ids:
            ids["doi"] = re.sub(r"^(https?://(dx\.)?doi.org/|doi:)", "", ids["doi"].strip().lower())
        if "arxiv" in ids:
            ids["arxiv"] = re.sub(r"v\d+$", "", ids["arxiv"])
        keys = external_keys(ids) or [paper["id"]]
        if paper["authors"]:
            signature = normalize(paper["title"]) + "|" + normalize(paper["authors"][0])
        else:
            signature = ""
        matches = {aliases[key] for key in keys if key in aliases}
        if len(matches) > 1:
            continue
        canonical = next(iter(matches), None)
        if not canonical and signature and titles.get(signature):
            candidate = titles[signature]
            if all(known[candidate].get(k, v) == v for k, v in ids.items()):
                canonical = candidate
        if not canonical:
            ordered = {key: ids[key] for key in ("arxiv", "doi", "s2", "openreview") if key in ids}
            canonical = (external_keys(ordered) or keys)[0]
        current = known.setdefault(canonical, {})
        if any(current.get(k, v) != v for k, v in ids.items()):
            continue
        current.update(ids)
        for key in [*keys, paper["id"]]:
            aliases[key] = canonical
        if signature:
            if signature in titles and titles[signature] != canonical:
                titles[signature] = None
            else:
                titles[signature] = canonical
        if canonical not in merged:
            merged[canonical] = {**paper, "id": canonical, "externalIds": current,
                                 "evidence": [], "venues": []}
        item = merged[canonical]
        for field in ("evidence", "venues"):
            for entry in paper.get(field, []):
                if entry not in item[field]:
                    item[field].append(entry)
        for field in ("fusion", "links"):
            if field in paper:
                item[field] = paper[field]
        for field in ("summary", "pdfUrl", "publishedAt", "categories"):
            if not item.get(field) and paper.get(field):
                item[field] = paper[field]
        if item["authors"] == paper["authors"] and paper.get("authorAffiliations"):
            item["authorAffiliations"] = [
                existing or incoming or []
                for existing, incoming in zip_longest(item.get("authorAffiliations", []), paper["authorAffiliations"])
            ]
    return merged
