import asyncio
import ctypes
import io
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import pillow_heif
from PIL import Image, ImageOps, JpegImagePlugin
from PIL.PngImagePlugin import PngInfo
from pillow_heif import register_heif_opener

from divelog_server.core.config import get_settings

register_heif_opener()

IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/gif"}
IMAGE_FORMATS = {"JPEG", "MPO", "PNG", "WEBP", "HEIF", "GIF"}
EXIF_IFD = 0x8769
ORIENTATION = 274
DATE_TIME = 306
DATE_TIME_ORIGINAL = 36867
OFFSET_TIME_ORIGINAL = 36881
VARIANT_WIDTHS = {"thumb": 480, "w800": 800, "w1600": 1600}
SQUARE_VARIANTS = {"avatar": 256}
ORIGINAL_MAX = 3200
DRAFT_MIN = 2800
M_MMAP_THRESHOLD = -3
MMAP_THRESHOLD = 1024 * 1024
ROWS_AT_ONCE = 256
ALPHA_MODES = ("RGBA", "LA", "P")
ORIENTATION = 0x0112
ORIENTATIONS = {
    2: Image.Transpose.FLIP_LEFT_RIGHT,
    3: Image.Transpose.ROTATE_180,
    4: Image.Transpose.FLIP_TOP_BOTTOM,
    5: Image.Transpose.TRANSPOSE,
    6: Image.Transpose.ROTATE_270,
    7: Image.Transpose.TRANSVERSE,
    8: Image.Transpose.ROTATE_90,
}
WORKING_MEMORY = 25_000_000
RESULT_BYTES = 4
SOURCE_BYTES = {"JPEG": 5.0, "MPO": 5.0, "PNG": 5.0, "HEIF": 5.0}
SOURCE_BYTES_OTHER = 13.5
PNG_RESULT_BYTES = 13
TOO_LARGE = "This photo is too large for the server: save it as JPEG, or make it smaller."

_photo_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="photo")


class PhotoTooLarge(ValueError):
    """A photo with more pixels than the server can hold in memory."""


def _give_freed_pixels_back() -> None:
    """Have glibc take every block over ``MMAP_THRESHOLD`` from the system and return it after use.

    Left alone it raises that threshold to 32 MB after the first photo. The pixels of each photo
    then stay with the process, and the peak grows by as much as half after a few photos.
    """
    mallopt = getattr(ctypes.CDLL(None), "mallopt", None)
    if mallopt is not None:
        mallopt(M_MMAP_THRESHOLD, MMAP_THRESHOLD)


_give_freed_pixels_back()


async def run_photo_job[T](job: Callable[[], T]) -> T:
    """Run ``job`` off the event loop, one at a time: a decoded photo fills much of the memory."""
    return await asyncio.get_running_loop().run_in_executor(_photo_worker, job)


@dataclass
class ProcessedImage:
    original: bytes
    original_mime: str
    width: int
    height: int
    taken_at: datetime | None
    variants: dict[str, bytes] = field(default_factory=dict)


def image_format(data: bytes) -> str | None:
    """The format Pillow reads ``data`` as when it is one :func:`process_image` handles.

    The bytes decide, not the type the client declared: a JPEG sent as
    ``application/octet-stream`` is still a JPEG.
    """
    try:
        with Image.open(io.BytesIO(data)) as probe:
            found = probe.format
    except Exception:
        return None
    return found if found in IMAGE_FORMATS else None


def _taken_at(image: Image.Image) -> datetime | None:
    """When the photo was taken: ``DateTimeOriginal`` with its offset, else ``DateTime``.

    The offset (``OffsetTimeOriginal``, e.g. ``+02:00``) makes the time zone-aware when the
    camera wrote one; without it the time is the camera's wall clock.
    """
    exif = image.getexif()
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


def _open_photo(data: bytes) -> Image.Image:
    """Open a photo without decoding it, refusing one that takes too much memory to process.

    A large JPEG is set to decode at a half, a quarter or an eighth of its size when that keeps
    at least ``DRAFT_MIN`` pixels on its longest side. A smaller one that does not fit at its
    full size is decoded at half of it.
    """
    try:
        image: Image.Image = Image.open(io.BytesIO(data))
    except Image.DecompressionBombError as exc:
        raise PhotoTooLarge(TOO_LARGE) from exc
    scales = [1]
    if image.format in ("JPEG", "MPO"):
        largest = max(image.size) // DRAFT_MIN
        scales = [next((s for s in (8, 4, 2) if s <= largest), 1)]
        if scales == [1]:
            scales.append(2)
    limit = get_settings().PHOTO_MEMORY_MB * 1_000_000 - len(data)
    for scale in scales:
        size = max(1, image.width // scale), max(1, image.height // scale)
        if memory_needed(image, size) <= limit:
            if scale > 1:
                image.draft(None, size)
            return image
    image.close()
    raise PhotoTooLarge(TOO_LARGE)


def memory_needed(image: Image.Image, size: tuple[int, int]) -> int:
    """About how many bytes processing an opened photo takes at its peak, beside its file.

    The figures were measured on Linux with photos of 1 to 48 megapixels in every format. The
    peak is where the decoded photo is scaled to the result, except for two kinds: a
    progressive JPEG is first held whole as coefficients, whatever size it is decoded at, and
    a photo with transparency is written as a PNG.

    Parameters
    ----------
    image
        The photo, opened and not decoded.
    size
        The size to decode it at; for a JPEG that can be a part of its own.
    """
    decoded = size[0] * size[1]
    kept = min(1.0, ORIGINAL_MAX / max(size)) ** 2 * decoded
    peak = RESULT_BYTES * kept + SOURCE_BYTES.get(image.format or "", SOURCE_BYTES_OTHER) * decoded
    if image.info.get("progressive"):
        sampling = JpegImagePlugin.get_sampling(image)
        coefficients = {2: 3, 1: 4}.get(sampling, 6)
        peak = max(peak, coefficients * image.width * image.height + RESULT_BYTES * decoded)
    if image.mode in ALPHA_MODES:
        peak = max(peak, PNG_RESULT_BYTES * kept)
    return int(WORKING_MEMORY + peak)


def _rows_of(raw: Image.Image, data: bytes) -> tuple[Callable[[int, int], Image.Image], str]:
    """A function that gives rows ``first`` up to ``last`` of a photo, and the mode to keep.

    The pixels of a HEIF photo are read where its decoder left them; as a Pillow image they
    would be in memory twice.
    """
    if raw.format != "HEIF":
        raw.load()
        width = raw.width
        mode = "RGBA" if raw.mode in ALPHA_MODES else "RGB"
        return lambda first, last: raw.crop((0, first, width, last)).convert(mode), mode
    photo = pillow_heif.open_heif(data, convert_hdr_to_8bit=True)
    frame = photo[photo.primary_index]
    pixels, stride, layout, columns = memoryview(frame.data), frame.stride, frame.mode, raw.width
    mode = "RGBA" if layout in ("RGBA", "LA") else "RGB"

    def rows(first: int, last: int) -> Image.Image:
        part = bytes(pixels[first * stride : last * stride])
        size = (columns, last - first)
        return Image.frombytes(layout, size, part, "raw", layout, stride, 1).convert(mode)

    return rows, mode


def _capped(raw: Image.Image, data: bytes) -> Image.Image:
    """The photo as RGB or RGBA with at most ``ORIGINAL_MAX`` on its longest side.

    It is converted and scaled a few rows at a time, so beside the decoded photo there is only
    the result in memory.
    """
    rows, mode = _rows_of(raw, data)
    width, height = raw.size
    scale = max(1.0, max(width, height) / ORIGINAL_MAX)
    if scale == 1.0:
        size = width, height
    else:
        size = max(1, round(width / scale)), max(1, round(height / scale))
    result = Image.new(mode, size)
    step = height / size[1]
    margin = 3 * step + 1
    for top in range(0, size[1], ROWS_AT_ONCE):
        bottom = min(top + ROWS_AT_ONCE, size[1])
        first = max(0, int(top * step - margin))
        last = min(height, int(bottom * step + margin) + 1)
        box = (0, top * step - first, width, min(bottom * step, height) - first)
        part = rows(first, last).resize((size[0], bottom - top), Image.Resampling.LANCZOS, box=box)
        result.paste(part, (0, top))
    return result


def process_image(data: bytes, *, square: bool = False) -> ProcessedImage:
    """Strip metadata, cap the original and render the WebP variants.

    EXIF orientation is applied before the metadata is dropped, and the date the
    photo was taken is the only field kept — GPS and camera details never reach
    the public site. The colour profile stays with the original and every variant
    (a CMYK one is dropped with the conversion to RGB). ``square`` adds the
    centre-cropped avatar size.

    Raises
    ------
    PhotoTooLarge
        Processing the photo would take more than ``PHOTO_MEMORY_MB``; it is not decoded.
    """
    raw = _open_photo(data)
    try:
        taken_at = _taken_at(raw)
        icc = raw.info.get("icc_profile") if raw.mode != "CMYK" else None
        turn = ORIENTATIONS.get(raw.getexif().get(ORIENTATION, 1))
        image = _capped(raw, data)
    finally:
        raw.close()
    if turn is not None:
        image = image.transpose(turn)
    has_alpha = image.mode == "RGBA"

    original_buf = io.BytesIO()
    if has_alpha:
        image.save(original_buf, format="PNG", optimize=True, icc_profile=icc)
        original_mime = "image/png"
    else:
        image.save(
            original_buf,
            format="JPEG",
            quality=90,
            optimize=True,
            progressive=True,
            icc_profile=icc,
        )
        original_mime = "image/jpeg"

    variants: dict[str, bytes] = {}
    for name, width in VARIANT_WIDTHS.items():
        if image.width <= width and name != "thumb":
            continue
        factor = min(1.0, width / image.width, width * 4 / image.height)
        size = max(1, round(image.width * factor)), max(1, round(image.height * factor))
        variant = image.resize(size, Image.Resampling.LANCZOS, reducing_gap=2.0)
        buf = io.BytesIO()
        variant.save(buf, format="WEBP", quality=82, method=4, icc_profile=icc)
        variants[name] = buf.getvalue()
    if square:
        for name, side in SQUARE_VARIANTS.items():
            fitted = ImageOps.fit(image, (side, side), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            fitted.save(buf, format="WEBP", quality=85, method=4, icc_profile=icc)
            variants[name] = buf.getvalue()

    return ProcessedImage(
        original=original_buf.getvalue(),
        original_mime=original_mime,
        width=image.width,
        height=image.height,
        taken_at=taken_at,
        variants=variants,
    )
