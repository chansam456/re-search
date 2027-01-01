from collections import Counter
from contextlib import contextmanager
import logging


logger = logging.getLogger("re_search.enrichment")
ENRICHMENT_STAGES = {
    "conferenceAbstracts": "Conference abstracts",
    "conferenceArxiv": "Conference arXiv matching",
    "arxivMetadata": "arXiv metadata",
    "embeddings": "Embeddings",
    "affiliations": "Author affiliations",
    "citations": "Citations",
}


def enrichment_warning(stage, message):
    logger.warning("%s: %s", ENRICHMENT_STAGES[stage], message, extra={"enrichment_stage": stage})


@contextmanager
def count_enrichment_warnings():
    counts = Counter()

    class WarningCounter(logging.Handler):
        def emit(self, record):
            counts[record.enrichment_stage] += 1

    handler = WarningCounter(logging.WARNING)
    # Keep the warning details in the refresh log as well as counting them.
    console = logging.StreamHandler()
    console.setLevel(logging.WARNING)
    logger.addHandler(handler)
    logger.addHandler(console)
    try:
        yield counts
    finally:
        logger.removeHandler(handler)
        logger.removeHandler(console)
