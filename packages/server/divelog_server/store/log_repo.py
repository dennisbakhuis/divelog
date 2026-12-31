"""The personal collections of the log repository: dives, people, trips, gear, imports, profiles.

Everything here belongs to one diver and never comes from a shared source. :class:`Store`
builds on this class and adds the site view merged from the log and the commons.
"""

import asyncio
import os
from collections.abc import AsyncIterator, Callable, Iterable, Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from divelog_server.store.files import (
    read_json,
    read_text,
    remove,
    replace_key,
    write_json,
    write_markdown,
    write_text,
)
from divelog_server.store.git import GitRepo
from divelog_server.store.loader import Loader, Source
from divelog_server.store.manifest import MANIFEST_FILE, Manifest, read_manifest
from divelog_server.store.models import (
    DiveRecord,
    GearItemRecord,
    GearSetupRecord,
    ImportRecord,
    PersonRecord,
    ReferenceMap,
    TripRecord,
)
from divelog_server.store.state import DiveMark

MAX_PROFILE_POINTS = 240
SPARK_POINTS = 24


class ConflictError(ValueError):
    """A write that does not fit what the log holds by now; the API answers 409."""


class FileTakenError(ConflictError):
    """A record that would be written over a file that is not its own, such as a broken one."""

    def __init__(self, relative: str) -> None:
        super().__init__(
            f"{relative} exists already but is not in use, for example because it could not "
            "be read; repair or remove that file first"
        )


class ChangedError(ConflictError):
    """The record under a number or id is no longer the one the request was about."""

    def __init__(self) -> None:
        super().__init__("This changed elsewhere in the meantime; look again and repeat it")


class BehindError(ConflictError):
    """The files changed and could not be read, so nothing can be written over them."""

    def __init__(self) -> None:
        super().__init__("The log could not be read after new commits came in; nothing was saved")


@dataclass(frozen=True)
class Seen[T]:
    """A record as a request found it, and how often records had moved by then.

    With -1 for ``moves`` the record is compared in any case.
    """

    record: T | None
    moves: int


@dataclass
class Gear:
    """Both gear files: items and setups by id."""

    items: dict[str, GearItemRecord]
    setups: dict[str, GearSetupRecord]


class LogRepo:
    """Personal records of the log repository at ``root``, with their writers.

    Every writer takes the lock, rewrites one file, refreshes the indexes through
    :meth:`_index` and commits. The lock is the git repository's, so a background rebase waits
    for a write and its commit, and a write waits for the rebase.

    A write goes to the record's own file only: one that holds something else, such as a file
    that could not be read, is refused with :class:`FileTakenError`. When commits came in while
    a write waited, it has to find the same record, else it ends in :class:`ChangedError`.
    """

    def __init__(self, root: Path, git: GitRepo | None = None) -> None:
        self.root = root
        self.git = git or GitRepo(root, author_name="", author_email="", enabled=False)
        self.errors: list[str] = []
        self.dives: dict[int, DiveRecord] = {}
        self.people: dict[str, PersonRecord] = {}
        self.trips: dict[str, TripRecord] = {}
        self.gear_items: dict[str, GearItemRecord] = {}
        self.gear_setups: dict[str, GearSetupRecord] = {}
        self.reference_maps: list[ReferenceMap] = []
        self.imports: dict[str, ImportRecord] = {}
        self.manifest: Manifest | None = None
        self._sparks: dict[tuple[str, int], list[int] | None] = {}
        self._sources: dict[str, Source] = {}
        self._gear_errors: list[str] = []
        self._left_out: dict[int, DiveRecord] = {}
        self.behind = False
        self.moves = 0

    @property
    def lock(self) -> asyncio.Lock:
        """The write lock: the git repository's lock around file writes and commits."""
        return self.git.lock

    @asynccontextmanager
    async def writing(self) -> AsyncIterator[None]:
        """Hold the lock for a write, on records that are not behind the files."""
        async with self.lock:
            if self.behind:
                await self._catch_up()
            yield

    async def _catch_up(self) -> None:
        """Read the files again after a load that failed; :class:`Store` fills this in."""

    def _dive(self, number: int) -> DiveRecord | None:
        """The dive, also when it is out of sight while the files are read again."""
        return self.dives.get(number) or self._left_out.get(number)

    def seen[T](self, record: T | None) -> Seen[T]:
        """What a request found; give it to a write that comes after an await."""
        return Seen(record, self.moves)

    def _still[T: BaseModel](
        self, seen: Seen[T], current: T | None, key: object, *, whole: bool = False
    ) -> T:
        """``current`` when it is the record that was seen.

        Nothing is compared while no records moved. After that a dive has to have the same
        start, a person or site the same name, and with ``whole`` everything has to be equal.

        Raises
        ------
        KeyError
            The record was gone already, or is gone now.
        ChangedError
            Another record has its place.
        """
        if seen.record is None or current is None:
            raise KeyError(key)
        if seen.moves != self.moves and current is not seen.record:
            same = current == seen.record if whole else _alike(seen.record, current)
            if not same:
                raise ChangedError
        return current

    def _own_file(
        self, record: BaseModel | None, path: Path, sources: Mapping[str, Source] | None = None
    ) -> Path | None:
        """The file ``record`` is in, for a write to ``path``; None for a new record.

        Raises
        ------
        FileTakenError
            ``path`` holds something else.
        """
        own = None
        if record is not None:
            files = self._sources if sources is None else sources
            own = next((self.root / f for f, s in files.items() if s.record is record), path)
        if own != path and os.path.lexists(path):
            raise FileTakenError(path.relative_to(self.root).as_posix())
        return own

    # ── paths ──────────────────────────────────────────────────────────────

    def dive_path(self, number: int) -> Path:
        """``dives/<number>.md``, zero-padded to five digits."""
        return self.root / "dives" / f"{number:05d}.md"

    def person_path(self, person_id: str) -> Path:
        """``people/<id>.md``."""
        return self.root / "people" / f"{person_id}.md"

    def trip_path(self, slug: str) -> Path:
        """``trips/<slug>.md``."""
        return self.root / "trips" / f"{slug}.md"

    def import_path(self, import_id: str) -> Path:
        """``imports/<id>.json``."""
        return self.root / "imports" / f"{import_id}.json"

    def reference_file(self, relative: str) -> Path | None:
        """A file under ``maps/reference``; the caller is responsible for owner gating."""
        if ".." in relative or relative.startswith("/"):
            return None
        path = self.root / "maps" / "reference" / relative
        return path if path.is_file() else None

    # ── loading ────────────────────────────────────────────────────────────

    def load_personal(self, loader: Loader) -> None:
        """Read the personal collections; problems go to ``loader.errors``.

        The records of files that did not change are kept as they are, as far as ``loader``
        knows them; the few small files are always read.
        """
        self.dives = loader.markdown(
            "dives",
            DiveRecord,
            key="number",
            kept=loader.unchanged("dives", "number", self.dives),
        )
        self.people = loader.markdown(
            "people", PersonRecord, key="id", kept=loader.unchanged("people", "id", self.people)
        )
        self.trips = loader.markdown(
            "trips", TripRecord, key="slug", kept=loader.unchanged("trips", "slug", self.trips)
        )
        self.gear_items = {r.id: r for r in loader.json_list("gear/items.json", GearItemRecord)}
        self.gear_setups = {r.id: r for r in loader.json_list("gear/setups.json", GearSetupRecord)}
        self._gear_errors = [e for e in loader.errors if e.startswith("gear/")]
        self.reference_maps = self._load_reference_maps(loader)
        self.imports = loader.json_dir(
            "imports",
            ImportRecord,
            key="id",
            kept=loader.unchanged("imports", "id", self.imports),
        )
        self._sources = loader.sources
        self.manifest = self._load_manifest(loader)

    def _load_manifest(self, loader: Loader) -> Manifest | None:
        try:
            return read_manifest(self.root)
        except Exception as exc:
            loader.errors.append(f"{MANIFEST_FILE}: {exc}")
            return None

    def _load_reference_maps(self, loader: Loader) -> list[ReferenceMap]:
        path = self.root / "maps" / "reference" / "index.json"
        if not path.exists():
            return []
        entries: list[ReferenceMap] = []
        try:
            payload = read_json(path)
        except (OSError, ValueError) as exc:
            loader.error(path, str(exc))
            return []
        for item in payload.get("maps", []) if isinstance(payload, dict) else []:
            record = loader.validate(path, ReferenceMap, item)
            if record is None:
                continue
            if record.public:
                loader.errors.append(f"maps/reference: {record.file} marked public; forced private")
                record.public = False
            entries.append(record)
        return entries

    def _index(self) -> None:
        """Rebuild the derived indexes; :class:`Store` fills this in."""

    # ── people ─────────────────────────────────────────────────────────────

    def person_slug_clashes(self) -> dict[str, list[str]]:
        """Slugs used by more than one person, with the ids that share them."""
        by_slug: dict[str, list[str]] = {}
        for person in self.people.values():
            by_slug.setdefault(person.slug, []).append(person.id)
        return {slug: ids for slug, ids in by_slug.items() if len(ids) > 1}

    def person_by_name(self, name: str) -> PersonRecord | None:
        """Resolve a written name (any known spelling) to a person."""
        wanted = name.strip().lower()
        if not wanted:
            return None
        for person in self.people.values():
            if wanted in person.match_names:
                return person
        return None

    # ── profiles ───────────────────────────────────────────────────────────

    def profile(self, dive: DiveRecord) -> dict[str, Any] | None:
        """The first profile file of a dive as raw JSON, or None."""
        for relative in dive.profiles:
            path = self.root / relative
            if path.is_file():
                payload = read_json(path)
                return payload if isinstance(payload, dict) else None
        return None

    def profile_samples(self, dive: DiveRecord) -> list[dict[str, float | int]] | None:
        """Downsampled ``{t, d, temp, ndl, stop, tts}`` rows from either stored profile shape."""
        payload = self.profile(dive)
        if payload is None:
            return None
        rows: list[dict[str, float | int]] = []
        if "t_s" in payload:
            temps = payload.get("temp_c") or []
            ndls = payload.get("ndl_min") or []
            stops = payload.get("stop_depth_m") or []
            ttss = payload.get("tts_min") or []
            for i, (t, d) in enumerate(zip(payload["t_s"], payload["depth_m"], strict=False)):
                row: dict[str, float | int] = {"t": int(t), "d": float(d)}
                if i < len(temps) and temps[i] is not None:
                    row["temp"] = temps[i]
                if i < len(ndls) and ndls[i] is not None:
                    row["ndl"] = ndls[i]
                if i < len(stops) and stops[i]:
                    row["stop"] = stops[i]
                if i < len(ttss) and ttss[i] is not None:
                    row["tts"] = ttss[i]
                rows.append(row)
        else:
            rows = [dict(s) for s in payload.get("samples", [])]
        return downsample(rows)

    def sparkline(self, dive: DiveRecord) -> list[int] | None:
        """The profile squeezed to a few depths in decimetres for the list row, or None.

        Cached per file and modification time, since the index asks for every dive at once.
        """
        for relative in dive.profiles:
            path = self.root / relative
            if not path.is_file():
                continue
            key = (relative, path.stat().st_mtime_ns)
            if key not in self._sparks:
                payload = read_json(path)
                self._sparks[key] = (
                    spark_depths(profile_depths(payload)) if isinstance(payload, dict) else None
                )
            return self._sparks[key]
        return None

    def save_profile(self, name: str, payload: dict[str, Any]) -> str:
        """Write a profile file and return the repository-relative path.

        Raises
        ------
        ValueError
            ``name`` is not a plain file name.
        """
        if Path(name).name != name:
            raise ValueError(f"not a profile file name: {name!r}")
        relative = f"profiles/{name}"
        write_json(self.root / relative, payload)
        return relative

    # ── writers ────────────────────────────────────────────────────────────

    def number_taken(self, number: int) -> bool:
        """Whether a dive has ``number``, or a file that could not be read may have it."""
        return number in self.dives or os.path.lexists(self.dive_path(number))

    async def save_dive(
        self, record: DiveRecord, message: str, *, previous_number: int | None = None
    ) -> None:
        """Write a dive, removing the old file when its number changed."""
        async with self.writing():
            await self._write_dive(record, message, previous_number)

    async def add_dive(
        self, build: Callable[[], DiveRecord], message: Callable[[DiveRecord], str]
    ) -> DiveRecord:
        """Write the new dive ``build`` returns, which is called under the lock.

        ``build`` chooses or checks the number there, so two requests never write one number.

        Raises
        ------
        KeyError
            The number is taken.
        """
        async with self.writing():
            record = build()
            if record.number in self.dives:
                raise KeyError(record.number)
            await self._write_dive(record, message(record), None)
            return record

    async def update_dive(
        self,
        number: int,
        change: Callable[[DiveRecord], DiveRecord],
        message: str,
        *,
        seen: Seen[DiveRecord] | None = None,
    ) -> DiveRecord:
        """Apply ``change`` to the dive as stored now and write the result, all under the lock.

        ``change`` gets a deep copy of the current record and returns the record to write (a
        new number moves the file); whatever it raises leaves the dive as it was. Use this for
        every read-modify-write of a dive, so concurrent requests never write over each other.
        ``seen`` is the dive the caller means, when it awaited something since it looked.

        Raises
        ------
        KeyError
            There is no dive ``number`` (any more).
        ChangedError
            Another dive has the number by now.
        """
        seen = seen or self.seen(self._dive(number))
        async with self.writing():
            current = self._still(seen, self.dives.get(number), number)
            record = change(current.model_copy(deep=True))
            await self._write_dive(record, message, number)
            return record

    async def _write_dive(
        self, record: DiveRecord, message: str, previous_number: int | None
    ) -> None:
        number = record.number if previous_number is None else previous_number
        path = self.dive_path(record.number)
        own = self._own_file(self.dives.get(number), self.dive_path(number))
        if number != record.number:
            self._own_file(None, path)
        self._write_record(path, frontmatter(record), record.body_md, own)
        if number != record.number:
            self.dives.pop(number, None)
            self.moves += 1
        self.dives[record.number] = record
        self._index()
        await self.git.commit(message)

    async def update_overlay(
        self,
        number: int,
        change: Callable[[DiveRecord], dict[str, Any] | None],
        message: str,
    ) -> DiveRecord:
        """:meth:`update_dive` for the ``map_annotation`` of a dive alone.

        ``change`` returns the new one. Everything else of the file stays as it is, byte for
        byte; nothing is written when the overlay is the same.
        """
        seen = self.seen(self._dive(number))
        async with self.writing():
            current = self._still(seen, self.dives.get(number), number)
            overlay = change(current.model_copy(deep=True))
            if overlay == current.map_annotation:
                return current
            record = current.model_copy(update={"map_annotation": overlay})
            path = self.dive_path(number)
            text = None
            if self._own_file(current, path) == path:
                fields = list(DiveRecord.model_fields)
                later = fields[fields.index("map_annotation") + 1 :]
                value = frontmatter(record).get("map_annotation")
                text = replace_key(read_text(path), "map_annotation", value, later)
            if text is None:
                await self._write_dive(record, message, None)
                return record
            write_text(path, text)
            self.dives[number] = record
            self._index()
            await self.git.commit(message)
            return record

    async def update_dives(
        self,
        numbers: Iterable[int],
        change: Callable[[DiveRecord], DiveRecord | None],
        message: Callable[[list[DiveRecord]], str],
    ) -> list[DiveRecord]:
        """Apply ``change`` to each dive as stored now and write the results in one commit.

        A dive that is gone or became another one, or for which ``change`` returns None, is
        left out. ``change`` may not give a dive another number. Returns the dives that were
        written.
        """
        seen = {number: self.seen(self._dive(number)) for number in numbers}
        async with self.writing():
            records: list[DiveRecord] = []
            for number, before in seen.items():
                try:
                    dive = self._still(before, self.dives.get(number), number)
                except (KeyError, ChangedError):
                    continue
                record = change(dive.model_copy(deep=True))
                if record is not None:
                    records.append(record)
            if not records:
                return []
            files = [
                (path, self._own_file(self.dives[record.number], path))
                for record in records
                for path in [self.dive_path(record.number)]
            ]
            for record, (path, own) in zip(records, files, strict=True):
                self._write_record(path, frontmatter(record), record.body_md, own)
                self.dives[record.number] = record
            self._index()
            await self.git.commit(message(records))
            return records

    async def delete_dive(self, number: int, message: str) -> DiveRecord:
        """Remove a dive file and return its record; raises as :meth:`update_dive`."""
        seen = self.seen(self._dive(number))
        async with self.writing():
            dive = self._still(seen, self.dives.get(number), number, whole=True)
            self._remove(dive, self.dive_path(number))
            del self.dives[number]
            self.moves += 1
            self._index()
            await self.git.commit(message)
            return dive

    def _write_record(self, path: Path, meta: dict[str, Any], body: str, own: Path | None) -> None:
        """Write a Markdown record, then remove the file ``own`` it was in when that is another."""
        write_markdown(path, meta, body)
        if own is not None and own != path:
            remove(own)

    def _remove(
        self, record: BaseModel, path: Path, sources: Mapping[str, Source] | None = None
    ) -> None:
        """Remove the file of ``record``, which is ``path`` unless it was read from another."""
        remove(self._own_file(record, path, sources) or path)

    async def save_person(self, record: PersonRecord, message: str) -> None:
        """Write a person file."""
        async with self.writing():
            await self._write_person(record, message)

    async def add_person(self, build: Callable[[], PersonRecord], message: str) -> PersonRecord:
        """Write the new person ``build`` returns, which is called under the lock.

        Raises
        ------
        KeyError
            The id is taken.
        """
        async with self.writing():
            record = build()
            if record.id in self.people:
                raise KeyError(record.id)
            await self._write_person(record, message)
            return record

    async def update_person(
        self,
        person_id: str,
        change: Callable[[PersonRecord], PersonRecord],
        message: str,
        *,
        seen: Seen[PersonRecord] | None = None,
    ) -> PersonRecord:
        """:meth:`update_dive` for a person: ``change`` gets a copy of the current record."""
        seen = seen or self.seen(self.people.get(person_id))
        async with self.writing():
            current = self._still(seen, self.people.get(person_id), person_id)
            record = change(current.model_copy(deep=True))
            await self._write_person(record, message)
            return record

    async def _write_person(self, record: PersonRecord, message: str) -> None:
        path = self.person_path(record.id)
        own = self._own_file(self.people.get(record.id), path)
        self._write_record(path, frontmatter(record), record.body_md, own)
        self.people[record.id] = record
        self._index()
        await self.git.commit(message)

    async def delete_person(
        self, person_id: str, message: str, check: Callable[[], None] | None = None
    ) -> PersonRecord:
        """Remove a person file and return the record; raises as :meth:`update_dive`.

        ``check`` is called under the lock and may refuse by raising.
        """
        seen = self.seen(self.people.get(person_id))
        async with self.writing():
            person = self._still(seen, self.people.get(person_id), person_id, whole=True)
            if check is not None:
                check()
            self._remove(person, self.person_path(person_id))
            del self.people[person_id]
            self.moves += 1
            self._index()
            await self.git.commit(message)
            return person

    async def save_trip(self, record: TripRecord, message: str) -> None:
        """Write a trip override."""
        async with self.writing():
            await self._write_trip(record, message)

    async def add_trip(self, record: TripRecord, message: str) -> None:
        """Write a new trip override; raises KeyError when the slug is taken."""
        async with self.writing():
            if record.slug in self.trips:
                raise KeyError(record.slug)
            await self._write_trip(record, message)

    async def update_trip(
        self, slug: str, change: Callable[[TripRecord], TripRecord], message: str
    ) -> TripRecord:
        """:meth:`update_dive` for a trip override; raises KeyError when there is none."""
        async with self.writing():
            record = change(self.trips[slug].model_copy(deep=True))
            await self._write_trip(record, message)
            return record

    async def _write_trip(self, record: TripRecord, message: str) -> None:
        path = self.trip_path(record.slug)
        own = self._own_file(self.trips.get(record.slug), path)
        self._write_record(path, frontmatter(record), record.body_md, own)
        self.trips[record.slug] = record
        self._index()
        await self.git.commit(message)

    async def delete_trip(self, slug: str, message: str) -> None:
        """Remove a trip override; raises as :meth:`update_dive`."""
        seen = self.seen(self.trips.get(slug))
        async with self.writing():
            trip = self._still(seen, self.trips.get(slug), slug, whole=True)
            self._remove(trip, self.trip_path(slug))
            del self.trips[slug]
            self._index()
            await self.git.commit(message)

    async def update_gear[T](self, change: Callable[[Gear], T], message: str) -> T:
        """Apply ``change`` to a copy of the current gear and write both files, under the lock.

        Returns what ``change`` returns; whatever it raises leaves the gear as it was.

        Raises
        ------
        ConflictError
            Part of the gear could not be read and would be lost.
        """
        async with self.writing():
            if self._gear_errors:
                raise ConflictError(f"{self._gear_errors[0]}; repair that file first")
            gear = Gear(
                {key: item.model_copy(deep=True) for key, item in self.gear_items.items()},
                {key: setup.model_copy(deep=True) for key, setup in self.gear_setups.items()},
            )
            result = change(gear)
            items = sorted(gear.items.values(), key=lambda i: (i.sort, i.name))
            setups = sorted(gear.setups.values(), key=lambda s: (s.sort, s.name))
            write_json(self.root / "gear" / "items.json", [frontmatter(i) for i in items])
            write_json(self.root / "gear" / "setups.json", [frontmatter(s) for s in setups])
            self.gear_items, self.gear_setups = gear.items, gear.setups
            self._index()
            await self.git.commit(message)
            return result

    async def save_import(self, record: ImportRecord, message: str) -> None:
        """Write an import record."""
        async with self.writing():
            write_json(self.import_path(record.id), record.model_dump(mode="json"))
            self.imports[record.id] = record
            await self.git.commit(message)


def _alike(before: BaseModel, now: BaseModel) -> bool:
    """Whether two records under one number or id are the same dive, person or site."""
    if isinstance(before, DiveRecord) and isinstance(now, DiveRecord):
        return DiveMark.of(before).fits(now)
    names = ("name", "first_name", "last_name")
    return all(getattr(before, n, None) == getattr(now, n, None) for n in names)


def frontmatter(record: BaseModel) -> dict[str, Any]:
    """Frontmatter for a record: JSON-compatible, without nulls and empty top-level values.

    Keys a record lists in ``KEEP_NULL`` are written even when null, where a missing key would
    read back as the field's default.
    """
    payload = record.model_dump(mode="json", exclude_none=True, by_alias=True)
    nulls = {k for k in getattr(record, "KEEP_NULL", ()) if getattr(record, k, None) is None}
    if nulls:
        order = record.model_dump(mode="json", by_alias=True)
        payload = {k: payload.get(k) for k in order if k in payload or k in nulls}
    return {k: v for k, v in payload.items() if k in nulls or v not in (None, [], "", {})}


def profile_depths(payload: dict[str, Any]) -> list[float]:
    """The depth series of a profile file in metres, from the columnar or the row format."""
    if "depth_m" in payload:
        return [float(d) for d in payload["depth_m"] if d is not None]
    return [float(s["d"]) for s in payload.get("samples", []) if s.get("d") is not None]


def spark_depths(depths: list[float], points: int = SPARK_POINTS) -> list[int] | None:
    """At most ``points`` depths in decimetres, the deepest of each even slice of the series.

    Taking the slice maximum rather than a point sample keeps the deepest moment visible.
    """
    if not depths:
        return None
    if len(depths) <= points:
        return [round(d * 10) for d in depths]
    step = len(depths) / points
    return [
        round(max(depths[int(i * step) : max(int((i + 1) * step), int(i * step) + 1)]) * 10)
        for i in range(points)
    ]


def downsample(
    samples: list[dict[str, float | int]], max_points: int = MAX_PROFILE_POINTS
) -> list[dict[str, float | int]]:
    """Keep at most ``max_points`` evenly spaced samples; the chart needs no more."""
    if len(samples) <= max_points:
        return samples
    step = len(samples) / max_points
    picked = [samples[int(i * step)] for i in range(max_points)]
    if picked[-1] is not samples[-1]:
        picked.append(samples[-1])
    return picked
