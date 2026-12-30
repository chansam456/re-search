#!/usr/bin/env bash
set -euo pipefail

allow_partial=false
if [[ "${1:-}" == "--allow-partial" ]]; then
    allow_partial=true
    shift
fi
if (( $# > 0 )); then
    echo "Usage: $0 [--allow-partial]" >&2
    exit 2
fi

cd "$(dirname "${BASH_SOURCE[0]}")"

data_dir=web/public/data
python=.venv/bin/python
mkdir -p .local "$data_dir"
stage=$(mktemp -d .local/live-edition-XXXXXX)
trap 'rm -rf -- "$stage"' EXIT

if [[ -f "$data_dir/feed.json" ]]; then
    echo "Refreshing using the existing local edition as history"
    history=(--previous "$data_dir/feed.json")
else
    echo "Bootstrapping the first local edition"
    history=(--bootstrap)
fi

"$python" -u -m pipeline "${history[@]}" --out "$stage/feed.json"

echo "Checking the generated edition before updating the local preview"
"$python" - "$stage" "$data_dir" "$allow_partial" <<'PY'
from collections import Counter
import json
from pathlib import Path
import sys

stage, destination = map(Path, sys.argv[1:3])
allow_partial = sys.argv[3] == "true"
feed_path = stage / "feed.json"
feed = json.loads(feed_path.read_text())
items = feed["items"]
counts = Counter(paper["bucket"] for paper in items)
sources = {"arxiv": 10, "scholar": 10, "conference": 10}
if feed["sourceStatus"]["scholar"] == "disabled":
    sources["scholar"] = 0
print("Selected:", ", ".join(f"{source} {counts[source]}" for source in sources))
if (not items or len({paper["id"] for paper in items}) != len(items)
        or any(source not in sources or count > sources[source] for source, count in counts.items())):
    sys.exit("Invalid edition allocation. The local preview was not updated.")
if any(counts[source] != expected for source, expected in sources.items()) and not allow_partial:
    sys.exit(f"Expected {sources}. The local preview was not updated.")

required = [feed["candidateUrl"], "state.json", *feed["archives"].values()]
missing = [name for name in required if not (stage / name).is_file()]
if missing:
    sys.exit(f"Missing edition files: {', '.join(missing)}")

for name in required:
    (stage / name).replace(destination / name)
feed_path.replace(destination / feed_path.name)
print("Local edition ready at http://localhost:5173/re-search/")
PY
