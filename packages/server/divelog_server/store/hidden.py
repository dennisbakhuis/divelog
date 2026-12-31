"""Find the exact position of a site that hides it in what is about to be shared.

A ``region_only`` site goes to the commons with a rounded position, but a text can still name the
exact one: a map link among the sources, coordinates in a caption.
"""

import re
from collections.abc import Iterator
from typing import Any
from urllib.parse import unquote_plus

from divelog_server.store.models import SiteRecord

TOLERANCE = 0.001 + 1e-9
"""Degrees: a position cut off or rounded at three decimals still counts as the exact one."""

_DECIMAL = re.compile(r"(?<![\d.])(\d{1,3})([.,])(\d{3,})")
_DEGREES = re.compile(
    r"(?<![\d.,])(?=(\d{1,3})\s*(?:°|º|degrees|deg|d|:|-|\s)\s*(\d{1,2}(?:[.,]\d+)?)"
    r"(?:\s*(?:['′’:-]|min|m|\s)\s*(\d{1,2}(?:[.,]\d+)?))?)",
    re.IGNORECASE,
)


def exact_values(record: SiteRecord) -> list[float]:
    """The coordinates of a site and its access point that say more than two decimals."""
    points = [record.lat, record.lon]
    if record.access is not None:
        points += [record.access.lat, record.access.lon]
    return [abs(v) for v in points if v is not None and abs(v - round(v, 2)) > 1e-9]


def _near(value: float, exact: list[float]) -> set[float]:
    return {v for v in exact if abs(v - value) <= TOLERANCE}


def shows_position(text: str, exact: list[float]) -> bool:
    """Whether ``text`` has one of the coordinates ``exact``.

    Decimal degrees count from three decimals on, degrees and minutes when the minutes have
    decimals or seconds follow. ``1,720`` can also be a thousand, so three decimals after a comma
    count only when two coordinates are there.
    """
    unsure: set[float] = set()
    for variant in {text, unquote_plus(text)}:
        for whole, mark, decimals in _DECIMAL.findall(variant):
            found = _near(float(f"{whole}.{decimals}"), exact)
            if found and (mark == "." or len(decimals) > 3):
                return True
            unsure |= found
        for degrees, minutes, seconds in _DEGREES.findall(variant):
            if not seconds and not re.search(r"[.,]", minutes):
                continue
            parts = [float(p.replace(",", ".")) for p in (degrees, minutes, seconds or "0")]
            if _near(parts[0] + parts[1] / 60 + parts[2] / 3600, exact):
                return True
    return len(unsure) > 1


def fields_with_position(value: Any, exact: list[float], where: str) -> Iterator[str]:
    """The names of the fields in ``value`` that hold a text with one of ``exact``."""
    if isinstance(value, dict):
        for key, item in value.items():
            dot = "." if where and not where.endswith(" ") else ""
            yield from fields_with_position(item, exact, f"{where}{dot}{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from fields_with_position(item, exact, f"{where}[{index}]")
    elif isinstance(value, str) and shows_position(value, exact):
        yield where


def position_message(site_id: str, fields: list[str]) -> str:
    """What to tell the owner when a hidden position is still in a text."""
    return (
        f"{site_id} hides its position, but {', '.join(fields)} "
        f"{'show' if len(fields) > 1 else 'shows'} it; take it out and try again"
    )
