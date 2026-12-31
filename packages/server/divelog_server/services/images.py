import asyncio
import io
import logging
import mmap
import os
import re
import struct
import threading
import time
import zlib
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from datetime import datetime
from functools import cache
from itertools import chain
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import IO, Any

import pillow_heif
from PIL import Image, ImageOps, PngImagePlugin
from PIL.PngImagePlugin import PngInfo
from pillow_heif import register_heif_opener

from divelog_server.core.config import get_settings
from divelog_server.core.memory import (
    container_room,
    keep_little_freed_memory,
    no_more_data_than,
    return_freed_memory,
)
from divelog_server.core.work_folder import DiskTrouble, says_disk_trouble, work_folder
from divelog_server.services.heif_tiles import heif_metadata_bytes, open_tiled

register_heif_opener()
PngImagePlugin.MAX_TEXT_MEMORY = 2_000_000

type PhotoData = bytes | mmap.mmap
type Rows = Callable[[int, int], bytes]

IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/gif"}
IMAGE_FORMATS = {"JPEG", "MPO", "PNG", "WEBP", "HEIF", "GIF"}
EXIF_IFD = 0x8769
DATE_TIME = 306
DATE_TIME_ORIGINAL = 36867
OFFSET_TIME_ORIGINAL = 36881
VARIANT_WIDTHS = {"thumb": 480, "w800": 800, "w1600": 1600}
ORIENTATION = 0x0112
SQUARE_VARIANTS = {"avatar": 256}
ORIGINAL_MAX = 3200
SMALLER_ORIGINALS = (2800, 2400)
ORIGINAL_QUALITY = 90
WORKING_QUALITY = 98
VARIANT_QUALITY = 82
SQUARE_QUALITY = 85
WEBP_EFFORT = 1
ROWS_AT_ONCE = 64
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
PNG_DEPTH_AT = 24
PNG_COLOUR_AT = 25
PNG_BANDS = {0: 2, 2: 4, 3: 4, 4: 2, 6: 4}
PNG_PICTURE = (b"IHDR", b"PLTE", b"IDAT", b"IEND", b"fdAT")
WEBP_PICTURE = (b"VP8 ", b"VP8L", b"VP8X", b"ALPH", b"ANMF")
PNG_RGB = 2
PNG_RGBA = 6
ALPHA_MODES = ("RGBA", "LA", "PA", "P")
TURNS = {
    2: ("d0", True),
    3: ("d180", False),
    4: ("d180", True),
    5: ("d90", True),
    6: ("d90", False),
    7: ("d270", True),
    8: ("d270", False),
}
SIDEWAYS = (5, 6, 7, 8)
SPARE_DETAIL = 1.25
LOADERS = ("Jpeg", "Png", "Webp")
START_OF_FRAME = 0xC0
RESTARTS = range(0xD0, 0xD9)
END_OF_IMAGE = 0xD9
START_OF_SCAN = 0xDA
APPLICATION_DATA = range(0xE0, 0xF0)
COMMENT = 0xFE
AFTER_SCAN = re.compile(rb"\xff[^\x00\xff\xd0-\xd7]")
LOSSLESS_PICTURE = re.compile(rb"VP8L.{4}\x2f", re.DOTALL)
WORKING_BANDS = 5
LIBRARY_BYTES = 12_000_000
RESERVED_BYTES = 10_000_000
ROOM_WAITS = (0.0, 1.0, 1.5)
COPY_ROWS = 900
ORIGINAL_ROWS = 1950
VARIANT_ROWS = 1500
VARIANT_BYTES = 6
SEE_THROUGH_VARIANT_BYTES = 25
WEBP_DECODER_BYTES = 20_000_000
COEFFICIENT_BYTES = 2.1
HEIF_BYTES = 5.5
GIF_BYTES = 6
LOSSLESS_BYTES = 4
METADATA_COPIES = 4
VISITOR_JOBS = 64
OUT_OF_MEMORY = ("out of memory", "Insufficient memory")
LARGEST_METADATA = 8_000_000
LARGEST_PROFILE = 1_000_000
TOO_LARGE = "This photo is too large for the server: save it as JPEG, or make it smaller."
NO_ROOM = (
    "The server is short of memory right now. Try again in a minute, or make the photo smaller."
)

logger = logging.getLogger(__name__)
_libraries_in_use = threading.Event()
_photo_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="photo")
_visitor_queue = ThreadPoolExecutor(max_workers=1, thread_name_prefix="photo-queue")
_visitors_waiting = 0


class PhotoTooLarge(ValueError):
    """A photo with more pixels than the server can hold in memory."""


class PhotoQueueFull(MemoryError):
    """So many photos wait for visitors that another one is not taken on."""


class NoRoomForPhoto(MemoryError):
    """A photo that the server can process, but not beside what is in memory now."""


keep_little_freed_memory()


@cache
def _vips() -> Any:
    """libvips, loaded at the first photo, that reads nothing but JPEG, PNG and WebP."""
    import pyvips

    logging.getLogger("pyvips").setLevel(logging.WARNING)
    pyvips.concurrency_set(1)
    pyvips.cache_set_max(0)
    pyvips.operation_block_set("VipsForeignLoad", True)
    for loader in LOADERS:
        pyvips.operation_block_set(f"VipsForeignLoad{loader}Source", False)
    return pyvips


async def run_photo_job[T](job: Callable[[], T]) -> T:
    """Run ``job`` off the event loop, one at a time: a decoded photo fills much of the memory."""
    return await asyncio.get_running_loop().run_in_executor(_photo_worker, job)


async def run_visitor_photo_job[T](job: Callable[[], T]) -> T:
    """:func:`run_photo_job` for a job that anybody can ask for.

    One of them at a time goes to the photo thread, so an upload waits for one at most.

    Raises
    ------
    PhotoQueueFull
        ``VISITOR_JOBS`` of them are waiting already.
    """
    global _visitors_waiting
    if _visitors_waiting >= VISITOR_JOBS:
        raise PhotoQueueFull
    _visitors_waiting += 1
    try:
        return await asyncio.get_running_loop().run_in_executor(
            _visitor_queue, lambda: _photo_worker.submit(job).result()
        )
    finally:
        _visitors_waiting -= 1


@dataclass
class ProcessedImage:
    original: bytes
    original_mime: str
    width: int
    height: int
    taken_at: datetime | None
    variants: dict[str, bytes] = field(default_factory=dict)


def mapped(file: IO[bytes]) -> PhotoData:
    """The content of a file on disk without holding it in memory; it stays valid when closed."""
    file.flush()
    if not os.fstat(file.fileno()).st_size:
        return b""
    return mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ)


def mapped_file(path: Path) -> PhotoData:
    """The content of the file at ``path``, as :func:`mapped` gives it."""
    with path.open("rb") as file:
        return mapped(file)


class _Reader(io.RawIOBase):
    """Mapped content as a file; unlike ``mmap`` itself it can be read past its end."""

    def __init__(self, data: mmap.mmap) -> None:
        self._data = data
        self._position = 0

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        start = {io.SEEK_SET: 0, io.SEEK_CUR: self._position, io.SEEK_END: len(self._data)}
        self._position = max(0, start[whence] + offset)
        return self._position

    def readinto(self, buffer: Any) -> int:
        part = self._data[self._position : self._position + len(buffer)]
        buffer[: len(part)] = part
        self._position += len(part)
        return len(part)


def _opened(data: PhotoData) -> Image.Image:
    """A photo as Pillow opens it, without decoding it.

    Raises
    ------
    PhotoTooLarge
        The file has so much beside its picture that reading that alone takes too much memory.
    """
    if _metadata_bytes(data) > LARGEST_METADATA:
        raise PhotoTooLarge(TOO_LARGE)
    file = io.BytesIO(data) if isinstance(data, bytes) else io.BufferedReader(_Reader(data))
    return Image.open(file, formats=sorted(IMAGE_FORMATS - {"MPO"}))


def image_format(data: PhotoData) -> str | None:
    """The format Pillow reads ``data`` as when it is one :func:`process_image` handles.

    The bytes decide, not the type the client declared: a JPEG sent as
    ``application/octet-stream`` is still a JPEG.

    Raises
    ------
    PhotoTooLarge
        ``data`` is a photo that cannot even be opened.
    """
    try:
        with _opened(data) as probe:
            found = probe.format
    except PhotoTooLarge:
        raise
    except Exception:
        return None
    return found if found in IMAGE_FORMATS else None


def _exif(image: Image.Image, data: PhotoData) -> Image.Exif:
    """The EXIF of an opened photo without decoding it, as Pillow does to look for it in a PNG.

    In a PNG it may stand after the pixels.
    """
    if image.format != "PNG" or "exif" in image.info:
        return image.getexif()
    position = len(PNG_SIGNATURE)
    while kind := data[position + 4 : position + 8]:
        length = int.from_bytes(data[position : position + 4])
        if kind == b"eXIf":
            image.info["exif"] = b"Exif\0\0" + data[position + 8 : position + 8 + length]
            break
        position += length + 12
    return Image.Image.getexif(image)


def _taken_at(exif: Image.Exif) -> datetime | None:
    """When the photo was taken: ``DateTimeOriginal`` with its offset, else ``DateTime``.

    The offset (``OffsetTimeOriginal``, e.g. ``+02:00``) makes the time zone-aware when the
    camera wrote one; without it the time is the camera's wall clock.
    """
    sub = exif.get_ifd(EXIF_IFD)
    original = sub.get(DATE_TIME_ORIGINAL)
    raw, offset = (
        (original, sub.get(OFFSET_TIME_ORIGINAL)) if original else (exif.get(DATE_TIME), None)
    )
    if not raw:
        return None
    text = str(raw).strip("\x00 ")
    try:
        taken = datetime.strptime(text, "%Y:%m:%d %H:%M:%S")
    except ValueError:
        return None
    if offset:
        try:
            return datetime.strptime(f"{text} {str(offset).strip()}", "%Y:%m:%d %H:%M:%S %z")
        except ValueError:
            return taken
    return taken


def without_metadata(data: bytes) -> bytes:
    """A photo in its own format with nothing but its pixels and colour profile.

    The position, the time and the camera are left out, and so is a second picture in the file.

    Raises
    ------
    OSError
        ``data`` is not a photo that can be written again.
    """
    with Image.open(io.BytesIO(data)) as image:
        kind = "JPEG" if image.format == "MPO" else image.format
        options: dict[str, Any] = {"exif": b"", "xmp": b"", "comment": b""}
        if image.info.get("icc_profile"):
            options["icc_profile"] = image.info["icc_profile"]
        turned = image.getexif().get(ORIENTATION, 1) != 1
        if kind == "JPEG":
            as_it_is = image.format == "JPEG" and not turned
            options["quality"] = "keep" if as_it_is else 95
        elif kind == "PNG":
            options["pnginfo"] = PngInfo()
        if getattr(image, "is_animated", False) and image.format != "MPO":
            options["save_all"] = True
        picture = (ImageOps.exif_transpose(image) or image) if turned else image
        out = io.BytesIO()
        try:
            picture.save(out, format=kind, **options)
        except (KeyError, ValueError) as exc:
            raise OSError(f"cannot write a photo of type {kind}") from exc
        return out.getvalue()


@dataclass(frozen=True)
class _Photo:
    """What the header of a photo says, and ``longest``, how long its original may be.

    ``alpha`` says that its original is a PNG, and ``see_through`` that something of it may be
    transparent. ``turn`` is its EXIF orientation, ``bands`` what a pixel takes on the way and
    ``held_bytes`` what its decoder holds until the last row, 0 for one that is read row by row.
    ``metadata_bytes`` is what the file has beside the picture.
    """

    format: str
    size: tuple[int, int]
    alpha: bool
    turn: int
    taken_at: datetime | None
    icc: bytes | None
    see_through: bool
    bands: int
    held_bytes: int
    metadata_bytes: int = 0
    longest: int = ORIGINAL_MAX

    @property
    def capped(self) -> tuple[int, int]:
        """The size of its original before turning."""
        scale = max(1.0, max(self.size) / self.longest)
        return max(1, round(self.size[0] / scale)), max(1, round(self.size[1] / scale))

    @property
    def by_way_of_disk(self) -> bool:
        """Whether each size is put in a file before it is encoded, to turn it or save memory."""
        return self.see_through or self.turn in TURNS

    def shrink(self, whole: int, wanted: int) -> int:
        """How much smaller than ``whole`` it may be decoded for a size of ``wanted``.

        That leaves some detail for the last step, except for an original that is smaller than
        usual to save memory.
        """
        spare = SPARE_DETAIL if self.longest == ORIGINAL_MAX else 1
        most = min(self.size)
        return next((s for s in (8, 4, 2) if whole / s >= spare * wanted and s <= most), 1)

    @property
    def upright(self) -> tuple[int, int]:
        """The size of its original."""
        return self.capped[::-1] if self.turn in SIDEWAYS else self.capped

    def variant_sizes(self) -> dict[str, tuple[int, int]]:
        """The sizes of the variants it has by name; none is larger than the original."""
        width, height = self.upright
        sizes = {}
        for name, wanted in VARIANT_WIDTHS.items():
            if width <= wanted and name != "thumb":
                continue
            factor = min(1.0, wanted / width, wanted * 4 / height)
            sizes[name] = max(1, round(width * factor)), max(1, round(height * factor))
        return sizes


def _jpeg_metadata_bytes(data: PhotoData) -> int:
    """The bytes in the application and comment segments of a JPEG, up to its end marker.

    Where the file is not plain segments the rest of it counts, since a decoder looks for the
    next one in its own way.
    """
    position, taken = 2, 0
    while position + 4 <= len(data):
        marker, length = data[position + 1], int.from_bytes(data[position + 2 : position + 4])
        plain = data[position] == 0xFF
        if plain and marker == 0xFF:
            position += 1
            continue
        if plain and marker == END_OF_IMAGE:
            break
        if not plain or marker < START_OF_FRAME or marker in RESTARTS or length < 2:
            return taken + len(data) - position
        if marker in APPLICATION_DATA or marker == COMMENT:
            taken += length
        position += 2 + length
        if marker == START_OF_SCAN:
            following = AFTER_SCAN.search(data, position)
            if following is None:
                break
            position = following.start()
    return taken


def _png_metadata_bytes(data: PhotoData) -> int:
    position, taken = len(PNG_SIGNATURE), 0
    while position + 8 <= len(data):
        length = int.from_bytes(data[position : position + 4])
        if data[position + 4 : position + 8] not in PNG_PICTURE:
            taken += min(length, len(data) - position)
        position += length + 12
    return taken


def _webp_metadata_bytes(data: PhotoData) -> int:
    position, taken = 12, 0
    while position + 8 <= len(data):
        length = int.from_bytes(data[position + 4 : position + 8], "little")
        if data[position : position + 4] not in WEBP_PICTURE:
            taken += min(length, len(data) - position)
        position += 8 + length + length % 2
    return taken


def _metadata_bytes(data: PhotoData) -> int:
    """The bytes of a file that are not picture: its readers hold several copies of them."""
    if data[:2] == b"\xff\xd8":
        return _jpeg_metadata_bytes(data)
    if data[: len(PNG_SIGNATURE)] == PNG_SIGNATURE:
        return _png_metadata_bytes(data)
    if data[8:12] == b"WEBP":
        return _webp_metadata_bytes(data)
    if data[4:8] == b"ftyp":
        return heif_metadata_bytes(data)
    return 0


def _jpeg_held_bytes(raw: Image.Image) -> int:
    """The coefficients of a JPEG that comes in several scans, in whole blocks."""
    layers = getattr(raw, "layer", [])
    across = max(each[1] for each in layers)
    down = max(each[2] for each in layers)
    blocks = -(-raw.width // (8 * across)) * -(-raw.height // (8 * down))
    samples = 64 * sum(each[1] * each[2] for each in layers)
    return int(COEFFICIENT_BYTES * blocks * samples)


def _heif_held_bytes(raw: Image.Image, data: PhotoData) -> int:
    """The file, with a tile and a row of them, or all of a photo that is not read by tiles."""
    with open_tiled(data) as tiled:
        if raw.mode == "RGB" and tiled is not None and tiled.size == raw.size:
            width, height = tiled.tile_size
            return len(data) + 3 * raw.width * height + int(HEIF_BYTES * width * height)
    return len(data) + int(HEIF_BYTES * raw.width * raw.height)


def _is_lossless(data: PhotoData) -> bool:
    """Whether a WebP file has a lossless picture anywhere, known by its name and first byte."""
    return LOSSLESS_PICTURE.search(data) is not None


def _held_bytes(raw: Image.Image, data: PhotoData) -> int:
    """What the decoder holds until the last row; a WebP photo adds its scaled size to that.

    libvips says itself whether it reads a JPEG or PNG row by row. A file in which it finds
    another photo than Pillow is refused: the estimate would be about the wrong one.
    """
    pixels = raw.width * raw.height
    if raw.format == "HEIF":
        return _heif_held_bytes(raw, data)
    if raw.format == "GIF":
        return len(data) + GIF_BYTES * pixels
    kind = "JPEG" if raw.format == "MPO" else str(raw.format)
    try:
        found = _open_loader(_vips().Source.new_from_memory(data), kind)
    except _vips().Error as exc:
        raise OSError(f"cannot read the photo: {exc}") from exc
    if (found.width, found.height) != raw.size:
        raise OSError("the photo has more than one size")
    if kind == "WEBP":
        return LOSSLESS_BYTES * pixels if _is_lossless(data) else 0
    if kind == "PNG":
        if not found.get_typeof("interlaced"):
            return 0
        bands, depth = PNG_BANDS[data[PNG_COLOUR_AT]], max(8, data[PNG_DEPTH_AT])
        return bands * depth // 8 * pixels
    return _jpeg_held_bytes(raw) if found.get("jpeg-multiscan") else 0


def _profile(raw: Image.Image) -> bytes | None:
    """The colour profile to keep; one of a megabyte is no profile, and every size has it."""
    icc = raw.info.get("icc_profile") if raw.mode != "CMYK" else None
    return icc if icc and len(icc) <= LARGEST_PROFILE else None


def _header(data: PhotoData) -> _Photo:
    """What a photo is, without decoding it."""
    try:
        raw = _opened(data)
    except Image.DecompressionBombError as exc:
        raise PhotoTooLarge(TOO_LARGE) from exc
    with raw:
        exif = _exif(raw, data)
        if raw.format not in IMAGE_FORMATS:
            raise OSError(f"cannot read a photo of type {raw.format}")
        return _Photo(
            format="JPEG" if raw.format == "MPO" else raw.format,
            size=raw.size,
            alpha=raw.mode in ALPHA_MODES,
            see_through=raw.mode in ("RGBA", "LA", "PA")
            or (raw.mode == "P" and "transparency" in raw.info),
            bands=3 if raw.mode not in ("CMYK", *ALPHA_MODES) else WORKING_BANDS,
            turn=exif.get(ORIENTATION, 1),
            taken_at=_taken_at(exif),
            icc=_profile(raw),
            held_bytes=_held_bytes(raw, data),
            metadata_bytes=_metadata_bytes(data),
        )


def _fitted_photo(data: PhotoData, *, wait: bool = True) -> _Photo:
    """What a photo is and how large its original can be.

    Raises
    ------
    PhotoTooLarge
        Processing the photo would take more than ``PHOTO_MEMORY_MB``.
    NoRoomForPhoto
        It would take more than the container has left.
    """
    photo = _header(data)
    limit = get_settings().PHOTO_MEMORY_MB * 1_000_000
    if photo.see_through and photo.format == "PNG" and not photo.held_bytes:
        opaque = replace(photo, see_through=False)
        if memory_needed(opaque) <= limit and _is_opaque(data, photo):
            photo = opaque
    choices = [replace(photo, longest=longest) for longest in (ORIGINAL_MAX, *SMALLER_ORIGINALS)]
    allowed = [choice for choice in choices if memory_needed(choice) <= limit]
    if not allowed:
        raise PhotoTooLarge(TOO_LARGE)
    return _with_room(allowed, ROOM_WAITS if wait else ROOM_WAITS[:1])


def _with_room(choices: list[_Photo], waits: Sequence[float]) -> _Photo:
    """The first of ``choices``, largest first, that fits in what the container has left.

    The largest one gets the seconds in ``waits``: another upload may be about to end, and the
    system counts memory a moment late.
    """
    loaded = LIBRARY_BYTES if _libraries_in_use.is_set() else 0
    for wait in waits:
        time.sleep(wait)
        return_freed_memory()
        room = container_room()
        fitting = [
            choice
            for choice in choices
            if room is None or memory_needed(choice) - loaded + RESERVED_BYTES <= room
        ]
        if fitting[:1] == choices[:1]:
            return choices[0]
    if fitting:
        return fitting[0]
    needed = memory_needed(choices[-1]) - loaded + RESERVED_BYTES
    logger.warning(
        "photo refused: it needs %d MB and the container has %d MB left",
        needed // 1_000_000,
        (room or 0) // 1_000_000,
    )
    raise NoRoomForPhoto(NO_ROOM)


def memory_needed(photo: _Photo) -> int:
    """About how many bytes processing a photo takes at its peak.

    The figures were measured on Linux with photos of 1 to 48 megapixels in every format. They
    count the libraries, which stay loaded after the first photo, and not the file: it is on
    disk, and so are the working copy and the pixels of a photo that is turned.
    """
    longest = max(photo.size)
    line = photo.bands * photo.size[0]
    by_rows = photo.format in ("JPEG", "PNG") and not photo.held_bytes
    shrinks = photo.format in ("JPEG", "HEIF", "GIF")
    copied = 0 if by_rows else photo.held_bytes + COPY_ROWS * line
    if photo.format == "WEBP":
        width, height = photo.capped
        times = 1 if photo.held_bytes else 2
        copied = photo.held_bytes + times * photo.bands * width * height + WEBP_DECODER_BYTES
    if photo.format == "HEIF":
        copied = photo.held_bytes + ORIGINAL_ROWS * line // photo.shrink(longest, photo.longest)
    original = ORIGINAL_ROWS * line // (photo.shrink(longest, photo.longest) if shrinks else 1)
    width, height = max(photo.variant_sizes().values(), default=(0, 0))
    scaled = VARIANT_ROWS * line // (photo.shrink(longest, max(width, height)) if shrinks else 1)
    encoder = (SEE_THROUGH_VARIANT_BYTES if photo.see_through else VARIANT_BYTES) * width * height
    variant = max(scaled, encoder) if photo.by_way_of_disk else scaled + encoder
    held = METADATA_COPIES * photo.metadata_bytes
    return LIBRARY_BYTES + held + int(max(copied, original, variant))


def _pixels(data: PhotoData, kind: str, photo: _Photo, **options: Any) -> Any:
    """The image in ``data`` as :func:`_loaded` gives it; ``data`` has to outlive it."""
    return _loaded(_vips().Source.new_from_memory(data), kind, photo, **options)


def _open_loader(source: Any, kind: str, **options: Any) -> Any:
    """A photo as libvips opens it, with nothing but its header read."""
    load = getattr(_vips().Image, f"{kind.lower()}load_source")
    return load(source, access="sequential", fail_on="truncated", **options)


def _loaded(source: Any, kind: str, photo: _Photo, **options: Any) -> Any:
    """A libvips image of a photo as 8-bit RGB, or RGBA with ``photo.alpha``, read row by row."""
    image = _open_loader(source, kind, **options)
    if image.format == "ushort":
        image = (image >> 8).cast("uchar")
    if image.interpretation == "cmyk":
        image = ((255 - image[0:3]) * (255 - image[3]) / 255).rint().cast("uchar")
    if image.bands < 3:
        image = image[0].bandjoin([image[0], image[0], *image.bandsplit()[1:]])
    if image.bands == 3 and photo.alpha:
        image = image.bandjoin(255)
    elif image.bands > 3 and not photo.alpha:
        image = image[0:3]
    return image.copy(interpretation="srgb")


def _scaled(image: Any, size: tuple[int, int]) -> Any:
    if (image.width, image.height) == size:
        return image
    alpha = image.bands == 4
    if alpha:
        image = image.premultiply().rint().cast("uchar")
    image = image.resize(size[0] / image.width, vscale=size[1] / image.height)
    if alpha:
        image = image.unpremultiply().rint().cast("uchar")
    return image


def _from_disk(image: Any, folder: Path) -> Any:
    """The image, worked out and put in a file in ``folder``.

    Its rows can then be read in any order, and what made it is no longer in memory. The system
    can take the memory of a file back.
    """
    path = folder / "pixels"
    image.rawsave(str(path), keep="none")
    pixels = mapped_file(path)
    path.unlink()
    return_freed_memory()
    stored = _vips().Image.new_from_memory(pixels, image.width, image.height, image.bands, "uchar")
    return stored.copy(interpretation="srgb")


def _turned(image: Any, turn: int) -> Any:
    if turn not in TURNS:
        return image
    angle, mirrored = TURNS[turn]
    image = image.rot(angle)
    return image.fliphor() if mirrored else image


def _is_opaque(data: PhotoData, photo: _Photo) -> bool:
    """Whether a photo with an alpha channel, as a screenshot often is, uses none of it."""
    try:
        return _pixels(data, photo.format, photo)[3].min() == 255
    except _vips().Error as exc:
        raise OSError(f"cannot read the photo: {exc}") from exc


def _with_profile_only(image: Any, icc: bytes | None) -> tuple[Any, str]:
    """The image with the colour profile ``icc`` and what a save may keep of its metadata."""
    if icc is None:
        return image, "none"
    image = image.copy()
    image.set_type(_vips().GValue.blob_type, "icc-profile-data", icc)
    return image, "icc"


def _write_original(image: Any, icc: bytes | None, path: Path) -> None:
    """Write a photo as JPEG, or as PNG when it has transparency.

    The JPEG is not progressive and has standard tables. It would be a tenth smaller otherwise,
    but the encoder holds six bytes per pixel for that.
    """
    image, keep = _with_profile_only(image, icc)
    if image.bands == 4:
        image.pngsave(str(path), compression=9, filter="all", keep=keep)
    else:
        image.jpegsave(str(path), Q=ORIGINAL_QUALITY, subsample_mode="on", keep=keep)


def _webp(image: Any, icc: bytes | None, quality: int) -> bytes:
    """The image as WebP.

    From an effort of 3 the encoder holds the whole result before it writes it, which takes up to
    three times the memory for a photo with much detail and saves about a twentieth of the file.
    """
    image, keep = _with_profile_only(image, icc)
    return image.webpsave_buffer(Q=quality, effort=WEBP_EFFORT, keep=keep)


@contextmanager
def _rows_of(data: PhotoData, photo: _Photo) -> Iterator[Rows]:
    """A function that gives the pixels of the rows ``first`` up to ``last`` of a GIF or HEIC.

    A HEIC photo is decoded a row of tiles at a time where it has them. One that has to be
    decoded whole is read where its decoder left it; a Pillow image would be a second copy.
    """
    mode, width = "RGBA" if photo.alpha else "RGB", photo.size[0]
    if photo.format == "GIF":
        with _opened(data) as raw:
            raw.load()
            yield lambda first, last: raw.crop((0, first, width, last)).convert(mode).tobytes()
        return
    with open_tiled(data) as tiled:
        if tiled is not None and not photo.alpha and tiled.size == photo.size:
            yield tiled.rows
            return
    file = pillow_heif.open_heif(data, convert_hdr_to_8bit=True)
    frame = file[file.primary_index]
    pixels, stride, layout = memoryview(frame.data), frame.stride, frame.mode

    def rows(first: int, last: int) -> bytes:
        part = bytes(pixels[first * stride : last * stride])
        size = (width, last - first)
        return Image.frombytes(layout, size, part, "raw", layout, stride, 1).convert(mode).tobytes()

    yield rows


def _reduced(rows: Rows, photo: _Photo, times: int) -> tuple[Rows, tuple[int, int]]:
    """The rows of a photo that is ``times`` smaller, each pixel the mean of a square, and its size.

    What libvips needs grows with the width of the photo.
    """
    (width, height), mode = photo.size, "RGBA" if photo.alpha else "RGB"

    def reduced(first: int, last: int) -> bytes:
        top, bottom = first * times, min(last * times, height)
        band = Image.frombytes(mode, (width, bottom - top), rows(top, bottom))
        return band.reduce(times).tobytes()

    return reduced, (-(-width // times), -(-height // times))


def _as_png(rows: Rows, size: tuple[int, int], bands: int) -> Iterator[bytes]:
    """The rows of a photo as a PNG file without compression, made while it is read."""

    def chunk(kind: bytes, body: bytes) -> bytes:
        checksum = zlib.crc32(body, zlib.crc32(kind))
        return b"".join((struct.pack(">I", len(body)), kind, body, struct.pack(">I", checksum)))

    height, stride = size[1], size[0] * bands
    colour = PNG_RGBA if bands == 4 else PNG_RGB
    yield PNG_SIGNATURE + chunk(b"IHDR", struct.pack(">IIBBBBB", *size, 8, colour, 0, 0, 0))
    packer = zlib.compressobj(0)
    for top in range(0, height, ROWS_AT_ONCE):
        pixels = memoryview(rows(top, min(top + ROWS_AT_ONCE, height)))
        lines = (pixels[at : at + stride] for at in range(0, len(pixels), stride))
        yield chunk(b"IDAT", packer.compress(b"".join(chain(*((b"\0", line) for line in lines)))))
    yield chunk(b"IDAT", packer.flush()) + chunk(b"IEND", b"")


class _Stream:
    """Chunks of a file that libvips reads from ``source`` while they are made."""

    def __init__(self, chunks: Iterator[bytes]) -> None:
        self._chunks = chunks
        self._waiting = memoryview(b"")
        self.failure: Exception | None = None
        self.source = _vips().SourceCustom()
        self.source.on_read(self._read)

    def _read(self, length: int) -> bytes:
        """The next bytes; an exception cannot pass through libvips, so it is kept."""
        if not self._waiting and self.failure is None:
            try:
                self._waiting = memoryview(next(self._chunks, b""))
            except Exception as exc:
                self.failure = exc
        part, self._waiting = self._waiting[:length], self._waiting[length:]
        return bytes(part)

    def close(self) -> None:
        """Let go of the photo: ``source`` and this object keep each other alive for a while."""
        self._chunks, self._waiting = iter(()), memoryview(b"")


def _write_working_copy(data: PhotoData, photo: _Photo, path: Path) -> None:
    """Write a photo that its decoder does not give row by row as a file that is read so.

    Every size is made from this copy, so what the decoder holds is never in memory beside
    another encoder. It is not turned yet, and at least as large as the original. As a JPEG it
    is of such a quality that it makes no visible difference; with transparency it is a PNG.
    """

    def write(image: Any) -> None:
        if photo.alpha:
            image.pngsave(str(path), compression=1, keep="none")
        else:
            image.jpegsave(str(path), Q=WORKING_QUALITY, subsample_mode="off", keep="none")

    if photo.format not in ("GIF", "HEIF"):
        scale = min(1.0, photo.longest / max(photo.size))
        options = {"scale": scale} if photo.format == "WEBP" else {}
        write(_pixels(data, photo.format, photo, **options))
        return
    with _rows_of(data, photo) as rows:
        shrink = photo.shrink(max(photo.size), photo.longest)
        rows, size = _reduced(rows, photo, shrink) if shrink > 1 else (rows, photo.size)
        stream = _Stream(_as_png(rows, size, 4 if photo.alpha else 3))
        try:
            write(_loaded(stream.source, "PNG", photo))
        except _vips().Error:
            if stream.failure is not None:
                raise stream.failure from None
            raise
        finally:
            stream.close()


def process_image(data: PhotoData, *, square: bool = False, wait: bool = True) -> ProcessedImage:
    """Strip metadata, cap the original and render the WebP variants.

    EXIF orientation is applied before the metadata is dropped, and the date the
    photo was taken is the only field kept — GPS and camera details never reach
    the public site. The colour profile stays with the original and every variant
    (a CMYK one is dropped with the conversion to RGB). ``square`` adds the
    centre-cropped avatar size.

    The photo is decoded again for each size and goes from the decoder to the encoder a few rows
    at a time. One with a decoder that cannot do so is made into a working copy first.

    A file can be made to take more than its header says. So that it costs that file and not the
    server, the process gets no more memory meanwhile than the container has left. Without
    ``wait`` a lack of room now is not given a few seconds to pass.

    Raises
    ------
    PhotoTooLarge
        Processing the photo would take more than ``PHOTO_MEMORY_MB``; it is not decoded.
    NoRoomForPhoto
        The same for what the container has left now.
    DiskTrouble
        The working files cannot be written.
    OSError
        The photo cannot be read.
    """
    try:
        photo = _fitted_photo(data, wait=wait)
        with no_more_data_than(container_room()):
            return _processed(data, photo, square)
    except NoRoomForPhoto:
        raise
    except MemoryError as exc:
        raise PhotoTooLarge(TOO_LARGE) from exc
    finally:
        _libraries_in_use.set()
        return_freed_memory()


def _processed(data: PhotoData, photo: _Photo, square: bool) -> ProcessedImage:
    with TemporaryDirectory(prefix="photo-", dir=work_folder()) as name:
        folder = Path(name)
        try:
            if photo.format in ("JPEG", "PNG") and not photo.held_bytes:
                return _render(data, photo.format, photo, square, folder)
            path = folder / "copy"
            _write_working_copy(data, photo, path)
            return_freed_memory()
            kind = "PNG" if photo.alpha else "JPEG"
            return _render(mapped_file(path), kind, photo, square, folder)
        except _vips().Error as exc:
            if says_disk_trouble(str(exc)):
                raise DiskTrouble from exc
            if any(words in str(exc) for words in OUT_OF_MEMORY):
                raise PhotoTooLarge(TOO_LARGE) from exc
            raise OSError(f"cannot read the photo: {exc}") from exc


def _render(
    data: PhotoData, kind: str, photo: _Photo, square: bool, folder: Path
) -> ProcessedImage:
    """Every size of a photo from ``data``, a JPEG or PNG that is read row by row each time.

    The original is made last, by way of a file in ``folder``: it is the largest result, and is
    then in memory beside nothing else.
    """
    whole = _pixels(data, kind, photo)
    whole_size: tuple[int, int] = whole.width, whole.height

    def decoded(wanted: int, of: int) -> Any:
        return_freed_memory()
        shrink = photo.shrink(of, wanted) if kind == "JPEG" else 1
        return _pixels(data, kind, photo, **({"shrink": shrink} if shrink > 1 else {}))

    def upright(size: tuple[int, int]) -> Any:
        stored = size[::-1] if photo.turn in SIDEWAYS else size
        image = _scaled(decoded(max(stored), max(whole_size)), stored)
        if photo.by_way_of_disk:
            image = _from_disk(image, folder)
        return _turned(image, photo.turn)

    def fitted(side: int) -> Any:
        image = decoded(side, min(whole_size))
        edge = min(image.width, image.height)
        left, top = (image.width - edge) // 2, (image.height - edge) // 2
        square = _scaled(image.crop(left, top, edge, edge), (side, side))
        return _turned(square.copy_memory(), photo.turn)

    variants = {
        name: _webp(upright(size), photo.icc, VARIANT_QUALITY)
        for name, size in photo.variant_sizes().items()
    }
    if square:
        for name, side in SQUARE_VARIANTS.items():
            variants[name] = _webp(fitted(side), photo.icc, SQUARE_QUALITY)
    path = folder / "original"
    _write_original(upright(photo.upright), photo.icc, path)
    return_freed_memory()

    return ProcessedImage(
        original=path.read_bytes(),
        original_mime="image/png" if photo.alpha else "image/jpeg",
        width=photo.upright[0],
        height=photo.upright[1],
        taken_at=photo.taken_at,
        variants=variants,
    )
