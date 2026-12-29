"""Parse a Shearwater Perdix XML export (one dive per file) into a columnar profile.

Shearwater Cloud writes UTF-16 XML with a ``diveLog`` header and one ``diveLogRecord`` per sample.
The result is the same shape as the profiles in the data repository, so a dive imported today
looks exactly like the 2020 backfill.
"""

import re
import statistics
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from lxml import etree

from divelog_server.importers.xml_stream import read_records

DECO_MODELS = {"0": "ZHL-16C GF", "1": "VPM-B", "2": "VPM-B/GFS", "3": "DCIEM"}
DATE_FORMATS = (
    "%m/%d/%Y %I:%M:%S %p",
    "%d/%m/%Y %H:%M:%S",
    "%Y-%m-%dT%H:%M:%S",
    "%Y-%m-%d %H:%M:%S",
)
SERIAL_TEXT = re.compile(r"[0-9A-Za-z]{1,16}")
MAX_SAMPLES = 100_000
MAX_NUMBER = 1_000_000
MAX_SECONDS = 7 * 24 * 3600
MAX_DEPTH_M = 400.0
MIN_DEPTH_M = -10.0
MIN_TEMP_C, MAX_TEMP_C = -50.0, 80.0


@dataclass
class ShearwaterDive:
    """One dive from a Shearwater computer, with its samples as columns.

    ``start`` and ``end`` are local wall-clock times, already shifted by ``clock_offset_min``
    when the computer's clock was corrected. ``computer_records`` lists the computer dive
    numbers merged into this dive, and ``surface_breaks`` the ``[from, to]`` seconds between
    them; both stay empty for a single log. ``source_ids`` are the Shearwater Cloud ``DiveId``
    of each log the dive came from, empty for other imports.
    """

    number: int
    start: datetime
    end: datetime | None
    max_depth_m: float
    duration_min: float
    gf: str | None
    deco_model: str | None
    surface_pressure_mbar: int | None
    serial: str
    t_s: list[int] = field(default_factory=list)
    depth_m: list[float] = field(default_factory=list)
    temp_c: list[float | None] = field(default_factory=list)
    ndl_min: list[int] = field(default_factory=list)
    tts_min: list[int] = field(default_factory=list)
    stop_depth_m: list[float] = field(default_factory=list)
    gas_switches: list[list[Any]] = field(default_factory=list)
    model_name: str | None = None
    log_version: int | None = None
    water_density: int | None = None
    clock_offset_min: int = 0
    gases: list[list[int]] = field(default_factory=list)
    computer_records: list[int] = field(default_factory=list)
    surface_breaks: list[list[int]] = field(default_factory=list)
    source_ids: list[str] = field(default_factory=list)

    @property
    def time_in(self) -> str:
        return self.start.strftime("%H:%M")

    @property
    def time_out(self) -> str | None:
        return self.end.strftime("%H:%M") if self.end else None

    @property
    def avg_depth_m(self) -> float | None:
        below = [d for d in self.depth_m if d > 0.5]
        return round(sum(below) / len(below), 1) if below else None

    @property
    def min_temp_c(self) -> float | None:
        return min((t for t in self.temp_c if t is not None), default=None)

    @property
    def max_temp_c(self) -> float | None:
        return max((t for t in self.temp_c if t is not None), default=None)

    @property
    def sample_interval_s(self) -> float | None:
        gaps = [b - a for a, b in zip(self.t_s, self.t_s[1:], strict=False) if b > a]
        return round(statistics.median(gaps), 1) if gaps else None

    def profile(self) -> dict[str, Any]:
        """The columnar JSON document the data repository stores per dive.

        ``source_ids`` follows ``source`` only when the dive has any.
        """
        return {
            "computer_no": self.number,
            "computer_records": self.computer_records or [self.number],
            "log_dive_no": None,
            "date": self.start.date().isoformat(),
            "time_in": self.time_in,
            "time_out": self.time_out,
            "duration_min": self.duration_min,
            "max_depth_m": self.max_depth_m,
            "avg_depth_m": self.avg_depth_m,
            "temp_min_c": self.min_temp_c,
            "temp_max_c": self.max_temp_c,
            "deco": any(s > 0 for s in self.stop_depth_m),
            "gf": self.gf,
            "deco_model": self.deco_model,
            "sample_interval_s": self.sample_interval_s,
            "surface_breaks": self.surface_breaks,
            "gas_switches": self.gas_switches,
            "partial": None,
            "source": f"{self.model_name or 'Perdix'} {self.serial}",
            **({"source_ids": list(self.source_ids)} if self.source_ids else {}),
            "t_s": self.t_s,
            "depth_m": self.depth_m,
            "temp_c": self.temp_c,
            "ndl_min": self.ndl_min,
            "tts_min": self.tts_min,
            "stop_depth_m": self.stop_depth_m,
        }


def _text(parent: etree._Element, tag: str) -> str:
    node = parent.find(tag)
    return (node.text or "").strip() if node is not None else ""


def bounded(raw: str | float | None, low: float, high: float) -> float | None:
    """``raw`` as a number from ``low`` to ``high``; None for anything else, NaN and infinity."""
    if raw is None:
        return None
    try:
        value = float(raw)
    except ValueError:
        return None
    return value if low <= value <= high else None


def _number(parent: etree._Element, tag: str, low: float, high: float) -> float | None:
    return bounded(_text(parent, tag), low, high)


def _date(raw: str) -> datetime | None:
    for fmt in DATE_FORMATS:
        try:
            return datetime.strptime(raw, fmt)
        except ValueError:
            continue
    return None


def _gas_label(o2: float | None, he: float | None) -> str:
    o2_pct = round((o2 or 0.21) * 100)
    he_pct = round((he or 0) * 100)
    return f"{o2_pct}/{he_pct}" if he_pct else str(o2_pct)


def parse_shearwater(data: bytes) -> ShearwaterDive:
    """Parse one export; raises ValueError when it is not a Shearwater dive."""
    samples: list[tuple[int, float, float | None, int, int, float, str]] = []

    def take(record: etree._Element) -> None:
        t_ms = _number(record, "currentTime", 0, MAX_SECONDS * 1000)
        depth = _number(record, "currentDepth", MIN_DEPTH_M, MAX_DEPTH_M)
        if t_ms is None or depth is None:
            return
        if len(samples) >= MAX_SAMPLES:
            raise ValueError("too many samples in export")
        samples.append(
            (
                int(round(t_ms / 1000)),
                round(depth, 1),
                _number(record, "waterTemp", MIN_TEMP_C, MAX_TEMP_C),
                int(_number(record, "currentNdl", 0, MAX_SECONDS) or 0),
                int(_number(record, "ttsMins", 0, MAX_SECONDS) or 0),
                _number(record, "firstStopDepth", 0, MAX_DEPTH_M) or 0.0,
                _gas_label(
                    _number(record, "fractionO2", 0, 1), _number(record, "fractionHe", 0, 1)
                ),
            )
        )

    root = read_records(data, {"diveLogRecord"}, take, recover=True)
    log = root.find("diveLog") if root is not None and root.tag == "dive" else None
    if log is None:
        raise ValueError("not a Shearwater dive export")
    start = _date(_text(log, "startDate"))
    if start is None:
        raise ValueError("unreadable start date")
    serial = _text(log, "computerSerial")
    if serial and not SERIAL_TEXT.fullmatch(serial):
        raise ValueError("unreadable computer serial")
    if not samples:
        raise ValueError("no samples in export")
    gf_min, gf_max = _text(log, "gfMin"), _text(log, "gfMax")
    dive = ShearwaterDive(
        number=int(_number(log, "number", 0, MAX_NUMBER) or 0),
        start=start,
        end=_date(_text(log, "endDate")),
        max_depth_m=_number(log, "maxDepth", 0, MAX_DEPTH_M) or 0.0,
        duration_min=round((_number(log, "maxTime", 0, MAX_SECONDS) or 0) / 60, 1),
        gf=f"{gf_min}/{gf_max}" if gf_min and gf_max else None,
        deco_model=DECO_MODELS.get(_text(log, "decoModel")),
        surface_pressure_mbar=int(_number(log, "startSurfacePressure", 0, 2000) or 0) or None,
        serial=serial,
    )
    last_gas: str | None = None
    for t, depth, temp, ndl, tts, stop, gas in samples:
        dive.t_s.append(t)
        dive.depth_m.append(depth)
        dive.temp_c.append(temp)
        dive.ndl_min.append(ndl)
        dive.tts_min.append(tts)
        dive.stop_depth_m.append(stop)
        if gas != last_gas:
            dive.gas_switches.append([t, gas])
            last_gas = gas
    return dive


def gas_of(dive: ShearwaterDive) -> tuple[str, int | None, int | None]:
    """(gas, o2, he) of the first gas breathed."""
    if not dive.gas_switches:
        return "air", 21, 0
    label = str(dive.gas_switches[0][1])
    o2, _, he = label.partition("/")
    o2_pct, he_pct = int(o2), int(he or 0)
    if he_pct:
        return "trimix", o2_pct, he_pct
    return ("nitrox", o2_pct, 0) if o2_pct > 22 else ("air", o2_pct, 0)
