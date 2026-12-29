"""Parse a Subsurface XML export into draft dives.

Subsurface is the interchange format most dive computers and log apps can
export to, and it carries everything the log needs: numbering, timing, depths,
temperatures, the site with GPS, buddies, tags, notes and the sample profile.
"""

import re
from dataclasses import dataclass, field
from datetime import date, datetime, time

from lxml import etree

from divelog_server.importers.shearwater import (
    MAX_DEPTH_M,
    MAX_NUMBER,
    MAX_SECONDS,
    MAX_TEMP_C,
    MIN_DEPTH_M,
    MIN_TEMP_C,
    bounded,
)
from divelog_server.importers.xml_stream import read_records

_NUMBER_RE = re.compile(r"-?\d+(?:\.\d+)?")
MAX_DIVES = 20_000
MAX_SITES = 20_000
MAX_KEPT_SAMPLES = 1_000_000
MAX_WORDS = 50


@dataclass
class DraftSite:
    uuid: str
    name: str
    lat: float | None = None
    lon: float | None = None
    description: str = ""


@dataclass
class DraftDive:
    number: int | None
    date: date
    time_in: time | None
    duration_min: int
    max_depth_m: float
    avg_depth_m: float | None
    water_temp_c: float | None
    air_temp_c: float | None
    site_uuid: str | None
    buddies: list[str] = field(default_factory=list)
    tags: list[str] = field(default_factory=list)
    notes: str = ""
    rating: int | None = None
    o2_pct: int | None = None
    he_pct: int | None = None
    suit: str | None = None
    weights_kg: float | None = None
    points: list[tuple[int, float, float | None]] = field(default_factory=list)
    computer: str = ""

    @property
    def samples(self) -> list[dict[str, float | int]]:
        """The kept points as the rows a profile file stores; tuples take far less memory."""
        return [
            {"t": t, "d": d} if temp is None else {"t": t, "d": d, "temp": temp}
            for t, d, temp in self.points
        ]

    @property
    def starts_at(self) -> datetime:
        return datetime.combine(self.date, self.time_in or time(0, 0))


@dataclass
class SubsurfaceLog:
    sites: dict[str, DraftSite]
    dives: list[DraftDive]


def _num(raw: str | None, low: float, high: float) -> float | None:
    if not raw:
        return None
    match = _NUMBER_RE.search(raw)
    return bounded(match.group(), low, high) if match else None


def _bounded_time(value: float, high: int) -> int:
    if not 0 <= value <= high:
        raise ValueError("unreadable time")
    return int(value)


def _minutes(raw: str | None) -> int:
    """'52:30 min' → 53; '45 min' → 45."""
    if not raw:
        return 0
    head = raw.split()[0]
    if ":" in head:
        mins, secs = head.split(":", 1)
        total = int(mins) + (1 if int(secs or 0) >= 30 else 0)
        return _bounded_time(total, MAX_SECONDS // 60)
    return _bounded_time(float(head), MAX_SECONDS // 60)


def _seconds(raw: str | None) -> int:
    if not raw:
        return 0
    head = raw.split()[0]
    if ":" in head:
        mins, secs = head.split(":", 1)
        return _bounded_time(int(mins) * 60 + int(secs or 0), MAX_SECONDS)
    return _bounded_time(float(head) * 60, MAX_SECONDS)


def _text(el: etree._Element | None) -> str:
    return (el.text or "").strip() if el is not None else ""


def parse_subsurface(data: bytes) -> SubsurfaceLog:
    """Parse an export; raises ValueError or an XML error for one that cannot be read."""
    sites: dict[str, DraftSite] = {}
    dives: list[DraftDive] = []
    kept = 0

    def take(element: etree._Element) -> None:
        nonlocal kept
        if element.tag == "site":
            if len(sites) >= MAX_SITES:
                raise ValueError("too many dive sites in export")
            site = _site(element)
            sites[site.uuid] = site
            return
        dive = _dive(element)
        if dive is None:
            return
        kept += len(dive.points)
        if len(dives) >= MAX_DIVES or kept > MAX_KEPT_SAMPLES:
            raise ValueError("too many dives in export; export fewer at a time")
        dives.append(dive)

    read_records(data, {"site", "dive"}, take)
    return SubsurfaceLog(sites=sites, dives=dives)


def _site(site: etree._Element) -> DraftSite:
    """One ``<site>``; coordinates off the globe are left out."""
    lat = lon = None
    gps = site.get("gps")
    if gps:
        parts = gps.split()
        if len(parts) == 2:
            lat, lon = bounded(parts[0], -90, 90), bounded(parts[1], -180, 180)
            if lat is None or lon is None:
                lat = lon = None
    return DraftSite(
        uuid=site.get("uuid") or "",
        name=site.get("name") or "Unnamed site",
        lat=lat,
        lon=lon,
        description=_text(site.find("notes")),
    )


def _dive(dive: etree._Element) -> DraftDive | None:
    """One ``<dive>``, or None without a date."""
    raw_date = dive.get("date")
    if not raw_date:
        return None
    raw_time = dive.get("time")

    depth = dive.find("depth")
    if depth is None:
        depth = dive.find("divecomputer/depth")
    temp = dive.find("divecomputer/temperature")
    if temp is None:
        temp = dive.find("temperature")
    cylinder = dive.find("cylinder")
    computer = dive.find("divecomputer")
    weights = dive.find("weightsystem")

    points: list[tuple[int, float, float | None]] = []
    if computer is not None:
        for s in computer.iter("sample"):
            d = _num(s.get("depth"), MIN_DEPTH_M, MAX_DEPTH_M)
            if d is None:
                continue
            warmth = _num(s.get("temp"), MIN_TEMP_C, MAX_TEMP_C)
            points.append((_seconds(s.get("time")), d, warmth))

    tags = [t.strip() for t in (dive.get("tags") or "").split(",") if t.strip()]
    rating = bounded(dive.get("rating") or None, 1, 5)
    o2 = _num(cylinder.get("o2"), 0, 100) if cylinder is not None else None
    he = _num(cylinder.get("he"), 0, 100) if cylinder is not None else None
    number = bounded(dive.get("number") or None, 1, MAX_NUMBER)

    def measured(el: etree._Element | None, name: str, low: float, high: float) -> float | None:
        return _num(el.get(name), low, high) if el is not None else None

    return DraftDive(
        number=int(number) if number is not None else None,
        date=date.fromisoformat(raw_date),
        time_in=time.fromisoformat(raw_time) if raw_time else None,
        duration_min=_minutes(dive.get("duration")),
        max_depth_m=measured(depth, "max", 0, MAX_DEPTH_M) or 0.0,
        avg_depth_m=measured(depth, "mean", 0, MAX_DEPTH_M),
        water_temp_c=measured(temp, "water", MIN_TEMP_C, MAX_TEMP_C),
        air_temp_c=measured(temp, "air", MIN_TEMP_C, MAX_TEMP_C),
        site_uuid=dive.get("divesiteid"),
        buddies=[b for b in re.split(r",\s*", _text(dive.find("buddy"))) if b][:MAX_WORDS],
        tags=tags[:MAX_WORDS],
        notes=_text(dive.find("notes")),
        rating=int(rating) if rating is not None else None,
        o2_pct=round(o2) if o2 is not None else None,
        he_pct=round(he) if he is not None else None,
        suit=_text(dive.find("suit")) or None,
        weights_kg=measured(weights, "weight", 0, 500),
        points=downsample(points),
        computer=computer.get("model", "") if computer is not None else "",
    )


def downsample[Sample](samples: list[Sample], max_points: int = 240) -> list[Sample]:
    """Keep at most `max_points` evenly spaced samples; the chart needs no more."""
    if len(samples) <= max_points:
        return samples
    step = len(samples) / max_points
    picked = [samples[int(i * step)] for i in range(max_points)]
    if picked[-1] is not samples[-1]:
        picked.append(samples[-1])
    return picked


def gas_for(o2: int | None, he: int | None) -> str:
    if he:
        return "trimix"
    if o2 and o2 > 22:
        return "nitrox"
    return "air"
