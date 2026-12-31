"""Which logged dive a dive of a Subsurface file is.

A file numbers its dives by itself, so an equal number alone says little: the dive is only the
logged one when the number and the moment agree. When just one of the two does, the owner
decides.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from divelog_server.importers.subsurface import DraftDive
from divelog_server.store.models import DiveRecord

CLOCK_MARGIN = timedelta(minutes=10)
MAX_ZONE_SHIFT = timedelta(hours=14)
DEPTH_MARGIN_M = 1.0
DURATION_MARGIN_MIN = 5

Agrees = Literal["both", "number", "start"]
Choice = Literal["new", "attach", "skip"]
CHOICES: tuple[Choice, ...] = ("new", "attach", "skip")


@dataclass(frozen=True)
class DiveMatch:
    """A logged dive that may be the one in the file, and what agrees."""

    dive: DiveRecord
    agrees: Agrees


def logged_start(dive: DiveRecord) -> datetime | None:
    """The moment a logged dive began; None when the log has no time."""
    if not dive.time_in:
        return None
    return datetime.combine(dive.date, datetime.strptime(dive.time_in, "%H:%M").time())


def _same_shape(draft: DraftDive, dive: DiveRecord) -> bool:
    return (
        dive.max_depth_m is not None
        and dive.duration_min is not None
        and abs(draft.max_depth_m - dive.max_depth_m) <= DEPTH_MARGIN_M
        and abs(draft.duration_min - dive.duration_min) <= DURATION_MARGIN_MIN
    )


def same_moment(draft: DraftDive, dive: DiveRecord) -> bool:
    """Whether the dive in the file began when the logged one did.

    The clocks may differ by ten minutes. A computer left on another time zone is off by whole
    hours, up to fourteen; that counts only when depth and duration agree too, because the next
    dive of the day is also a few hours away. Without a time on either side the date decides.
    """
    start = logged_start(dive)
    if start is None or draft.time_in is None:
        return draft.date == dive.date
    apart = abs(draft.starts_at - start)
    if apart <= CLOCK_MARGIN:
        return True
    if apart > MAX_ZONE_SHIFT + CLOCK_MARGIN:
        return False
    hours = timedelta(hours=round(apart / timedelta(hours=1)))
    return abs(apart - hours) <= CLOCK_MARGIN and _same_shape(draft, dive)


def match_dive(
    draft: DraftDive, by_number: Mapping[int, DiveRecord], logged: Iterable[DiveRecord]
) -> DiveMatch | None:
    """The logged dive a dive in the file is, or may be.

    Parameters
    ----------
    draft
        The dive in the file.
    by_number
        The logged dives by number.
    logged
        The logged dives with a time.

    Returns
    -------
    DiveMatch or None
        ``both`` when number and moment agree. Else the dive that began within the clock margin
        (``start``), else the one with the same number (``number``).
    """
    numbered = by_number.get(draft.number) if draft.number is not None else None
    if numbered is not None and same_moment(draft, numbered):
        return DiveMatch(numbered, "both")
    if draft.time_in is not None:
        near = [
            (abs(draft.starts_at - start), dive.number, dive)
            for dive in logged
            if (start := logged_start(dive)) and abs(draft.starts_at - start) <= CLOCK_MARGIN
        ]
        if near:
            return DiveMatch(min(near, key=lambda item: item[:2])[2], "start")
    else:
        alike = [
            dive
            for dive in by_number.values()
            if dive.date == draft.date and _same_shape(draft, dive)
        ]
        if len(alike) == 1:
            return DiveMatch(alike[0], "start")
    return DiveMatch(numbered, "number") if numbered is not None else None


def parse_choices(raw: str) -> dict[int, Choice]:
    """``{index in the file: choice}`` of ``0:new,4:attach``.

    Raises
    ------
    ValueError
        When an entry is not an index and a known choice.
    """
    choices: dict[int, Choice] = {}
    for entry in filter(None, raw.split(",")):
        index, _, name = entry.partition(":")
        choice = next((known for known in CHOICES if known == name), None)
        if choice is None or not index.isdigit():
            raise ValueError(f"not a choice: {entry}")
        choices[int(index)] = choice
    return choices
