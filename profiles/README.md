# Set up a research profile

A profile sets which arXiv categories ReSearch fetches, which keywords it uses to tag papers, and which seed papers guide Semantic Scholar recommendations. Topic matches influence shortlisting and ranking. Conference sources stay fixed across profiles.

## Choose a profile

[`default.toml`](default.toml) starts with Computer Vision topics and the `cs.CV` and `cs.GR` arXiv categories. Edit it to configure local and GitHub Actions refreshes. To preview a different profile, pass `--profile` to the pipeline. You can start with [robotics](robotics.toml), [computer vision](computer-vision.toml), [NLP](nlp.toml), or [astrophysics](astrophysics.toml).

## Create or edit a profile

Use `arxiv_categories` for category IDs and `[topics]` for the labels and phrases you want to match. For Semantic Scholar recommendations, add seed tables as shown in the [seed paper setup guide](../pipeline/seeds/README.md).

Keep `seed_papers = []` to disable seed-based discovery. To add seeds, replace the empty list with `[[seed_papers]]` tables. If you omit the field entirely, ReSearch reads the legacy seed file.

```toml
arxiv_categories = ["cs.RO", "cs.CV"]
seed_papers = []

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

Put the settings you want to publish in `profiles/default.toml` and commit the file. The refresh workflow uses it for the first feed, normal refreshes, and the fixed-seed comparison.
