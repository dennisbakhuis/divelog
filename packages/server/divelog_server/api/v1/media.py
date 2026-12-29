import hashlib
import json
import logging
import os
import posixpath
import re
import time
from functools import partial
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse, StreamingResponse

from divelog_server.core.config import get_settings
from divelog_server.core.deps import OptionalOwnerDep, StateDep, StoreDep
from divelog_server.services import signing
from divelog_server.services.images import process_image, run_photo_job
from divelog_server.services.storage import (
    COMMONS_PREFIX,
    REPO_PREFIX,
    TILES_PREFIX,
    VARIANT_NAMES,
    RangeOutsideFile,
    Storage,
    file_headers,
    get_storage,
    media_base,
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
COMMONS_MAX_DECODED = 25_000_000
INDEX_SECONDS = 60.0

_index_read: tuple[Storage, float, bytes | None] | None = None


def _file_response(file: Path, key: str, cache_control: str) -> FileResponse:
    headers = file_headers(key, cache_control)
    return FileResponse(file, media_type=headers.pop("Content-Type"), headers=headers)


def _opened_by_sign_link(store: Store, state: AuthState, key: str, view: str | None) -> bool:
    """Whether ``view``, from the page of a valid sign link, opens a photo of that link's dive."""
    dive = signing.dive_of_photo_pass(store, state, view) if view else None
    base = media_base(key)
    if dive is None or base in store.media_hidden:
        return False
    return any(media_base(m.key) == base for m in dive.media if m.public)


@router.get("/media/repo/{path:path}", include_in_schema=False)
async def serve_repo_file(
    path: str,
    store: StoreDep,
    state: StateDep,
    owner: OptionalOwnerDep,
    view: str | None = None,
) -> Response:
    """A publishable file straight from the data repository: sketches, and photos in use."""
    file = store.public_file(path)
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


def commons_variant(key: str, original: Path, variant: str) -> Path | None:
    """The cached WebP ``variant`` of a commons photo, rendered on first request.

    Every variant of the photo is written at once to ``STATE_DIR/variants/<sha1(key)>-<name>.webp``
    with the time stamp of the original it was made from, and rendered again when that differs.
    An empty file stands for a variant the photo does not have, so asking again costs nothing.
    """
    folder = Path(get_settings().STATE_DIR) / "variants"
    stem = hashlib.sha1(key.encode()).hexdigest()
    target = folder / f"{stem}-{variant}.webp"
    stamp = original.stat().st_mtime_ns
    if not (target.is_file() and target.stat().st_mtime_ns == stamp):
        rendered = {variant: b""}
        data = original.read_bytes()
        try:
            processed = process_image(
                data, square=variant == "avatar", max_decoded=COMMONS_MAX_DECODED
            )
            rendered |= processed.variants
        except MemoryError:
            raise
        except Exception:
            logger.warning("commons photo %s could not be rendered", key, exc_info=True)
        folder.mkdir(parents=True, exist_ok=True)
        for name, blob in rendered.items():
            fresh = folder / f".{stem}-{name}.tmp"
            fresh.write_bytes(blob)
            os.utime(fresh, ns=(stamp, stamp))
            fresh.replace(folder / f"{stem}-{name}.webp")
    return target if target.stat().st_size else None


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
    if store.commons is None:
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
    render = partial(commons_variant, COMMONS_PREFIX + relative, original, wanted.group("variant"))
    try:
        cached = await run_photo_job(render)
    except OSError as exc:
        raise HTTPException(status_code=404) from exc
    if cached is None:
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
    if key.startswith(("/", "..")) or "\0" in key or posixpath.normpath(key) != key:
        raise HTTPException(status_code=404)
    tile = key.startswith(TILES_PREFIX)
    public = tile or store.media_public.get(media_base(key), False)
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
