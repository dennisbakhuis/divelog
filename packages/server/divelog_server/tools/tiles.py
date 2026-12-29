"""Build the self-hosted basemap tiles for the site locator maps.

Dive sites are grouped into geographic clusters and one PMTiles archive is cut per cluster from
the daily Protomaps planet build with the ``pmtiles`` CLI (``brew install pmtiles``, or the
release binary from github.com/protomaps/go-pmtiles). The archives and ``index.json`` land in
``<media>/tiles/`` and are served at ``/media/tiles/``: the browser picks the archive whose
bounds contain the site. A single low-zoom planet archive (``world.pmtiles``, z0-7, ~190 MB)
backs the globe on the dive overview. Fonts and sprites live next to them under
``tiles/assets/`` (from github.com/protomaps/basemaps-assets).

The sites are those of the merged view of the log and its commons that have an exact,
publishable position and either have public dives or are personal (not commons-only)::

    divelog tiles --log ~/divelog-data --media /data/media [--dry-run] [--upload]

Only archives whose cluster changed are rebuilt. They are moved into ``tiles/`` once all of them
are cut. Archives that no longer belong to a cluster are removed, but only those named as this
tool names them for the sites of the log. ``--upload`` pushes ``tiles/`` to the S3 bucket of the
server configuration (``S3_*``) and removes such archives from the bucket too, after the new
``index.json`` is up; ``--dry-run`` lists what would be removed.

Nothing is cut, removed or uploaded when the log or its commons does not load cleanly or places
no site. A run that would remove more than half of the archives needs
``--remove-many``. Data is © OpenStreetMap contributors (ODbL); the
Protomaps basemap tiles carry that attribution on every map.
"""

import argparse
import asyncio
import json
import math
import re
import shutil
import subprocess
from collections.abc import Callable, Collection
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import TYPE_CHECKING, Any, TextIO
from urllib.request import Request, urlopen

from divelog_server.core.config import get_settings
from divelog_server.store.commons_sync import PullError
from divelog_server.store.files import write_json
from divelog_server.store.store import Store
from divelog_server.tools.common import log_root, open_store

if TYPE_CHECKING:
    from divelog_server.services.storage import S3Storage

BUILDS = "https://build.protomaps.com/{stamp}.pmtiles"
LINK_KM = 50.0
PAD_DEG = 0.12
DENSE_TILES = 20_000
MAX_ZOOM = 15
DENSE_MAX_ZOOM = 14
WORLD_FILE = "world.pmtiles"
WORLD_MAX_ZOOM = 7
PLAIN_ID = re.compile(r"[A-Za-z0-9_-]+")

Site = tuple[str, float, float]
BBox = tuple[float, float, float, float]


def register(commands: "argparse._SubParsersAction[argparse.ArgumentParser]") -> None:
    """Add the ``tiles`` subcommand."""
    parser = commands.add_parser(
        "tiles",
        help="build the PMTiles basemaps for the locator maps",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--log", type=Path, help="log repository (default: env DATA_ROOT)")
    parser.add_argument(
        "--commons",
        type=Path,
        help="commons checkout (default: env COMMONS_ROOT, then divelog.yaml)",
    )
    parser.add_argument("--media", type=Path, help="media directory (default: env MEDIA_ROOT)")
    parser.add_argument("--build", help="Protomaps build stamp, e.g. 20260926 (default: latest)")
    parser.add_argument("--dry-run", action="store_true", help="only report cluster sizes")
    parser.add_argument("--force", action="store_true", help="rebuild unchanged clusters too")
    parser.add_argument("--upload", action="store_true", help="push tiles/ to the S3 bucket")
    parser.add_argument(
        "--remove-many",
        action="store_true",
        help="allow a run that removes more than half of the archives",
    )
    parser.set_defaults(run=run)


def placed_sites(store: Store) -> list[Site]:
    """(site_id, lat, lon) of every exact, placed site with public dives or of the log."""
    out = []
    for site_id in sorted(store.sites):
        site = store.sites[site_id]
        if not PLAIN_ID.fullmatch(site_id):
            continue
        if site.location_visibility != "exact" or site.lat is None or site.lon is None:
            continue
        personal = store.site_origin.get(site_id, "log") != "commons"
        if not personal and not store.has_public_dive(site_id):
            continue
        out.append((site_id, float(site.lat), float(site.lon)))
    return out


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in kilometres."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = phi2 - phi1
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def cluster(sites: list[Site]) -> list[list[Site]]:
    """Union sites that lie within LINK_KM of each other; each component becomes one archive."""
    parent = list(range(len(sites)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(sites)):
        for j in range(i + 1, len(sites)):
            if haversine_km(sites[i][1], sites[i][2], sites[j][1], sites[j][2]) <= LINK_KM:
                parent[find(i)] = find(j)
    groups: dict[int, list[Site]] = {}
    for i, site in enumerate(sites):
        groups.setdefault(find(i), []).append(site)
    return sorted(groups.values(), key=lambda g: (-len(g), g[0][0]))


def bbox_of(group: list[Site]) -> BBox:
    """Padded (minlon, minlat, maxlon, maxlat) around a cluster."""
    lats = [s[1] for s in group]
    lons = [s[2] for s in group]
    pad_lon = PAD_DEG / max(0.2, math.cos(math.radians(sum(lats) / len(lats))))
    return (
        round(min(lons) - pad_lon, 4),
        round(min(lats) - PAD_DEG, 4),
        round(max(lons) + pad_lon, 4),
        round(max(lats) + PAD_DEG, 4),
    )


def tile_count(bbox: BBox, zoom: int) -> int:
    """Number of web-mercator tiles a bbox covers at one zoom level."""

    def tile_x(lon: float) -> int:
        return int((lon + 180) / 360 * 2**zoom)

    def tile_y(lat: float) -> int:
        rad = math.radians(lat)
        return int((1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2 * 2**zoom)

    return (tile_x(bbox[2]) - tile_x(bbox[0]) + 1) * (tile_y(bbox[1]) - tile_y(bbox[3]) + 1)


def slug_for(group: list[Site]) -> str:
    """A stable archive name: the country prefix plus the alphabetically first site."""
    ids = sorted(s[0] for s in group)
    countries = sorted({s.split("-", 1)[0] for s in ids})
    return "-".join(countries) + "-" + ids[0].split("-", 1)[-1]


def named_for(name: str, site_ids: Collection[str]) -> bool:
    """Whether ``name`` is an archive name :func:`slug_for` gives a cluster of these sites."""
    stem = name.removesuffix(".pmtiles")
    if stem == name or name == WORLD_FILE:
        return False
    countries = {site_id.split("-", 1)[0] for site_id in site_ids}
    for site_id in site_ids:
        country, first = site_id.split("-", 1)[0], site_id.split("-", 1)[-1]
        if not stem.endswith(f"-{first}"):
            continue
        prefix = stem.removesuffix(f"-{first}").split("-")
        if country in prefix and set(prefix) <= countries and prefix == sorted(set(prefix)):
            return True
    return False


def is_archive_name(name: str) -> bool:
    """Whether ``name`` can be a cluster archive directly under ``tiles/``."""
    return name.endswith(".pmtiles") and "/" not in name and name != WORLD_FILE


def indexed_files(index: bytes | str) -> set[str]:
    """The cluster archive names an ``index.json`` lists, those being removed included.

    Raises
    ------
    ValueError
        The data is not an index.
    """
    try:
        data = json.loads(index)
        names = {entry["file"] for entry in data.get("archives", [])} | set(
            data.get("removing", [])
        )
    except (AttributeError, KeyError, TypeError) as exc:
        raise ValueError("not an index of archives") from exc
    return {n for n in names if isinstance(n, str) and is_archive_name(n)}


def latest_build() -> str:
    """The most recent daily planet build that actually exists."""
    today = date.today()
    for back in range(0, 10):
        stamp = (today - timedelta(days=back)).strftime("%Y%m%d")
        request = Request(BUILDS.format(stamp=stamp), method="HEAD")
        try:
            with urlopen(request, timeout=30) as response:
                if response.status == 200:
                    return stamp
        except OSError:
            continue
    raise SystemExit("no recent Protomaps build found at build.protomaps.com")


def extract(build: str, target: Path, bbox: BBox | None, zoom: int) -> None:
    """Cut one archive from the planet build; no bbox means the whole planet up to ``zoom``."""
    target.parent.mkdir(parents=True, exist_ok=True)
    command = ["pmtiles", "extract", BUILDS.format(stamp=build), str(target), f"--maxzoom={zoom}"]
    if bbox is not None:
        command.append(f"--bbox={','.join(str(v) for v in bbox)}")
    subprocess.run(command, check=True)


def world_entry(
    previous: dict[str, Any] | None, tiles: Path, build: str | None, force: bool, out: TextIO
) -> dict[str, Any]:
    """The planet archive behind the globe, rebuilt only when missing, outdated or forced."""
    entry: dict[str, Any] = {"file": WORLD_FILE, "maxzoom": WORLD_MAX_ZOOM, "build": build}
    tiles_total = (4 ** (WORLD_MAX_ZOOM + 1) - 1) // 3
    print(f"{WORLD_FILE:40} planet     z{WORLD_MAX_ZOOM}  ~{tiles_total:>6} tiles", file=out)
    if build is None:
        return entry
    if (
        not force
        and previous
        and previous.get("maxzoom") == WORLD_MAX_ZOOM
        and (tiles / WORLD_FILE).exists()
    ):
        entry["build"] = previous.get("build")
        return entry
    extract(build, tiles / WORLD_FILE, None, WORLD_MAX_ZOOM)
    return entry


def bucket_archives(storage: "S3Storage", is_ours: Callable[[str], bool], out: TextIO) -> set[str]:
    """The cluster archives in the bucket that this tool made.

    Those are the ones the index in the bucket names and those ``is_ours`` recognises.
    """
    index = asyncio.run(storage.get("tiles/index.json"))
    indexed: set[str] = set()
    if index is not None:
        try:
            indexed = indexed_files(index)
        except ValueError as exc:
            print(f"the index.json in the bucket is unreadable and ignored: {exc}", file=out)
    pages = storage.client.get_paginator("list_objects_v2").paginate(
        Bucket=storage.bucket, Prefix="tiles/"
    )
    keys = [item["Key"] for page in pages for item in page.get("Contents", [])]
    names = {key.removeprefix("tiles/") for key in keys}
    return {n for n in names if is_archive_name(n) and (n in indexed or is_ours(n))}


def upload(storage: "S3Storage", media: Path, stale: list[str], out: TextIO) -> None:
    """Push ``<media>/tiles`` to the S3 bucket, then remove the ``stale`` archives from it.

    ``index.json`` goes up after every other file, so the maps keep working when a run stops
    halfway. Until the removal is done it names the archives still to be removed.
    """
    from divelog_server.services.storage import guess_content_type

    index_path = media / "tiles" / "index.json"
    files = sorted(p for p in (media / "tiles").rglob("*") if p.is_file() and p != index_path)

    async def put(key: str, data: bytes) -> None:
        print(f"  put {key}", file=out)
        await storage.put(key, data, guess_content_type(key))

    async def push() -> None:
        for path in files:
            await put(str(path.relative_to(media)), path.read_bytes())
        final = index_path.read_bytes()
        if stale:
            pending = json.loads(final) | {"removing": stale}
            await put("tiles/index.json", json.dumps(pending).encode())
            for name in stale:
                await storage.delete(f"tiles/{name}")
                print(f"removed tiles/{name} from the bucket", file=out)
        await put("tiles/index.json", final)

    asyncio.run(push())


def too_many(stale: Collection[str], present: Collection[str]) -> bool:
    """Whether removing ``stale`` takes away more than half of the ``present`` archives."""
    return 2 * len(set(stale) & set(present)) > len(present)


def plan_archives(sites: list[Site], build: str | None) -> list[tuple[list[Site], dict[str, Any]]]:
    """Each cluster with its index entry: file name, bbox, zoom and site ids."""
    planned = []
    for group in cluster(sites):
        bbox = bbox_of(group)
        zoom = DENSE_MAX_ZOOM if tile_count(bbox, MAX_ZOOM) > DENSE_TILES else MAX_ZOOM
        entry: dict[str, Any] = {
            "file": f"{slug_for(group)}.pmtiles",
            "bbox": list(bbox),
            "maxzoom": zoom,
            "sites": sorted(s[0] for s in group),
            "build": build,
        }
        planned.append((group, entry))
    return planned


def run(args: argparse.Namespace, out: TextIO) -> int:
    """``divelog tiles``: cluster the sites, cut the changed archives, write ``index.json``."""
    media = args.media or Path(get_settings().MEDIA_ROOT)
    tiles = media / "tiles"
    index_path = tiles / "index.json"
    previous: dict[str, dict[str, Any]] = {}
    previous_world = None
    if index_path.exists():
        index = json.loads(index_path.read_text(encoding="utf-8"))
        previous = {e["file"]: e for e in index.get("archives", [])}
        previous_world = index.get("world")

    if not args.dry_run and shutil.which("pmtiles") is None:
        print("the pmtiles CLI is not on PATH (github.com/protomaps/go-pmtiles)", file=out)
        return 1
    try:
        store = open_store(log_root(args.log), args.commons)
    except PullError as exc:
        print(exc, file=out)
        return 1
    if store.errors:
        for error in store.errors:
            print(error, file=out)
        print("the log does not load cleanly; nothing was changed", file=out)
        return 1
    if store.commons is not None and not store.commons.sites:
        print(f"the commons at {store.commons.root} holds no sites; nothing was changed", file=out)
        return 1
    for site_id in sorted(store.sites):
        if not PLAIN_ID.fullmatch(site_id):
            print(f"skipped site {site_id!r}: the id is not a plain name", file=out)
    sites = placed_sites(store)
    if not sites:
        print("no site is placed; nothing was changed", file=out)
        return 1

    current = {entry["file"] for _, entry in plan_archives(sites, None)}
    listed = indexed_files(index_path.read_bytes()) if index_path.exists() else set()

    def is_ours(name: str) -> bool:
        return name in listed or named_for(name, store.sites)

    present = {p.name for p in tiles.glob("*.pmtiles") if p.is_file()}
    present = {n for n in present if is_archive_name(n) and is_ours(n)}
    stale = sorted({n for n in present | listed if is_ours(n)} - current)
    storage = None
    remote: set[str] = set()
    if args.upload:
        from divelog_server.services.storage import S3Storage

        storage = S3Storage()
        remote = bucket_archives(storage, is_ours, out)
    remote_stale = sorted(remote - current)

    refused = set()
    if too_many(stale, present):
        refused |= set(stale) & present
    if too_many(remote_stale, remote):
        refused |= set(remote_stale)
    if refused and not args.remove_many:
        print(
            f"this removes more than half of the archives: {', '.join(sorted(refused))}; "
            "check the log, then run again with --remove-many",
            file=out,
        )
        if not args.dry_run:
            return 1

    build = args.build or (None if args.dry_run else latest_build())
    world = world_entry(previous_world, tiles, build, args.force, out)
    archives = []
    if not args.dry_run:
        media.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".tiles-", dir=None if args.dry_run else media) as staging:
        cut = []
        for group, entry in plan_archives(sites, build):
            name, zoom = entry["file"], entry["maxzoom"]
            bbox = bbox_of(group)
            print(
                f"{name:40} {len(group):3} sites  z{zoom}  ~{tile_count(bbox, zoom):>6} tiles",
                file=out,
            )
            archives.append(entry)
            if args.dry_run:
                continue
            unchanged = previous.get(name)
            if (
                not args.force
                and unchanged
                and unchanged.get("bbox") == entry["bbox"]
                and unchanged.get("maxzoom") == zoom
                and (tiles / name).exists()
            ):
                entry["build"] = unchanged.get("build")
                continue
            assert build is not None
            extract(build, Path(staging) / name, bbox, zoom)
            cut.append(name)
        if cut:
            tiles.mkdir(parents=True, exist_ok=True)
        for name in cut:
            shutil.move(Path(staging) / name, tiles / name)

    if args.dry_run:
        for name in stale:
            print(f"would remove {name}", file=out)
        for name in remote_stale:
            print(f"would remove tiles/{name} from the bucket", file=out)
        return 0
    index = {
        "note": (
            "Basemap archives cut from the Protomaps planet build by `divelog tiles`. "
            "© OpenStreetMap contributors (ODbL); served at /media/tiles/."
        ),
        "attribution": "© OpenStreetMap contributors · Protomaps",
        "world": world,
        "archives": archives,
    }
    write_json(index_path, index | ({"removing": stale} if stale else {}))
    for name in stale:
        (tiles / name).unlink(missing_ok=True)
        print(f"removed {name}", file=out)
    if stale:
        write_json(index_path, index)
    print(f"{len(archives)} archives + {WORLD_FILE} in {tiles}", file=out)
    if storage is not None:
        upload(storage, media, remote_stale, out)
    return 0
