"""Where site knowledge comes from: the personal log repository and the shared commons.

Both expose the same shape (:class:`SiteSource`): sites, regions, drawn maps and seed sketches
loaded from a repository checkout, with publishable files and the checked-out commit.
"""

import re
from pathlib import Path, PurePosixPath
from typing import Protocol

from divelog_server.store.files import parse_yaml, regular_file
from divelog_server.store.git import GitRepo
from divelog_server.store.loader import Budget, Loader, Source, git_head
from divelog_server.store.manifest import MANIFEST_FILE
from divelog_server.store.models import (
    MediaRef,
    RegionRecord,
    SiteMapRecord,
    SiteOverlayRecord,
    SiteRecord,
)
from divelog_server.store.slug import record_id

PUBLIC_FILE_TYPES = {
    "maps/seed": (".json", ".svg"),
    "media": (".avif", ".gif", ".jpeg", ".jpg", ".png", ".webp"),
}
"""What may be served from a repository: the directories and the file types in each."""
PUBLIC_REPO_DIRS = tuple(PUBLIC_FILE_TYPES)
MANIFEST_MAX_BYTES = 50_000
MAX_NAME = 100
REPO_PREFIX = "repo:"
COMMONS_PREFIX = "commons:"
PERSONAL_MAP_ID = re.compile(r"-p\d+$")


class SiteSource(Protocol):
    """A repository that contributes sites, regions and maps to the store."""

    name: str
    root: Path
    writable: bool
    sites: dict[str, SiteRecord]
    regions: dict[str, RegionRecord]
    maps: dict[str, SiteMapRecord]
    seed_maps: set[str]

    def load(self) -> list[str]:
        """Read the repository; returns the load errors."""
        ...

    def public_file(self, relative: str) -> Path | None:
        """A publishable file of the repository, or None."""
        ...

    def head(self) -> str | None:
        """The checked-out commit, or None outside git."""
        ...


def is_publishable(relative: str) -> bool:
    """Whether a repository path is in a publishable directory and of a type served from it."""
    path = PurePosixPath(relative)
    return ".." not in path.parts and any(
        relative.startswith(folder + "/") and path.suffix.lower() in suffixes
        for folder, suffixes in PUBLIC_FILE_TYPES.items()
    )


def public_file_under(root: Path, relative: str) -> Path | None:
    """A publishable regular file of ``root``, or None; links are never followed."""
    return regular_file(root, relative) if is_publishable(relative) else None


def seed_names(root: Path) -> set[str]:
    """The seed sketches of a repository, by the name of their JSON file."""
    return {
        path.stem
        for path in (root / "maps" / "seed").glob("*.json")
        if regular_file(root, path.relative_to(root).as_posix())
    }


class _RepoSites:
    """The site folders every source shares: sites, regions, drawn maps, seed sketches."""

    name: str
    writable: bool

    def __init__(self, root: Path, label: str = "") -> None:
        self.root = root
        self.label = label
        self.sites: dict[str, SiteRecord] = {}
        self.regions: dict[str, RegionRecord] = {}
        self.maps: dict[str, SiteMapRecord] = {}
        self.seed_maps: set[str] = set()
        self._head: str | None = None

    def site_path(self, site_id: str) -> Path:
        """``sites/<id>.md``: a full record or, in the log, an overlay."""
        return self.root / "sites" / f"{record_id(site_id)}.md"

    def region_path(self, region_id: str) -> Path:
        """``regions/<id>.md``."""
        return self.root / "regions" / f"{record_id(region_id)}.md"

    def map_path(self, map_id: str) -> Path:
        """``maps/drawn/<id>.json``."""
        return self.root / "maps" / "drawn" / f"{record_id(map_id)}.json"

    def _load_common(self, loader: Loader) -> None:
        self.regions = loader.markdown(
            "regions",
            RegionRecord,
            key="region",
            kept=loader.unchanged("regions", "region", self.regions),
        )
        self.maps = loader.json_dir(
            "maps/drawn",
            SiteMapRecord,
            key="id",
            kept=loader.unchanged("maps/drawn", "id", self.maps),
        )
        self.seed_maps = seed_names(self.root)
        self._head = git_head(self.root)

    def public_file(self, relative: str) -> Path | None:
        """A file under ``maps/seed`` or ``media`` of this repository, or None."""
        return public_file_under(self.root, relative)

    def head(self) -> str | None:
        """The commit checked out at the last load, or None outside git."""
        return self._head


class LogSiteSource(_RepoSites):
    """The site part of the personal log: personal sites, forks, overlays, regions and maps.

    A site file with ``extends: commons`` is an overlay and lands in ``overlays``; every other
    site file is a full record (a fork when it carries ``forked_from`` or shadows a commons id).
    """

    name = "log"
    writable = True

    def __init__(self, root: Path) -> None:
        super().__init__(root)
        self.overlays: dict[str, SiteOverlayRecord] = {}
        self.sources: dict[str, Source] = {}
        self.doubtful = False

    def load(self, changed: frozenset[str] | None = None) -> list[str]:
        """Read sites, overlays, regions and maps; returns the load errors.

        With ``changed`` (paths in the repository) the records of other files are kept;
        ``doubtful`` then says that a load of everything is safer.
        """
        loader = Loader(self.root, earlier=self.sources, changed=changed)
        kept: dict[str, SiteRecord | SiteOverlayRecord] = {
            **loader.unchanged("sites", "site_id", self.sites),
            **loader.unchanged("sites", "site_id", self.overlays),
        }
        found: dict[str, SiteRecord | SiteOverlayRecord] = {}
        for path, payload in loader.markdown_files("sites", kept):
            record = kept.get(path.name)
            if record is None and payload.get("extends") == "commons":
                record = loader.validate(path, SiteOverlayRecord, payload)
            elif record is None:
                record = loader.validate(path, SiteRecord, payload)
            if record is not None:
                loader.add(found, path, record.site_id, record)
        self.sites = {i: r for i, r in found.items() if isinstance(r, SiteRecord)}
        self.overlays = {i: r for i, r in found.items() if isinstance(r, SiteOverlayRecord)}
        self._load_common(loader)
        self.sources, self.doubtful = loader.sources, loader.doubtful
        return loader.errors


class CommonsSource(_RepoSites):
    """A read-only checkout of a shared site repository (``COMMONS_ROOT``).

    Photos referenced as ``repo:<path>`` inside the commons are rewritten to ``commons:<path>``
    so they resolve against this checkout, not the log.

    Others write in this repository, so ``load`` does not rely on its validator: a record whose
    id is not its file name, a photo that is not a file of this repository, and a drawn map with
    a personal id or of a site the commons does not have are reported and left out.

    Parameters
    ----------
    root
        The checkout.
    git
        A read-only :class:`GitRepo` used to pull; a disabled one when omitted.
    name
        Shown in attributions; the manifest ``name`` or the folder name when omitted.
    """

    writable = False

    def __init__(self, root: Path, git: GitRepo | None = None, name: str | None = None) -> None:
        super().__init__(root, label="commons:")
        self.git = git or GitRepo(
            root, author_name="", author_email="", enabled=False, readonly=True
        )
        self.name = name or self._manifest_name() or root.name

    def _manifest_name(self) -> str | None:
        manifest = regular_file(self.root, MANIFEST_FILE)
        if manifest is None or manifest.stat().st_size > MANIFEST_MAX_BYTES:
            return None
        try:
            meta = parse_yaml(manifest.read_text(encoding="utf-8"))
        except Exception:
            return None
        value = meta.get("name") if isinstance(meta, dict) else None
        return value if isinstance(value, str) and 0 < len(value) <= MAX_NAME else None

    def load(self) -> list[str]:
        """Read sites, regions and maps of the commons; returns the load errors."""
        loader = commons_loader(self.root, label=self.label)
        self.sites = {}
        for path, payload in loader.markdown_files("sites"):
            if "extends" in payload or payload.get("forked_from"):
                loader.error(path, "overlays and forks do not belong in the commons")
                continue
            record = loader.validate(path, SiteRecord, payload)
            if record is None or not loader.names_file(path, record.site_id):
                continue
            record.media = self._own_photos(loader, path, record.media)
            self.sites[record.site_id] = record
        self._load_common(loader)
        for map_id, drawn in list(self.maps.items()):
            if PERSONAL_MAP_ID.search(map_id):
                loader.error(self.map_path(map_id), "personal map id")
            elif drawn.site_id not in self.sites:
                loader.error(self.map_path(map_id), f"site {drawn.site_id!r} is not in the commons")
            else:
                continue
            del self.maps[map_id]
        return loader.errors

    @staticmethod
    def _own_photos(loader: Loader, path: Path, photos: list[MediaRef]) -> list[MediaRef]:
        kept: list[MediaRef] = []
        for photo in photos:
            relative = photo.key.removeprefix(REPO_PREFIX)
            if photo.key.startswith(REPO_PREFIX) and is_publishable(relative):
                kept.append(commons_media(photo))
            else:
                loader.error(path, f"photo {photo.id}: {photo.key} is not a photo of the commons")
        return kept


def commons_loader(root: Path, label: str = "", names_match: bool = True) -> Loader:
    """The loader for a commons, which others can fill.

    The limits are far above a few hundred sites and maps, and low enough that a server with
    256 MB can hold a commons that reaches all of them.
    """
    return Loader(
        root,
        label=label,
        markdown_budget=Budget(50_000, 2_000, 2_000_000, 100_000),
        json_budget=Budget(500_000, 30_000, 10_000_000, 600_000),
        names_match=names_match,
    )


def commons_media(media: MediaRef) -> MediaRef:
    """A commons photo with its ``repo:`` key pointed at the commons checkout."""
    if media.key.startswith(REPO_PREFIX):
        media.key = COMMONS_PREFIX + media.key[len(REPO_PREFIX) :]
    return media
