import hashlib
import json
import logging
import os
import posixpath
import re
import time
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse, StreamingResponse

from divelog_server.core.config import get_settings
from divelog_server.core.deps import OptionalOwnerDep, StateDep, StoreDep
from divelog_server.core.work_folder import is_disk_trouble
from divelog_server.services import signing
from divelog_server.services.images import (
    NoRoomForPhoto,
    PhotoData,
    mapped_file,
    process_image,
    run_visitor_photo_job,
)
from divelog_server.services.storage import (
    COMMONS_PREFIX,
    REPO_PREFIX,
    TILES_PREFIX,
    VARIANT_NAMES,
    RangeOutsideFile,
    Storage,
    file_headers,
    get_storage,
    media_keys,
)
from divelog_server.store.state import AuthState
from divelog_server.store.store import Store

router = APIRouter()
logger = logging.getLogger(__name__)

IMMUTABLE = "public, max-age=31536000, immutable"
REPO_CACHE = "public, max-age=3600"
COMMONS_CACHE = "public, max-age=86400"
PRIVATE = "private, no-store"
REVALIDATE = "no-cache"
TILES_INDEX = f"{TILES_PREFIX}index.json"
BYTE_RANGE = re.compile(r"^bytes=(\d*)-(\d*)$")
VARIANT_FILE = re.compile(rf"^(?P<base>.+)-(?P<variant>{'|'.join(VARIANT_NAMES)})\.webp$")
ORIGINAL_EXTENSIONS = ("jpg", "jpeg", "png", "webp", "JPG", "JPEG", "PNG")
INDEX_SECONDS = 60.0
NO_ROOM_SECONDS = 60.0

_index_read: tuple[Storage, float, bytes | None] | None = None
_no_room_until: dict[Path, float] = {}


def _file_response(file: Path, key: str, cache_control: str) -> FileResponse:
    headers = file_headers(key, cache_control)
    return FileResponse(file, media_type=headers.pop("Content-Type"), headers=headers)


def _is_plain(path: str) -> bool:
    """Whether ``path`` is the one spelling of itself: no ``..``, ``.``, double slash or NUL."""
    return (
        not path.startswith(("/", "..")) and "\0" not in path and posixpath.normpath(path) == path
    )


def _opened_by_sign_link(store: Store, state: AuthState, key: str, view: str | None) -> bool:
    """Whether ``view``, from the page of a valid sign link, opens a photo of that link's dive."""
    dive = signing.dive_of_photo_pass(store, state, view) if view else None
    if dive is None or key in store.media_hidden:
        return False
    return any(key in media_keys(m.key) for m in dive.media if m.public)


@router.get("/media/repo/{path:path}", include_in_schema=False)
async def serve_repo_file(
    path: str,
    store: StoreDep,
    state: StateDep,
    owner: OptionalOwnerDep,
    view: str | None = None,
) -> Response:
    """A publishable file straight from the data repository: sketches, and photos in use."""
    file = store.public_file(path) if _is_plain(path) else None
    if file is None:
        raise HTTPException(status_code=404)
    if store.repo_file_public(path):
        return _file_response(file, path, REPO_CACHE)
    if owner is None and not _opened_by_sign_link(store, state, REPO_PREFIX + path, view):
        raise HTTPException(status_code=404)
    return _file_response(file, path, PRIVATE)


def commons_etag(store: Store, path: str, file: Path) -> str:
    """A validator for a commons file: the checked-out commit and the path, else size and time."""
    head = store.commons_head()
    stat = file.stat()
    seed = f"{head}:{path}" if head else f"{path}:{stat.st_size}:{stat.st_mtime_ns}"
    return '"' + hashlib.sha1(seed.encode()).hexdigest()[:20] + '"'


@dataclass
class _Variants:
    """The cached WebP variants of one commons photo, in ``STATE_DIR/variants``.

    Each file has the time stamp of the original it was made from and counts only while that is
    the same. A marker stands for a variant that cannot be had, so asking again costs nothing;
    its name has ``PHOTO_MEMORY_MB``, since a larger photo may do with more.
    """

    stem: Path
    original: Path

    @classmethod
    def of(cls, key: str, original: Path) -> "_Variants":
        folder = Path(get_settings().STATE_DIR) / "variants"
        return cls(folder / hashlib.sha1(key.encode()).hexdigest(), original)

    def file(self, variant: str) -> Path:
        return self.stem.with_name(f"{self.stem.name}-{variant}.webp")

    def marker(self, variant: str) -> Path:
        memory = get_settings().PHOTO_MEMORY_MB
        return self.stem.with_name(f"{self.stem.name}-{variant}.{memory}.none")

    def fresh(self, path: Path) -> bool:
        return path.is_file() and path.stat().st_mtime_ns == self.original.stat().st_mtime_ns

    def write(self, path: Path, blob: bytes, stamp: int) -> None:
        temporary = path.with_name(f".{path.name}.tmp")
        try:
            temporary.write_bytes(blob)
            os.utime(temporary, ns=(stamp, stamp))
            temporary.replace(path)
        except OSError:
            temporary.unlink(missing_ok=True)
            raise

    def _sizes(self, data: PhotoData, square: bool) -> dict[str, bytes] | None:
        """The rendered variants by name, or None for a photo that no attempt can render."""
        try:
            return process_image(data, square=square, wait=False).variants
        except MemoryError:
            raise
        except Exception as exc:
            if is_disk_trouble(exc):
                raise
            logger.warning("%s could not be rendered", self.original, exc_info=True)
            return None

    def without_room(self) -> bool:
        """Whether there was no room for this photo a moment ago."""
        if time.monotonic() < _no_room_until.get(self.stem, 0.0):
            return True
        _no_room_until.pop(self.stem, None)
        return False

    def render(self, variant: str) -> None:
        """Write every variant of the photo, unless ``variant`` or its marker is there already.

        The markers are written first: a photo that takes the whole server down is not tried
        again after the restart. They stay for a photo that is too large or cannot be read, and
        go when something else failed, such as a full disk, which may be over at the next request.
        A photo without room in memory is tried again after ``NO_ROOM_SECONDS``.
        """
        if self.fresh(self.file(variant)) or self.fresh(self.marker(variant)):
            return
        if self.without_room():
            raise NoRoomForPhoto
        stamp = self.original.stat().st_mtime_ns
        data = mapped_file(self.original)
        self.stem.parent.mkdir(parents=True, exist_ok=True)
        square = variant == "avatar"
        try:
            for name in VARIANT_NAMES:
                self.write(self.marker(name), b"", stamp)
            rendered = self._sizes(data, square)
            if rendered is None:
                return
            for name, blob in rendered.items():
                self.write(self.file(name), blob, stamp)
        except (OSError, MemoryError) as exc:
            if isinstance(exc, NoRoomForPhoto):
                _no_room_until[self.stem] = time.monotonic() + NO_ROOM_SECONDS
            for name in VARIANT_NAMES:
                self.marker(name).unlink(missing_ok=True)
            raise
        for name in VARIANT_NAMES:
            if name in rendered or (name == "avatar" and not square):
                self.marker(name).unlink(missing_ok=True)


def _commons_response(request: Request, file: Path, etag: str, path: str) -> Response:
    response = _file_response(file, path, COMMONS_CACHE)
    response.headers["ETag"] = etag
    if request.headers.get("if-none-match") == etag:
        kept = {k: v for k, v in response.headers.items() if k != "content-length"}
        return Response(status_code=304, headers=kept)
    return response


@router.get("/media/commons/{path:path}", include_in_schema=False)
async def serve_commons_file(path: str, request: Request, store: StoreDep) -> Response:
    """A publishable file of the site commons, or a WebP variant of one of its photos."""
    if store.commons is None or not _is_plain(path):
        raise HTTPException(status_code=404)
    file = store.commons_file(path)
    if file is not None:
        etag = commons_etag(store, path, file)
        return _commons_response(request, file, etag, path)
    wanted = VARIANT_FILE.match(path)
    if wanted is None:
        raise HTTPException(status_code=404)
    base = wanted.group("base")
    relative = next(
        (f"{base}.{ext}" for ext in ORIGINAL_EXTENSIONS if store.commons_file(f"{base}.{ext}")),
        None,
    )
    original = store.commons_file(relative) if relative else None
    if relative is None or original is None:
        raise HTTPException(status_code=404)
    etag = commons_etag(store, path, original)
    variant = wanted.group("variant")
    variants = _Variants.of(COMMONS_PREFIX + relative, original)
    cached = variants.file(variant)
    try:
        if not variants.fresh(cached):
            if variants.without_room():
                raise NoRoomForPhoto
            await run_visitor_photo_job(partial(variants.render, variant))
        found = variants.fresh(cached)
    except MemoryError as exc:
        raise HTTPException(status_code=503, headers={"Retry-After": "60"}) from exc
    except OSError as exc:
        if is_disk_trouble(exc) and original.is_file():
            logger.error("no sizes of %s: %s", original, exc)
            raise HTTPException(status_code=503, headers={"Retry-After": "60"}) from None
        raise HTTPException(status_code=404) from exc
    if not found:
        raise HTTPException(status_code=404)
    return _commons_response(request, cached, etag, path)


async def _read_tiles_index() -> bytes | None:
    """The tile index as stored; one from a bucket is kept for ``INDEX_SECONDS``.

    Every read of an archive asks for it, which would otherwise double the requests to S3.
    """
    global _index_read
    storage = get_storage()
    if storage.local_path(TILES_INDEX) is not None:
        return await storage.get(TILES_INDEX)
    now = time.monotonic()
    if _index_read is None or _index_read[0] is not storage or now - _index_read[1] > INDEX_SECONDS:
        _index_read = (storage, now, await storage.get(TILES_INDEX))
    return _index_read[2]


async def _public_tiles_index(store: Store) -> dict[str, Any] | None:
    """The tile index without the archives that would place a site whose position is hidden.

    An archive is cut around its sites, so its bounds alone give a lone site away; it stays out
    until ``divelog tiles`` has run again. None when there is no index.
    """
    raw = await _read_tiles_index()
    if raw is None:
        return None
    try:
        index = json.loads(raw)
    except ValueError:
        index = None
    if not isinstance(index, dict):
        return {"archives": []}
    hidden = {s.site_id for s in store.sites.values() if s.location_visibility != "exact"}
    archives = [a for a in index.get("archives") or [] if hidden.isdisjoint(a.get("sites") or [])]
    return {**index, "archives": archives}


async def _tile_response(key: str, store: Store) -> Response | None:
    """What a visitor gets instead of the tile file ``key`` itself, or None to serve the file."""
    if key != TILES_INDEX and not key.endswith(".pmtiles"):
        return None
    index = await _public_tiles_index(store)
    if index is None:
        return None
    if key == TILES_INDEX:
        body = json.dumps(index, ensure_ascii=False)
        return Response(body, headers=file_headers(key, REVALIDATE))
    listed = {a.get("file") for a in [*index["archives"], index.get("world") or {}]}
    if key.removeprefix(TILES_PREFIX) not in listed:
        raise HTTPException(status_code=404)
    return None


def _byte_range(header: str) -> tuple[int | None, int | None]:
    """First and last byte of a single-range header; both None, the whole file, for any other."""
    wanted = BYTE_RANGE.match(header)
    if wanted is None:
        return None, None
    start, end = (int(part) if part else None for part in wanted.groups())
    if start is not None and end is not None and end < start:
        return None, None
    return start, end


@router.get("/media/{key:path}", include_in_schema=False)
async def serve_media(
    key: str,
    request: Request,
    store: StoreDep,
    state: StateDep,
    owner: OptionalOwnerDep,
    view: str | None = None,
) -> Response:
    """Serve a stored file; only a public one, or a map tile, goes without the cookie.

    A file no record points at, such as the raw file of an import, is the owner's alone. The
    photos of a private dive also open with the ``view`` key that its sign page puts in their
    addresses.

    Single byte ranges are honoured on every backend so the map tiles (one large PMTiles
    archive per region) can be read piecemeal in the browser.
    """
    if not _is_plain(key):
        raise HTTPException(status_code=404)
    tile = key.startswith(TILES_PREFIX)
    public = tile or store.media_public.get(key, False)
    if not public and owner is None and not _opened_by_sign_link(store, state, key, view):
        raise HTTPException(status_code=404)
    if tile and owner is None:
        instead = await _tile_response(key, store)
        if instead is not None:
            return instead
    cache = IMMUTABLE if public else PRIVATE
    if key == TILES_INDEX:
        cache = REVALIDATE if owner is None else PRIVATE
    storage = get_storage()
    path = storage.local_path(key)
    if path is not None:
        return _file_response(path, key, cache)
    start, end = _byte_range(request.headers.get("range", ""))
    try:
        part = await storage.open_range(key, start, end)
    except RangeOutsideFile as exc:
        outside = {"Content-Range": f"bytes */{exc.total}"}
        raise HTTPException(status_code=416, headers=outside) from exc
    if part is None:
        raise HTTPException(status_code=404)
    headers = file_headers(key, cache)
    headers |= {"Accept-Ranges": "bytes", "Content-Length": str(part.length)}
    if start is None and end is None:
        return StreamingResponse(part.chunks, headers=headers)
    last = part.start + part.length - 1
    headers["Content-Range"] = f"bytes {part.start}-{last}/{part.total}"
    return StreamingResponse(part.chunks, status_code=206, headers=headers)
