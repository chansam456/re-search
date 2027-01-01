from datetime import date, datetime, timedelta, timezone

from pipeline.config import SCHEDULE


def edition_time(now, override=None):
    day = date.fromisoformat(override) if override else now.date()
    scheduled = datetime(day.year, day.month, day.day, 14, 17, tzinfo=timezone.utc)
    if not override:
        while scheduled > now or scheduled.weekday() not in SCHEDULE:
            scheduled -= timedelta(days=1)
    return scheduled
