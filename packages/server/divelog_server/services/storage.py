import asyncio
import mimetypes
import shutil
from collections.abc import AsyncIterator
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import IO, Any, Protocol
from urllib.parse import quote

from divelog_server.core.config import get_settings

CHUNK_BYTES = 256 * 1024

type Content = bytes | IO[bytes]


@dataclass
class StoredRange:
    """A stretch of a stored file, read in chunks as it is sent; ``total`` is the file's size."""

    start: int
    length: int
    total: int
    chunks: AsyncIterator[bytes]


class RangeOutsideFile(ValueError):
    """A byte range that starts at or after the end of the file, which is ``total`` long."""

    def __init__(self, total: int) -> None:
        super().__init__(f"the file has {total} bytes")
        self.total = total


class Storage(Protocol):
    async def put(self, key: str, data: Content, content_type: str) -> None:
        """Store ``data``; an open file is read from its start and never held in memory whole."""
        ...

    async def get(self, key: str) -> bytes | None: ...
    async def open_range(
        self, key: str, start: int | None, end: int | None
    ) -> StoredRange | None: ...
    async def delete(self, key: str) -> None: ...
    def local_path(self, key: str) -> Path | None: ...


class LocalStorage:
    """Files under MEDIA_ROOT — the development backend."""

    def __init__(self, root: str) -> None:
        self.root = Path(root)

    def _path(self, key: str) -> Path:
        path = (self.root / key).resolve()
        if self.root.resolve() not in path.parents:
            raise ValueError("key escapes media root")
        return path

    async def put(self, key: str, data: Content, content_type: str) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        await asyncio.to_thread(self._write, path, data)

    @staticmethod
    def _write(path: Path, data: Content) -> None:
        if isinstance(data, bytes):
            path.write_bytes(data)
            return
        data.seek(0)
        with path.open("wb") as file:
            shutil.copyfileobj(data, file, CHUNK_BYTES)

    async def get(self, key: str) -> bytes | None:
        path = self._path(key)
        if not path.is_file():
            return None
        return await asyncio.to_thread(path.read_bytes)

    async def open_range(self, key: str, start: int | None, end: int | None) -> StoredRange | None:
        """Always None: a file here has a :meth:`local_path`, from which any range is served."""
        return None

    async def delete(self, key: str) -> None:
        path = self._path(key)
        if path.is_file():
            path.unlink()

    def local_path(self, key: str) -> Path | None:
        path = self._path(key)
        return path if path.is_file() else None


class S3Storage:
    """Hetzner Object Storage (or any S3) — the production backend."""

    def __init__(self) -> None:
        import boto3
        from botocore.config import Config as BotoConfig

        settings = get_settings()
        self.bucket = settings.S3_BUCKET
        self.client = boto3.client(
            "s3",
            endpoint_url=settings.S3_ENDPOINT,
            aws_access_key_id=settings.S3_ACCESS_KEY,
            aws_secret_access_key=settings.S3_SECRET_KEY,
            region_name=settings.S3_REGION,
            config=BotoConfig(signature_version="s3v4", s3={"addressing_style": "path"}),
        )

    async def put(self, key: str, data: Content, content_type: str) -> None:
        if not isinstance(data, bytes):
            data.seek(0)
        await asyncio.to_thread(
            partial(
                self.client.put_object,
                Bucket=self.bucket,
                Key=key,
                Body=data,
                ContentType=content_type,
            )
        )

    async def get(self, key: str) -> bytes | None:
        try:
            obj = await asyncio.to_thread(
                partial(self.client.get_object, Bucket=self.bucket, Key=key)
            )
        except self.client.exceptions.NoSuchKey:
            return None
        return await asyncio.to_thread(obj["Body"].read)

    async def open_range(self, key: str, start: int | None, end: int | None) -> StoredRange | None:
        """The bytes ``start`` up to and including ``end``, read from the bucket as they are sent.

        Without ``end`` the range runs to the end of the file, without ``start`` it is the last
        ``end`` bytes, and without both it is the whole file. None when there is no such file.

        Raises
        ------
        RangeOutsideFile
            The range starts after the end of the file.
        """
        wanted: dict[str, Any] = {"Bucket": self.bucket, "Key": key}
        if start is not None or end is not None:
            wanted["Range"] = f"bytes={'' if start is None else start}-{'' if end is None else end}"
        try:
            obj = await asyncio.to_thread(partial(self.client.get_object, **wanted))
        except self.client.exceptions.NoSuchKey:
            return None
        except self.client.exceptions.ClientError as exc:
            if exc.response.get("Error", {}).get("Code") != "InvalidRange":
                raise
            head = await asyncio.to_thread(
                partial(self.client.head_object, Bucket=self.bucket, Key=key)
            )
            raise RangeOutsideFile(int(head["ContentLength"])) from exc
        length = int(obj["ContentLength"])
        first, total = 0, length
        if "ContentRange" in obj:
            span, _, size = str(obj["ContentRange"]).removeprefix("bytes ").partition("/")
            first, total = int(span.partition("-")[0]), int(size)
        body = obj["Body"]

        async def chunks() -> AsyncIterator[bytes]:
            try:
                while data := await asyncio.to_thread(body.read, CHUNK_BYTES):
                    yield data
            finally:
                body.close()

        return StoredRange(first, length, total, chunks())

    async def delete(self, key: str) -> None:
        await asyncio.to_thread(partial(self.client.delete_object, Bucket=self.bucket, Key=key))

    def local_path(self, key: str) -> Path | None:
        return None


_storage: Storage | None = None


def get_storage() -> Storage:
    global _storage
    if _storage is None:
        settings = get_settings()
        _storage = (
            S3Storage() if settings.STORAGE_BACKEND == "s3" else LocalStorage(settings.MEDIA_ROOT)
        )
    return _storage


def reset_storage() -> None:
    global _storage
    _storage = None


def guess_content_type(key: str) -> str:
    """The type by extension from Python's own list, so every computer answers the same."""
    return FILE_TYPES.guess_type(key)[0] or DOWNLOAD_TYPE


DOWNLOAD_TYPE = "application/octet-stream"
FILE_TYPES = mimetypes.MimeTypes()
TILES_PREFIX = "tiles/"
INERT_CSP = (
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; "
    "base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
)
VIEWER_CSP = f"{INERT_CSP}; media-src 'self'; object-src 'self'"


def file_headers(key: str, cache_control: str) -> dict[str, str]:
    """The headers every file goes out with, whoever put it there: nothing in it can run.

    Images, videos and PDFs open in the browser, map tiles are read by the maps, and any other
    file is a download without a type of its own. The sandbox leaves out videos and PDFs,
    because browsers refuse to open their own viewer in one.

    Parameters
    ----------
    key
        The storage key or path; its extension decides the type.
    cache_control
        The ``Cache-Control`` of the response.
    """
    kind = guess_content_type(key)
    viewer = kind == "application/pdf" or kind.startswith("video/")
    headers = {
        "Content-Type": kind,
        "Cache-Control": cache_control,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": VIEWER_CSP if viewer else f"{INERT_CSP}; sandbox",
    }
    tile = key.startswith(TILES_PREFIX) and kind in ("application/json", DOWNLOAD_TYPE)
    if not (viewer or tile or kind.startswith("image/")):
        name = quote(key.rpartition("/")[2], safe="")
        headers["Content-Type"] = DOWNLOAD_TYPE
        headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{name}"
    return headers


REPO_PREFIX = "repo:"
COMMONS_PREFIX = "commons:"


def media_url(key: str) -> str:
    """URL for a storage key.

    ``repo:`` keys point into the log repository's public files, ``commons:`` keys into the
    site commons checkout; anything else is in the media storage.
    """
    if key.startswith(REPO_PREFIX):
        return f"/media/repo/{key[len(REPO_PREFIX) :]}"
    if key.startswith(COMMONS_PREFIX):
        return f"/media/commons/{key[len(COMMONS_PREFIX) :]}"
    return f"/media/{key}"


def variant_key(key: str, name: str) -> str:
    """``2026/09/abc.jpg`` + ``thumb`` → ``2026/09/abc-thumb.webp``."""
    base = key.rsplit(".", 1)[0] if "." in key.rsplit("/", 1)[-1] else key
    return f"{base}-{name}.webp"


VARIANT_NAMES = ("thumb", "w800", "w1600", "avatar")


def media_keys(key: str) -> list[str]:
    """The key of an original and those its variants have."""
    return [key, *(variant_key(key, name) for name in VARIANT_NAMES)]
