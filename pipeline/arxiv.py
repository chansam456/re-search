"""Compatibility entry point for existing refresh jobs."""
from pipeline.sources.arxiv import fetch_arxiv, parse_arxiv, parse_author_affiliations


def main():
    from pipeline.__main__ import main as refresh
    refresh()


if __name__ == "__main__":
    main()
