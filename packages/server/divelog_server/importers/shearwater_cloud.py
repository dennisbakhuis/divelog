"""Read the dive logs out of a Shearwater Cloud export.

The mobile app's Export (*.db) button on the Profile tab writes the Cloud SQLite database; the
desktop app keeps the same database as ``dive_data.db``, and an account ZIP holds it too. All
are accepted. The database is opened in memory, only read, and each ``sw-pnf`` blob in it is
parsed with ``shearwater_pnf``. Logs the computer split at a surface break (same serial and
dive number) are merged into one dive. Each log's ``DiveId`` becomes one of the dive's
``source_ids``.

The bounds keep a crafted database within a small host's memory and time and lie far above real
exports. A parsed sample takes some 190 bytes, so the import keeps no samples of the dives it
lists and reads a dive's again when it writes it. One dive is bounded at 500,000 samples (eleven
days at a two-second interval) and one export at 20 million (over 5,000 hour-long dives at two
seconds, or 27,000 at ten).
"""

import io
import re
import sqlite3
import zipfile
import zlib
from collections.abc import Iterator
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import IO

from divelog_server.importers.shearwater import SERIAL_TEXT, ShearwaterDive
from divelog_server.importers.shearwater_pnf import (
    merge_parts,
    parse_pnf,
    surface_breaks_of,
    unwrap,
)

ZIP_MAGIC = b"PK\x03\x04"
SQLITE_MAGIC = b"SQLite format 3\x00"
MAX_MEMBERS = 20
MAX_MEMBER_BYTES = 100 * 1024 * 1024
CHUNK_BYTES = 1024 * 1024
MAX_VALUE_BYTES = 8 * 1024 * 1024
MAX_LOGS = 20_000
MAX_TOTAL_BLOB_BYTES = 64 * 1024 * 1024
MAX_TOTAL_SAMPLES = 20_000_000
MAX_DIVE_SAMPLES = 500_000
TABLES = ("log_data", "dive_details")
PNF_FORMAT = "sw-pnf"
LOGS_QUERY = "SELECT log_id, file_name, data_bytes_1 FROM log_data WHERE format = ?"
DETAILS_QUERY = "SELECT DiveId, SerialNumber, DiveDate FROM dive_details"
FILE_NAME = re.compile(r"^(?P<model>[^\[]*)\[(?P<serial>[0-9A-Fa-f]+)\]#(?P<number>\d+)")


@dataclass
class CloudLog:
    """One ``log_data`` row with the ``dive_details`` it joins; ``log_id`` is its ``DiveId``."""

    log_id: str
    file_name: str
    blob: bytes | None
    serial: str
    logged_at: datetime | None


@dataclass
class CloudDive:
    """One dive in the export: the parsed dive, or why its log could not be read.

    ``file_names``, ``blobs`` and ``source_ids`` (the ``DiveId`` of each) hold every log of the
    dive in start order; more than one when the computer split it. ``logged_at`` is the start
    Shearwater Cloud recorded, for a dive whose log could not be parsed.
    """

    serial: str
    computer_no: int
    file_names: list[str]
    blobs: list[bytes]
    dive: ShearwaterDive | None
    error: str | None = None
    model: str | None = None
    logged_at: datetime | None = None
    source_ids: list[str] = field(default_factory=list)
    logs: list[CloudLog] = field(default_factory=list)
    breaks: list[tuple[int, int]] | None = None

    def surface_breaks(self) -> list[tuple[int, int]]:
        """``surface_breaks_of`` the dive, also when its samples were not kept."""
        if self.breaks is not None or self.dive is None:
            return self.breaks or []
        return surface_breaks_of(self.dive)

    def full(self) -> ShearwaterDive:
        """The dive with its samples, read from its logs again when they were not kept.

        Raises
        ------
        ValueError
            The dive has no readable log.
        """
        if self.dive is not None and self.dive.t_s:
            return self.dive
        parsed = [dive for log in self.logs if (dive := _parse(log)[0]) is not None]
        merged = merge_parts(parsed)
        if self.dive is None:
            return merged
        return replace(
            merged,
            start=self.dive.start,
            end=self.dive.end,
            clock_offset_min=self.dive.clock_offset_min,
        )


def without_samples(dive: ShearwaterDive) -> ShearwaterDive:
    """The dive with its figures and gas switches, without the sample columns."""
    return replace(dive, t_s=[], depth_m=[], temp_c=[], ndl_min=[], tts_min=[], stop_depth_m=[])


@dataclass
class _Group:
    """The logs that share a serial and dive number, while they are collected."""

    file_names: list[str] = field(default_factory=list)
    blobs: list[bytes] = field(default_factory=list)
    log_ids: list[str] = field(default_factory=list)
    dives: list[ShearwaterDive] = field(default_factory=list)
    logs: list[CloudLog] = field(default_factory=list)
    breaks: list[tuple[int, int]] | None = None
    size: int = 0
    errors: list[str] = field(default_factory=list)
    model: str | None = None
    logged_at: datetime | None = None


class CloudExport:
    """The dive logs of one Shearwater Cloud database.

    Parameters
    ----------
    logs : list of CloudLog
        The ``sw-pnf`` rows of the database, read by ``open_export``.
    """

    def __init__(self, logs: list[CloudLog]) -> None:
        self.logs = logs

    def dives(self, *, samples: bool = True) -> Iterator[CloudDive]:
        """Every dive, with the logs of a split dive merged.

        Parameters
        ----------
        samples : bool
            Keep each dive's sample columns. Without them ``CloudDive.full`` reads them again.

        Yields
        ------
        CloudDive
            One per (serial, computer dive number), in the order the database lists them. A log
            that cannot be parsed makes its dive an error entry instead of failing the export.
        """
        groups: dict[tuple[str, int | str], _Group] = {}
        total = 0
        for index, log in enumerate(self.logs):
            dive, error = _parse(log)
            size = len(dive.t_s) if dive else 0
            total += size
            if total > MAX_TOTAL_SAMPLES:
                raise ValueError("too many samples in the export; export fewer dives at a time")
            named = FILE_NAME.match(log.file_name)
            if dive is not None:
                key: tuple[str, int | str] = (dive.serial, dive.number)
                model = dive.model_name
            elif named is not None:
                key = (log.serial or named["serial"].upper(), int(named["number"]))
                model = named["model"].strip() or None
            else:
                key, model = (log.serial, f"log-{index}"), None
            group = groups.setdefault(key, _Group())
            group.file_names.append(log.file_name)
            group.blobs.append(log.blob or b"")
            group.log_ids.append(log.log_id)
            group.model = group.model or model
            group.logged_at = group.logged_at or log.logged_at
            group.logs.append(log)
            group.size += size
            if group.size > MAX_DIVE_SAMPLES:
                raise ValueError(f"too many samples in one dive: {log.file_name or 'log'}")
            if dive is not None:
                if not samples:
                    group.breaks = surface_breaks_of(dive)
                    dive = without_samples(dive)
                group.dives.append(dive)
            if error is not None:
                group.errors.append(f"{log.file_name or 'log'}: {error}")
        for (serial, number), group in groups.items():
            computer_no = number if isinstance(number, int) else 0
            if group.errors:
                yield CloudDive(
                    serial=serial,
                    computer_no=computer_no,
                    file_names=group.file_names,
                    blobs=group.blobs,
                    dive=None,
                    error="; ".join(group.errors),
                    model=group.model,
                    logged_at=group.logged_at,
                    source_ids=[i for i in group.log_ids if i],
                    logs=group.logs,
                )
                continue
            order = sorted(range(len(group.dives)), key=lambda k: group.dives[k].start)
            breaks = group.breaks
            if not samples and len(group.logs) > 1:
                merged = merge_parts(
                    [part for log in group.logs if (part := _parse(log)[0]) is not None]
                )
                breaks = surface_breaks_of(merged)
                summary = without_samples(merged)
            else:
                summary = merge_parts(group.dives)
            yield CloudDive(
                serial=serial,
                computer_no=computer_no,
                file_names=[group.file_names[k] for k in order],
                blobs=[group.blobs[k] for k in order],
                dive=summary,
                logs=[group.logs[k] for k in order],
                breaks=breaks,
                model=group.model,
                logged_at=group.logged_at,
                source_ids=[group.log_ids[k] for k in order if group.log_ids[k]],
            )


def _parse(log: CloudLog) -> tuple[ShearwaterDive | None, str | None]:
    """The dive in one log, or why it could not be read."""
    if not log.blob:
        return None, "the log has no dive data"
    try:
        dive = parse_pnf(unwrap(log.blob), serial=log.serial or None)
    except ValueError as exc:
        return None, str(exc)
    dive.source_ids = [log.log_id] if log.log_id else []
    return dive, None


def open_export(data: bytes) -> CloudExport:
    """Open a Shearwater Cloud export: a ZIP holding the database, or the bare database.

    Parameters
    ----------
    data : bytes
        The uploaded file.

    Returns
    -------
    CloudExport
        The export's ``sw-pnf`` dive logs, read into memory.

    Raises
    ------
    ValueError
        With a readable reason when the file is neither, the ZIP is corrupt, holds no database
        with ``log_data`` and ``dive_details`` or a member over ``MAX_MEMBER_BYTES``, or the
        database cannot be read.
    """
    if data.startswith(SQLITE_MAGIC):
        logs = _read_logs(data)
        if logs is None:
            raise ValueError("the database has no log_data and dive_details tables")
        return CloudExport(logs)
    if data.startswith(ZIP_MAGIC):
        return CloudExport(_logs_from_zip(data))
    raise ValueError("not a ZIP or SQLite file")


def _logs_from_zip(data: bytes) -> list[CloudLog]:
    """The logs of the first SQLite member with the Cloud tables; nested archives are ignored."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            for info in archive.infolist()[:MAX_MEMBERS]:
                if info.is_dir():
                    continue
                with archive.open(info) as member:
                    head = member.read(len(SQLITE_MAGIC))
                    if head != SQLITE_MAGIC:
                        continue
                    if info.file_size > MAX_MEMBER_BYTES:
                        raise ValueError(_too_large(info.file_size))
                    body = _read_bounded(member, head)
                logs = _read_logs(body)
                if logs is not None:
                    return logs
    except (zipfile.BadZipFile, zlib.error, EOFError, RuntimeError, NotImplementedError) as exc:
        raise ValueError(f"corrupt ZIP: {exc}") from exc
    raise ValueError("the ZIP holds no Shearwater Cloud database")


def _read_bounded(member: IO[bytes], head: bytes) -> bytes:
    """The rest of a ZIP member after ``head``, refusing to inflate past the size limit."""
    buffer = bytearray(head)
    while chunk := member.read(CHUNK_BYTES):
        buffer += chunk
        if len(buffer) > MAX_MEMBER_BYTES:
            raise ValueError(_too_large(len(buffer)))
    return bytes(buffer)


def _too_large(size: int) -> str:
    """The reason for refusing a member of ``size`` bytes."""
    return (
        f"a database of {size / 1_048_576:.0f} MB is over the "
        f"{MAX_MEMBER_BYTES / 1_048_576:.0f} MB limit"
    )


def _read_logs(data: bytes) -> list[CloudLog] | None:
    """The ``sw-pnf`` logs of a database image, or None when it lacks the Cloud tables.

    Rows are read one at a time and counted, and each log gets the first ``dive_details`` row
    with its id, so a repeated id never repeats a log.
    """
    connection = sqlite3.connect(":memory:")
    try:
        connection.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, MAX_VALUE_BYTES)
        connection.deserialize(data)
        connection.execute("PRAGMA trusted_schema=OFF")
        connection.execute("PRAGMA query_only=ON")
        tables = {
            row[0]
            for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        }
        if not set(TABLES) <= tables:
            return None
        rows: list[tuple[str, str, bytes | None]] = []
        total = 0
        for log_id, file_name, blob in connection.execute(LOGS_QUERY, (PNF_FORMAT,)):
            body = bytes(blob) if isinstance(blob, bytes) else None
            total += len(body or b"")
            if len(rows) >= MAX_LOGS or total > MAX_TOTAL_BLOB_BYTES:
                raise ValueError("too many dive logs in the database")
            rows.append((str(log_id or "").strip(), str(file_name or "")[:255], body))
        wanted = {log_id for log_id, _, _ in rows}
        details: dict[str, tuple[str, datetime | None]] = {}
        for dive_id, serial, logged_at in connection.execute(DETAILS_QUERY):
            key = str(dive_id or "").strip()
            if key in wanted and key not in details:
                details[key] = (_serial(serial), _logged_at(logged_at))
    except sqlite3.Error as exc:
        raise ValueError(f"unreadable database: {exc}") from exc
    finally:
        connection.close()
    return [
        CloudLog(log_id, file_name, blob, *details.get(log_id, ("", None)))
        for log_id, file_name, blob in sorted(rows, key=lambda row: row[0])
    ]


def _serial(value: object) -> str:
    """``dive_details.SerialNumber`` upper-cased; empty unless it is letters and digits only."""
    serial = str(value or "").strip().upper()
    return serial if SERIAL_TEXT.fullmatch(serial) else ""


def _logged_at(value: object) -> datetime | None:
    """``dive_details.DiveDate`` as a naive datetime, when it reads as one."""
    try:
        return datetime.fromisoformat(str(value)).replace(tzinfo=None) if value else None
    except ValueError:
        return None
