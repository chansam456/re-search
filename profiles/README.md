# Set up a research profile

A profile sets which arXiv categories ReSearch fetches and which keywords it uses to tag papers. Topic matches influence shortlisting and ranking. Conference sources stay fixed across profiles, and Semantic Scholar recommendations use the [seed paper list](../pipeline/seeds/README.md).

## Choose a profile

The pipeline loads [`default.toml`](default.toml) unless you pass `--profile`. You can also start with [robotics](robotics.toml), [computer vision](computer-vision.toml), [NLP](nlp.toml), or [astrophysics](astrophysics.toml).

## Create or edit a profile

Copy the closest profile to a new `.toml` file under `profiles/`, such as `profiles/my-profile.toml`. Use `arxiv_categories` for category IDs and `[topics]` for the labels and phrases you want to match.

```toml
arxiv_categories = ["cs.RO", "cs.CV"]

[topics]
"Robot Manipulation" = ["robot manipulation", "dexterous grasping"]
"Imitation Learning" = ["imitation learning", "behavior cloning"]
```

- Put `arxiv_categories` above `[topics]`. If you omit it, ReSearch uses the categories in [`pipeline/config.py`](../pipeline/config.py). An explicit list must contain at least one category.
- Include at least one topic, with a nonblank label and at least one nonblank keyword or phrase. Quote labels that contain spaces.
- Add variants you want to match, such as `"language model"` and `"language models"`. The matcher looks for phrases in titles and abstracts, ignores case, and counts each topic once per paper.

## Preview the profile

Use the [pipeline setup instructions](../pipeline/README.md#preview-an-edition-locally) to install dependencies. From the repository root, run the pipeline with your profile and a separate preview directory.

```sh
python -m pipeline --bootstrap \
  --profile profiles/my-profile.toml \
  --out .local/profile-preview/feed.json \
  --cache .local/profile-preview/retrieval
```

The pipeline validates the profile before fetching papers. Open `.local/profile-preview/feed.json` and inspect `counts.arxiv`, `sourceStatus.arxiv`, and the selected papers' `tags`.

## Use the profile in GitHub Actions

Commit the profile and add `--profile profiles/my-profile.toml` to each `python -m pipeline` command in the [refresh workflow](../.github/workflows/refresh.yml). Use the same profile for the first feed, normal refreshes, and the fixed-seed comparison. To change the default profile instead, edit `profiles/default.toml` and keep the workflow commands as they are.
