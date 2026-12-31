"""The data repositories loaded into memory, with typed collections and derived indexes.

Files are the source of truth. The personal log (:class:`LogRepo` plus a
:class:`LogSiteSource`) and an optional read-only site commons (:class:`CommonsSource`) are read
by ``load()`` (a file that fails validation is reported and skipped, never fatal) and merged into
one view: every site id resolves to a personal ``log`` record, a ``fork`` that shadows a commons
record, or a ``commons`` record with the personal overlay applied. Writers rewrite one file of
the log, update the indexes and end in a git commit; the commons is never written.

Site records carry their own ``revision`` and ``changelog``. Overlays and forks are pinned to the
commons revision they were written against; :meth:`Store.site_pin_state` says when the commons
has moved on, and only :meth:`Store.pin_site` moves the pin.
"""

import asyncio
import copy
import logging
import os
import re
from collections import defaultdict
from collections.abc import Callable, Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from divelog_server.services.storage import REPO_PREFIX, media_keys
from divelog_server.store.files import read_json, remove, write_json
from divelog_server.store.git import GitRepo
from divelog_server.store.loader import Loader
from divelog_server.store.log_repo import (
    MAX_PROFILE_POINTS,
    SPARK_POINTS,
    BehindError,
    FileTakenError,
    LogRepo,
    Seen,
    downsample,
    frontmatter,
    profile_depths,
    spark_depths,
)
from divelog_server.store.manifest import MEDIA_MANIFEST, MediaManifest
from divelog_server.store.map_history import MapHistory, MapVersion
from divelog_server.store.models import (
    DiveRecord,
    MediaRef,
    PinState,
    RegionRecord,
    SiteMapRecord,
    SiteOverlayRecord,
    SiteRecord,
)
from divelog_server.store.overlay import (
    merge_site,
    objective_changes,
    overlay_for,
    overlay_frontmatter,
    overlay_is_empty,
    photo_clashes,
)
from divelog_server.store.site_search import SiteIndex
from divelog_server.store.sources import PUBLIC_REPO_DIRS, CommonsSource, LogSiteSource
from divelog_server.store.trips import DEFAULT_HOME_COUNTRIES, TripIndex, derive_trips

__all__ = [
    "MAX_PROFILE_POINTS",
    "PUBLIC_REPO_DIRS",
    "SPARK_POINTS",
    "CommonsEditError",
    "NothingToPinError",
    "SiteIdTakenError",
    "Store",
    "downsample",
    "frontmatter",
    "profile_depths",
    "spark_depths",
]

logger = logging.getLogger(__name__)

VISIBILITY = re.compile(r"""(?:^|[{,])\s*["']?visibility["']?\s*:\s*["']?(\w*)""", re.M)

SiteOrigin = Literal["log", "commons", "fork"]
MapOrigin = Literal["log", "commons"]

COMMONS_SITE = "commons site; fork to edit"
COMMONS_MAP = "commons map; copy it to a personal map to edit"
COMMONS_REGION = "commons region; it cannot be deleted here"


class CommonsEditError(ValueError):
    """A write that would change a record owned by the commons; the API answers 422."""


class NothingToPinError(LookupError):
    """A pin on a site that has no commons record, or no overlay or fork of one; 404."""


class MapInUseError(ValueError):
    """A drawn map that goes while dives have a route on it; ``dives`` are their numbers; 409."""

    def __init__(self, dives: list[int]) -> None:
        which = f"Dive {dives[0]}" if len(dives) == 1 else f"Dives {', '.join(map(str, dives))}"
        super().__init__(f"{which} still {'has' if len(dives) == 1 else 'have'} a route on the map")
        self.dives = dives


class SiteIdTakenError(ValueError):
    """A new site whose id an existing site has; ``origin`` says where that one lives; 409."""

    def __init__(self, site_id: str, origin: SiteOrigin) -> None:
        super().__init__(site_id)
        self.site_id = site_id
        self.origin = origin


class Store(LogRepo):
    """The merged, in-memory view of the log repository and the optional site commons.

    Parameters
    ----------
    root
        The log repository checkout.
    git
        The log repository's git wrapper; a disabled one when omitted.
    home_countries
        ISO-3 codes that do not count as abroad for derived trips.
    commons
        A read-only site commons, or None for a log-only instance.
    owner_name
        Author of the changelog entries written when a site moves to a new revision.
    public_commons
        List commons sites the owner never dived in public lists as well.
    public_commons_regions
        Region ids ``public_commons`` is limited to; empty means every region.
    """

    def __init__(
        self,
        root: Path,
        git: GitRepo | None = None,
        home_countries: frozenset[str] = DEFAULT_HOME_COUNTRIES,
        commons: CommonsSource | None = None,
        owner_name: str | None = None,
        public_commons: bool = False,
        public_commons_regions: frozenset[str] = frozenset(),
    ) -> None:
        super().__init__(root, git)
        self.home_countries = home_countries
        self.owner_name = owner_name
        self.public_commons = public_commons
        self.public_commons_regions = public_commons_regions
        self.log_sites = LogSiteSource(root)
        self.commons = commons
        self._load_errors: list[str] = []
        self._commons_errors: list[str] = []
        self.on_read: Callable[[dict[int, DiveRecord]], None] | None = None
        self.git.on_incoming = self._take_in
        self.sites: dict[str, SiteRecord] = {}
        self.regions: dict[str, RegionRecord] = {}
        self.maps: dict[str, SiteMapRecord] = {}
        self.seed_maps: set[str] = set()
        self.site_origin: dict[str, SiteOrigin] = {}
        self.map_origin: dict[str, MapOrigin] = {}
        self.dangling_sites: set[str] = set()
        self.status: list[str] = []
        self._commons_index: SiteIndex | None = None
        self._history = MapHistory(root)
        self._commons_history = MapHistory(commons.root) if commons else None
        self.overlays: dict[int, Any] = {}
        self._resolve()
        self._index()

    # ── paths ──────────────────────────────────────────────────────────────

    def site_path(self, site_id: str) -> Path:
        """The log file of a site: a full record or an overlay."""
        return self.log_sites.site_path(site_id)

    def region_path(self, region_id: str) -> Path:
        """The log file of a region."""
        return self.log_sites.region_path(region_id)

    def map_path(self, map_id: str) -> Path:
        """The log file of a drawn map."""
        return self.log_sites.map_path(map_id)

    def public_file(self, relative: str) -> Path | None:
        """A file under one of the publishable directories of the log repository, or None."""
        return self.log_sites.public_file(relative)

    def commons_file(self, relative: str) -> Path | None:
        """A file under one of the publishable directories of the commons, or None."""
        return self.commons.public_file(relative) if self.commons else None

    def commons_head(self) -> str | None:
        """The commons commit checked out at the last load, or None."""
        return self.commons.head() if self.commons else None

    # ── loading ────────────────────────────────────────────────────────────

    def load(self, changed: frozenset[str] | None = None, *, commons: bool = True) -> None:
        """Read both repositories from disk and rebuild every index.

        With ``changed`` only those files of the log are read and the other records are kept,
        unless files changed or share a number or id: then everything is read all the same.
        Without ``commons`` the commons is kept as well.
        """
        loader = Loader(self.root, earlier=self._sources, changed=changed)
        self.load_personal(loader)
        errors = loader.errors + self.log_sites.load(changed)
        if changed is not None and (loader.doubtful or self.log_sites.doubtful):
            return self.load(commons=commons)
        if self.commons is not None and commons:
            self._commons_errors = self.commons.load()
        errors += self._commons_errors
        for slug, ids in self.person_slug_clashes().items():
            errors.append(f"people: slug {slug!r} used by {', '.join(ids)}")
        self._load_errors = errors
        self._resolve()
        self._index()
        for message in self.errors:
            logger.warning("store: %s", message)
        for message in self.status:
            logger.info("store: %s", message)
        logger.info(
            "store loaded: %d dives, %d sites, %d people, %d maps",
            len(self.dives),
            len(self.sites),
            len(self.people),
            len(self.maps),
        )

    async def reload(self) -> None:
        """Re-read everything under the write lock."""
        async with self.lock:
            await self.read_again()

    async def read_again(
        self, changed: frozenset[str] | None = None, *, commons: bool = True
    ) -> None:
        """Load the files again while visitors keep getting answers; the caller holds the lock.

        A second view is filled in a thread and takes the place of this one in one step. It
        shares the records of unchanged files (see :meth:`load`), so only new ones take memory.
        A public dive whose file now says otherwise is out of sight from the start. When the
        load fails, or can read no dive at all where there were some, the present records stay
        and :attr:`behind` makes the next load a full one. :attr:`on_read` is called with the
        dives of before.
        """
        arrived = changed
        before = {**self._left_out, **self.dives}
        if self.behind:
            changed, commons = None, True
        had_dives = bool(self.dives)
        self.behind = True
        hidden = await asyncio.to_thread(self._no_longer_public, changed)
        self._leave_out(hidden)
        fresh = copy.copy(self)
        fresh.log_sites = copy.copy(self.log_sites)
        fresh.commons = copy.copy(self.commons)
        try:
            await asyncio.to_thread(fresh.load, changed, commons=commons)
        except Exception:
            outdated = self._dives_in(arrived)
            if outdated < self.dives.keys():
                self._leave_out(outdated)
            raise
        unread = any(e.startswith("dives/") for e in fresh.errors)
        if had_dives and not fresh.dives and (unread or not (self.root / "dives").is_dir()):
            self._load_errors = ["dives: none could be read; kept those of before"]
            self._load_errors += fresh._load_errors
            self._resolve()
            logger.error("store: no dive could be read; the ones in memory stay")
            return
        fresh.behind = False
        fresh.moves += 1
        fresh._left_out = {}
        self.__dict__.update(fresh.__dict__)
        if self.on_read is not None:
            self.on_read(before)

    async def _catch_up(self) -> None:
        try:
            await self.read_again()
        except Exception as exc:
            logger.exception("store: the log could still not be read; the write is refused")
            raise BehindError from exc
        if self.behind:
            raise BehindError

    def _dives_in(self, changed: frozenset[str] | None) -> set[int]:
        """The dives whose file is one of ``changed``; none for None, as nothing is known."""
        return {n for n in self.dives if f"dives/{n:05d}.md" in (changed or ())}

    def _no_longer_public(self, changed: frozenset[str] | None) -> set[int]:
        """The public dives whose file is gone or names another visibility.

        Only looks for that line, which takes a fraction of the time of a load.
        """
        if not (self.root / "dives").is_dir():
            return set()
        numbers = self._dives_in(changed) if changed is not None else set(self.dives)
        gone: set[int] = set()
        for number in numbers:
            dive = self.dives.get(number)
            if dive is None or dive.visibility != "public":
                continue
            try:
                text = self.dive_path(number).read_text(encoding="utf-8")
            except (OSError, ValueError):
                gone.add(number)
                continue
            if set(VISIBILITY.findall(text.split("\n---", 1)[0])) - {"public"}:
                gone.add(number)
        return gone

    def _leave_out(self, numbers: set[int]) -> None:
        if numbers:
            self._left_out = {n: self.dives[n] for n in numbers} | self._left_out
            self.dives = {n: dive for n, dive in self.dives.items() if n not in numbers}
            self._index()

    async def _take_in(self, changed: frozenset[str] | None) -> None:
        """Read what a rebase or pull of the log changed; :class:`GitRepo` holds the lock.

        A failure is logged and leaves the store :attr:`behind`, so that a push goes on.
        """
        try:
            await self.read_again(changed, commons=False)
        except Exception as exc:
            logger.exception("store: the log could not be read after new commits came in")
            self._load_errors = [f"log: not read again after new commits came in: {exc}"]
            self._resolve()

    # ── merging the sources ────────────────────────────────────────────────

    def _resolve(self) -> None:
        """Merge log and commons into ``sites``, ``regions``, ``maps`` and their origins.

        A full log record wins (``fork`` when it shadows a commons id), else the commons record
        with its overlay applied; an overlay without a commons record is an error and skipped.
        """
        commons = self.commons
        base_sites = commons.sites if commons else {}
        overlays = self.log_sites.overlays
        status: list[str] = []
        errors: list[str] = []
        sites: dict[str, SiteRecord] = {}
        origin: dict[str, SiteOrigin] = {}
        for site_id, record in self.log_sites.sites.items():
            sites[site_id] = record
            if site_id in base_sites:
                origin[site_id] = "fork"
                status.append(f"site {site_id} shadows the commons record")
            else:
                origin[site_id] = "log"
        for site_id, base in base_sites.items():
            if site_id not in sites:
                sites[site_id] = merge_site(base, overlays.get(site_id))
                origin[site_id] = "commons"
                for photo in sorted(photo_clashes(base, overlays.get(site_id))):
                    errors.append(
                        f"sites/{site_id}.md: photo {photo} has the id of a commons photo; "
                        "only your own is shown"
                    )
        for site_id in sorted(sites):
            pin = pin_state(
                origin[site_id], sites[site_id], base_sites.get(site_id), overlays.get(site_id)
            )
            if pin is not None and pin.stale:
                status.append(stale_notice(site_id, origin[site_id], pin))
        self.dangling_sites = {site_id for site_id in overlays if site_id not in base_sites}
        for site_id in sorted(self.dangling_sites):
            errors.append(f"sites/{site_id}.md: overlay for {site_id} has no commons record")
        base_regions = commons.regions if commons else {}
        for region_id in self.log_sites.regions:
            if region_id in base_regions:
                status.append(f"region {region_id} shadows the commons record")
        base_maps = {
            map_id: drawn
            for map_id, drawn in (commons.maps if commons else {}).items()
            if self._takes_commons_maps(drawn.site_id)
        }
        map_origin: dict[str, MapOrigin] = dict.fromkeys(base_maps, "commons")
        for map_id in self.log_sites.maps:
            if map_id in base_maps:
                status.append(f"map {map_id} shadows the commons record")
            map_origin[map_id] = "log"
        for map_id, drawn in sorted(self.log_sites.maps.items()):
            if drawn.site_id not in sites and drawn.site_id not in self.dangling_sites:
                errors.append(f"maps/drawn/{map_id}.json: site {drawn.site_id} does not exist")
        self.sites = sites
        self.site_origin = origin
        self._commons_index = None
        self.regions = {**base_regions, **self.log_sites.regions}
        self.maps = {**base_maps, **self.log_sites.maps}
        self.map_origin = map_origin
        self.seed_maps = self.log_sites.seed_maps | (commons.seed_maps if commons else set())
        self.status = status
        self.errors = [*self._load_errors, *errors]

    def _takes_commons_maps(self, site_id: str) -> bool:
        """Not a personal site that merely has the id of a commons site: that one has its own."""
        own = self.log_sites.sites.get(site_id)
        return own is None or bool(own.forked_from)

    def commons_index(self) -> SiteIndex:
        """The search index over the commons records, built on first use after each load."""
        if self._commons_index is None:
            records = self.commons.sites.values() if self.commons else ()
            self._commons_index = SiteIndex.of(records)
        return self._commons_index

    def site_pin_state(self, site_id: str) -> PinState | None:
        """The pin of an overlay or fork against the commons; None for a personal site."""
        base = self.commons.sites.get(site_id) if self.commons else None
        site = self.sites.get(site_id)
        if site is None:
            return None
        overlay = self.log_sites.overlays.get(site_id)
        return pin_state(self.site_origin.get(site_id, "log"), site, base, overlay)

    # ── indexes ────────────────────────────────────────────────────────────

    def _index(self) -> None:
        """Rebuild the derived lookups after a load or a write."""
        self.dives_by_site: dict[str, list[int]] = defaultdict(list)
        self.dives_by_person: dict[str, list[int]] = defaultdict(list)
        self.maps_by_site: dict[str, list[str]] = defaultdict(list)
        self.person_by_slug: dict[str, str] = {}
        self.media_owner: dict[str, tuple[str, str | int]] = {}
        self.media_public: dict[str, bool] = {}
        self.media_hidden: set[str] = self._manifest_hidden()
        self.sorted_numbers: list[int] = sorted(self.dives)
        for number in self.sorted_numbers:
            dive = self.dives[number]
            if dive.site:
                self.dives_by_site[dive.site].append(number)
            for person_id in dive.people:
                self.dives_by_person[person_id].append(number)
            for media in dive.media:
                self._index_media(media, ("dive", number), dive.visibility == "public")
        for site in self.sites.values():
            for media in self._log_media(site):
                self._index_media(media, ("site", site.site_id))
        for person in self.people.values():
            self.person_by_slug.setdefault(person.slug, person.id)
            for media in person.media:
                self._index_media(media, ("person", person.id), person.display != "hidden")
        for item in self.gear_items.values():
            for media in item.media:
                self._index_media(media, ("gear", item.id))
        for site_id, base in (self.commons.sites if self.commons else {}).items():
            if self.site_origin.get(site_id) == "commons":
                for media in base.media:
                    self.media_owner.setdefault(media.id, ("site", site_id))
        for record in sorted(self.maps.values(), key=lambda m: (m.sort, m.id)):
            self.maps_by_site[record.site_id].append(record.id)
        self._index_trips()

    def _index_trips(self) -> None:
        public = [d for d in self.dives.values() if d.visibility == "public"]
        counted = [d for d in self.dives.values() if d.visibility != "draft"]
        overrides = list(self.trips.values())
        home = self.home_countries
        self.trips_public = derive_trips(public, self.sites, self.regions, overrides, home)
        self.trips_owner = derive_trips(counted, self.sites, self.regions, overrides, home)

    def trip_index(self, owner: bool) -> TripIndex:
        """Derived trips as the viewer sees them: over public dives, or all but drafts."""
        return self.trips_owner if owner else self.trips_public

    def in_log(self, site_id: str) -> bool:
        """Whether a site belongs to the log: dived in it, or the log has a file for it."""
        return (
            self.site_origin.get(site_id) != "commons"
            or site_id in self.log_sites.overlays
            or bool(self.dives_by_site.get(site_id))
        )

    def is_listed(self, site_id: str) -> bool:
        """Whether a site shows in public lists: it belongs to the log, or the atlas lists it.

        A commons checkout can carry thousands of sites the owner never dived; those keep their
        own page but stay out of every public list unless ``public_commons`` is on (limited to
        ``public_commons_regions`` when that is not empty).
        """
        return self.in_log(site_id) or self.in_atlas(site_id)

    def in_atlas(self, site_id: str) -> bool:
        """Whether ``public_commons`` lists a commons site, its region allowed, dived or not."""
        if not self.public_commons or self.site_origin.get(site_id) != "commons":
            return False
        if not self.public_commons_regions:
            return True
        site = self.sites.get(site_id)
        return site is not None and site.region in self.public_commons_regions

    def listed_sites(self, owner: bool = False) -> dict[str, SiteRecord]:
        """The sites a list shows: every merged site for the owner, else the listed ones."""
        if owner:
            return self.sites
        return {sid: site for sid, site in self.sites.items() if self.is_listed(sid)}

    def listed_regions(self, owner: bool = False) -> list[str]:
        """Region ids a list shows, sorted: all for the owner, else log regions and listed ones."""
        if owner:
            return sorted(self.regions)
        used = {s.region for s in self.listed_sites().values() if s.region}
        return sorted(r for r in self.regions if r in used or r in self.log_sites.regions)

    def _index_media(
        self, media: MediaRef, owner: tuple[str, str | int], shown: bool = True
    ) -> None:
        """Note who has ``media`` and whether its file is public.

        ``shown`` says whether visitors see the record itself. A file is public when a record
        that is shown has it, unless any record keeps it private.
        """
        self.media_owner[media.id] = owner
        for key in media_keys(media.key):
            if not media.public:
                self.media_hidden.add(key)
            listed = self.media_public.get(key, False) or shown
            self.media_public[key] = listed and key not in self.media_hidden

    def _log_media(self, site: SiteRecord) -> list[MediaRef]:
        """The files of a site that the log itself attached: not those of its commons record."""
        if self.commons is None or self.site_origin.get(site.site_id) != "commons":
            return site.media
        base = self.commons.sites.get(site.site_id)
        theirs = {(m.id, m.key) for m in base.media} if base else set()
        return [m for m in site.media if (m.id, m.key) not in theirs]

    def _manifest_hidden(self) -> set[str]:
        """The keys of the log's own files that ``media/manifest.json`` marks private."""
        try:
            manifest = MediaManifest(read_json(self.root / MEDIA_MANIFEST))
        except FileNotFoundError:
            return set()
        except (OSError, ValueError) as exc:
            logger.warning("store: %s could not be read: %s", MEDIA_MANIFEST, exc)
            return set()
        return {
            key
            for path, entry in manifest.entries.items()
            if entry.get("public") is False
            for key in media_keys(REPO_PREFIX + path)
        }

    def repo_file_public(self, relative: str) -> bool:
        """Whether visitors may have a file of the log repository's publishable directories.

        A sketch is public; a file under ``media`` is when a record that visitors see has it.
        """
        key = REPO_PREFIX + relative
        if relative.startswith("media/"):
            return self.media_public.get(key, False)
        return key not in self.media_hidden

    def next_dive_number(self) -> int:
        """One past the highest dive number, also of a file that could not be read."""
        stems = (path.stem for path in (self.root / "dives").glob("*.md"))
        files = [int(stem) for stem in stems if stem.isascii() and stem.isdigit()]
        return max([0, *self.dives, *files]) + 1

    def media_referrers(self, key: str) -> list[tuple[str, str | int]]:
        """Every record of the log that points at a storage key; shared scan pages have two."""
        owners: list[tuple[str, str | int]] = []
        for dive in self.dives.values():
            if any(m.key == key for m in dive.media):
                owners.append(("dive", dive.number))
        for site in self.sites.values():
            if any(m.key == key for m in self._log_media(site)):
                owners.append(("site", site.site_id))
        for person in self.people.values():
            if any(m.key == key for m in person.media):
                owners.append(("person", person.id))
        for item in self.gear_items.values():
            if any(m.key == key for m in item.media):
                owners.append(("gear", item.id))
        return owners

    # ── site writers ───────────────────────────────────────────────────────

    def _refresh(self) -> None:
        self._resolve()
        self._index()

    async def save_site(
        self, record: SiteRecord, message: str, *, fork: bool = False, note: str | None = None
    ) -> SiteRecord:
        """Write a site to the log by its origin, and return it as the merged view now shows it.

        A ``log`` or ``fork`` site is written as a full record. On a ``commons`` site only
        overlay material is written, to an overlay file; a change to an objective field raises
        :class:`CommonsEditError` unless ``fork`` is set, which writes a full record marked
        ``forked_from: commons@<revision>`` instead.

        ``revision`` and ``changelog`` of ``record`` are ignored: a new site starts at revision
        1, a full record moves to the next revision (with ``note``, else ``message``, as the
        changelog note) only when an objective field changed, and a fork continues the commons
        changelog.

        Raises
        ------
        CommonsEditError
            Objective fields of a commons site changed without ``fork``.
        """
        async with self.writing():
            return await self._write_site(record, message, fork=fork, note=note)

    async def create_site(self, record: SiteRecord, message: str) -> SiteRecord:
        """Save a new personal site; the id is checked under the lock, so two creates never race.

        Raises
        ------
        SiteIdTakenError
            A site of the log or the commons has the id already.
        FileTakenError
            The log has something else under the id, such as an overlay without its site.
        """
        async with self.writing():
            if record.site_id in self.sites:
                origin = self.site_origin.get(record.site_id, "log")
                raise SiteIdTakenError(record.site_id, origin)
            if record.site_id in self.log_sites.overlays:
                raise FileTakenError(f"sites/{record.site_id}.md")
            return await self._write_site(record, message)

    async def update_site(
        self,
        site_id: str,
        change: Callable[[SiteRecord], SiteRecord],
        message: str,
        *,
        fork: bool = False,
        note: str | None = None,
        seen: Seen[SiteRecord] | None = None,
    ) -> SiteRecord:
        """Apply ``change`` to the merged site as it is now and save it, all under the lock.

        ``change`` gets a deep copy and returns the record to save as :meth:`save_site` would;
        whatever it raises leaves the site as it was. ``seen`` is as in :meth:`update_dive`.

        Raises
        ------
        KeyError
            There is no site ``site_id`` (any more).
        CommonsEditError
            As :meth:`save_site`.
        """
        seen = seen or self.seen(self.sites.get(site_id))
        async with self.writing():
            current = self._still(seen, self.sites.get(site_id), site_id)
            record = change(current.model_copy(deep=True))
            return await self._write_site(record, message, fork=fork, note=note)

    async def _write_site(
        self, record: SiteRecord, message: str, *, fork: bool = False, note: str | None = None
    ) -> SiteRecord:
        site_id = record.site_id
        base = self.commons.sites.get(site_id) if self.commons else None
        if base is not None and self.site_origin.get(site_id) != "fork":
            if fork:
                self._write_fork(record, base)
            else:
                changed = objective_changes(record, base)
                if changed:
                    self._refresh()
                    raise CommonsEditError(COMMONS_SITE)
                self._write_overlay(record, base)
        else:
            self._version(record, self.log_sites.sites.get(site_id), note or message)
            self._write_full(record)
        self._refresh()
        await self.git.commit(message)
        return self.sites[site_id]

    def _version(self, record: SiteRecord, stored: SiteRecord | None, message: str) -> None:
        """Give ``record`` the revision and changelog it has after a save over ``stored``."""
        if stored is None:
            record.revision, record.changelog = 1, []
            return
        record.revision = stored.revision
        record.changelog = [entry.model_copy() for entry in stored.changelog]
        record.forked_from = stored.forked_from
        if objective_changes(record, stored):
            record.bump(message, self.owner_name)

    def _write_fork(self, record: SiteRecord, base: SiteRecord) -> None:
        record.revision = base.revision
        record.changelog = [entry.model_copy() for entry in base.changelog]
        record.forked_from = f"commons@{base.revision}"
        record.bump(f"Forked from commons revision {base.revision}", self.owner_name)
        self._write_full(record)
        self.log_sites.overlays.pop(record.site_id, None)

    def _site_file(self, site_id: str) -> Path | None:
        """The log file of a site as a write needs it; see :meth:`_own_file`."""
        current = self.log_sites.sites.get(site_id) or self.log_sites.overlays.get(site_id)
        return self._own_file(current, self.site_path(site_id), self.log_sites.sources)

    def _write_full(self, record: SiteRecord) -> None:
        own = self._site_file(record.site_id)
        self._write_record(self.site_path(record.site_id), frontmatter(record), record.body_md, own)
        self.log_sites.sites[record.site_id] = record

    def _write_overlay(self, record: SiteRecord, base: SiteRecord) -> None:
        stored = self.log_sites.overlays.get(record.site_id)
        overlay = overlay_for(record, base, stored.base_revision if stored else None)
        path, own = self.site_path(record.site_id), self._site_file(record.site_id)
        if overlay_is_empty(overlay):
            remove(own or path)
            self.log_sites.overlays.pop(record.site_id, None)
            return
        self._write_record(path, overlay_frontmatter(overlay), overlay.body_md, own)
        self.log_sites.overlays[record.site_id] = overlay

    async def pin_site(self, site_id: str) -> SiteRecord:
        """Move the pin of an overlay or fork to the current commons revision.

        An overlay gets the commons revision as ``base_revision``; a fork gets a new
        ``forked_from`` and a changelog entry on its next revision.

        Raises
        ------
        NothingToPinError
            The site is personal, has no commons record, or a commons site has no overlay.
        """
        async with self.writing():
            base = self.commons.sites.get(site_id) if self.commons else None
            origin = self.site_origin.get(site_id)
            if base is None or origin == "log":
                raise NothingToPinError(site_id)
            revision = base.revision
            if origin == "fork":
                record = self.log_sites.sites[site_id].model_copy(deep=True)
                record.forked_from = f"commons@{revision}"
                record.bump(f"Reviewed against commons revision {revision}", self.owner_name)
                self._write_full(record)
            else:
                overlay = self.log_sites.overlays.get(site_id)
                if overlay is None:
                    raise NothingToPinError(site_id)
                overlay = overlay.model_copy(update={"base_revision": revision})
                self._write_record(
                    self.site_path(site_id),
                    overlay_frontmatter(overlay),
                    overlay.body_md,
                    self._site_file(site_id),
                )
                self.log_sites.overlays[site_id] = overlay
            self._refresh()
            await self.git.commit(f"Pin site {site_id} to commons revision {revision}")
            return self.sites[site_id]

    async def delete_site(
        self, site_id: str, message: str, check: Callable[[], None] | None = None
    ) -> None:
        """Remove the log file of a site, and the drawn maps of a ``log`` site with it.

        A ``commons`` site loses its overlay only; a ``fork`` falls back to the commons record.
        Both keep their personal maps, as the site stays. ``check`` is called under the lock
        and may refuse by raising.

        Raises
        ------
        KeyError, ChangedError
            As :meth:`update_dive`.
        MapInUseError
            A dive, at whichever site, has a route on one of the maps.
        """
        seen = self.seen(self.sites.get(site_id))
        async with self.writing():
            self._still(seen, self.sites.get(site_id), site_id, whole=True)
            if check is not None:
                check()
            own, sources = self._site_file(site_id), self.log_sites.sources
            if self.site_origin.get(site_id) == "log":
                drawn = [i for i, m in self.log_sites.maps.items() if m.site_id == site_id]
                self._check_maps_unused(drawn)
                for map_id in drawn:
                    self._remove(self.log_sites.maps[map_id], self.map_path(map_id), sources)
                    del self.log_sites.maps[map_id]
            if own is not None:
                remove(own)
            self.moves += 1
            self.log_sites.sites.pop(site_id, None)
            self.log_sites.overlays.pop(site_id, None)
            self._refresh()
            await self.git.commit(message)

    async def save_region(self, record: RegionRecord, message: str) -> None:
        """Write a region to the log; on a commons id the log copy shadows the commons one."""
        async with self.writing():
            await self._write_region(record, message)

    async def add_region(self, record: RegionRecord, message: str) -> None:
        """Write a new region; raises KeyError when the log or the commons has the id."""
        async with self.writing():
            if record.region in self.regions:
                raise KeyError(record.region)
            await self._write_region(record, message)

    async def update_region(
        self, region_id: str, change: Callable[[RegionRecord], RegionRecord], message: str
    ) -> None:
        """:meth:`update_dive` for a region; raises KeyError when there is none."""
        async with self.writing():
            record = change(self.regions[region_id].model_copy(deep=True))
            await self._write_region(record, message)

    async def _write_region(self, record: RegionRecord, message: str) -> None:
        path, stored = self.region_path(record.region), self.log_sites.regions.get(record.region)
        own = self._own_file(stored, path, self.log_sites.sources)
        self._write_record(path, frontmatter(record), record.body_md, own)
        self.log_sites.regions[record.region] = record
        self._resolve()
        self._index_trips()
        await self.git.commit(message)

    async def delete_region(
        self, region_id: str, message: str, check: Callable[[], None] | None = None
    ) -> None:
        """Remove a region from the log; ``check`` is as in :meth:`delete_site`.

        Raises
        ------
        KeyError, ChangedError
            As :meth:`update_dive`.
        CommonsEditError
            The region exists only in the commons.
        """
        seen = self.seen(self.regions.get(region_id))
        async with self.writing():
            self._still(seen, self.regions.get(region_id), region_id, whole=True)
            if check is not None:
                check()
            region = self.log_sites.regions.get(region_id)
            if region is None:
                raise CommonsEditError(COMMONS_REGION)
            self._remove(region, self.region_path(region_id), self.log_sites.sources)
            del self.log_sites.regions[region_id]
            self._resolve()
            self._index_trips()
            await self.git.commit(message)

    # ── map writers ────────────────────────────────────────────────────────

    def _check_map_writable(self, map_id: str) -> None:
        if self.map_origin.get(map_id) == "commons":
            raise CommonsEditError(COMMONS_MAP)

    def _check_maps_unused(self, map_ids: Iterable[str]) -> None:
        going = set(map_ids)
        dives = [
            number
            for number in self.sorted_numbers
            if (self.dives[number].map_annotation or {}).get("map_id") in going
        ]
        if dives:
            raise MapInUseError(dives)

    async def save_map(self, record: SiteMapRecord, message: str) -> None:
        """Write a drawn map to the log.

        Raises
        ------
        CommonsEditError
            The id belongs to a commons map.
        """
        async with self.writing():
            await self._write_map(record, message)

    async def add_map(
        self, build: Callable[[], SiteMapRecord], message: Callable[[SiteMapRecord], str]
    ) -> SiteMapRecord:
        """Write the new map ``build`` returns, which is called under the lock to pick the id."""
        async with self.writing():
            record = build()
            await self._write_map(record, message(record))
            return record

    async def update_map(
        self, map_id: str, change: Callable[[SiteMapRecord], SiteMapRecord | None], message: str
    ) -> SiteMapRecord:
        """:meth:`update_dive` for a drawn map; nothing is written when ``change`` returns None.

        Raises
        ------
        KeyError
            There is no map ``map_id`` (any more).
        CommonsEditError
            It belongs to the commons.
        """
        async with self.writing():
            current = self.maps[map_id]
            record = change(current.model_copy(deep=True))
            if record is None:
                return current
            await self._write_map(record, message)
            return record

    async def _write_map(self, record: SiteMapRecord, message: str) -> None:
        self._check_map_writable(record.id)
        record.updated_at = datetime.now(UTC)
        self._write_drawn(record)
        self._refresh()
        await self.git.commit(message)

    def _write_drawn(self, record: SiteMapRecord) -> None:
        path, stored = self.map_path(record.id), self.log_sites.maps.get(record.id)
        own = self._own_file(stored, path, self.log_sites.sources)
        write_json(path, record.model_dump(mode="json", by_alias=True))
        if own is not None and own != path:
            remove(own)
        self.log_sites.maps[record.id] = record

    def _history_of(self, record: SiteMapRecord) -> MapHistory:
        theirs = self.map_origin.get(record.id) == "commons"
        return self._commons_history if theirs and self._commons_history else self._history

    def map_versions(self, record: SiteMapRecord) -> list[MapVersion]:
        """The revisions of a drawn map in the history of its repository, newest first."""
        return self._history_of(record).versions(record)

    def map_at(self, record: SiteMapRecord, revision: int) -> SiteMapRecord | None:
        """A drawn map as it was at ``revision``, or None when the history does not have it."""
        return self._history_of(record).record(record, revision)

    def deleted_map_ids(self, site_id: str) -> set[str]:
        """The ids that deleted maps of a site had."""
        return self._history.deleted(site_id)

    def map_id_taken(self, map_id: str) -> bool:
        """Whether a map has the id, or a file of the log that could not be read may have it."""
        return map_id in self.maps or os.path.lexists(self.map_path(map_id))

    async def order_maps(self, site_id: str, ids: list[str], message: str) -> None:
        """Sort the log's own maps of a site by their place in ``ids``, in one commit."""
        position = {map_id: i for i, map_id in enumerate(ids)}
        async with self.writing():
            for map_id in self.maps_by_site.get(site_id, []):
                if self.map_origin[map_id] != "log":
                    continue
                place = position.get(map_id, len(ids))
                self._write_drawn(self.log_sites.maps[map_id].model_copy(update={"sort": place}))
            self._refresh()
            await self.git.commit(message)

    async def delete_map(self, map_id: str, message: str) -> None:
        """Remove a drawn map from the log.

        Raises
        ------
        CommonsEditError
            The id belongs to a commons map.
        MapInUseError
            A dive has a route on it.
        KeyError, ChangedError
            As :meth:`update_dive`.
        """
        seen = self.seen(self.maps.get(map_id))
        async with self.writing():
            drawn = self._still(seen, self.maps.get(map_id), map_id, whole=True)
            self._check_map_writable(map_id)
            self._check_maps_unused([map_id])
            self._remove(drawn, self.map_path(map_id), self.log_sites.sources)
            del self.log_sites.maps[map_id]
            self._refresh()
            await self.git.commit(message)


def pin_state(
    origin: str, site: SiteRecord, base: SiteRecord | None, overlay: SiteOverlayRecord | None
) -> PinState | None:
    """How an overlay or fork of ``base`` stands against it; None for a personal site.

    A missing pin (files from before revisions) counts as stale once the commons has moved
    past revision 1; a commons site without an overlay has nothing that can go stale.
    """
    if base is None or origin == "log":
        return None
    if origin == "commons" and overlay is None:
        return PinState(pinned_revision=None, current_revision=base.revision, stale=False)
    pinned = site.forked_from_revision if origin == "fork" else site.base_revision
    stale = base.revision > 1 if pinned is None else pinned < base.revision
    return PinState(pinned_revision=pinned, current_revision=base.revision, stale=stale)


def stale_notice(site_id: str, origin: str, pin: PinState) -> str:
    """The status line for an overlay or fork that the commons has moved past."""
    what = "fork" if origin == "fork" else "overlay"
    pinned = (
        f"pinned to commons revision {pin.pinned_revision}"
        if pin.pinned_revision is not None
        else "not pinned to a commons revision"
    )
    return f"{site_id}: {what} {pinned}, commons is at {pin.current_revision}"
