import asyncio
import io
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from PIL import Image, ImageOps
from PIL.PngImagePlugin import PngInfo
from pillow_heif import register_heif_opener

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
MAX_PIXELS = 50_000_000
SHRINKABLE_MODES = ("RGB", "RGBA", "L", "CMYK")

_photo_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="photo")


class PhotoTooLarge(ValueError):
    """A photo with more pixels than the server can hold in memory."""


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


def _open_photo(data: bytes, max_decoded: int) -> Image.Image:
    """Open a photo without decoding it, refusing one that is too large to decode.

    A large JPEG is set to decode at a half, a quarter or an eighth of its size when that is
    still at least ``ORIGINAL_MAX``; ``max_decoded`` counts the pixels that are left to decode.
    """
    try:
        image: Image.Image = Image.open(io.BytesIO(data))
    except Image.DecompressionBombError as exc:
        raise PhotoTooLarge("The photo has too many pixels") from exc
    pixels = image.width * image.height
    factor = max(image.size) // ORIGINAL_MAX
    if factor > 1:
        image.draft(None, (image.width // factor, image.height // factor))
    if pixels > MAX_PIXELS or image.width * image.height > max_decoded:
        image.close()
        raise PhotoTooLarge(f"The photo has too many pixels: {pixels / 1_000_000:.0f} megapixels")
    return image


def process_image(
    data: bytes, *, square: bool = False, max_decoded: int = MAX_PIXELS
) -> ProcessedImage:
    """Strip metadata, cap the original and render the WebP variants.

    EXIF orientation is applied before the metadata is dropped, and the date the
    photo was taken is the only field kept — GPS and camera details never reach
    the public site. The colour profile stays with the original and every variant
    (a CMYK one is dropped with the conversion to RGB). ``square`` adds the
    centre-cropped avatar size.

    Raises
    ------
    PhotoTooLarge
        The photo has more than ``MAX_PIXELS`` pixels, or more than ``max_decoded`` would have
        to be decoded.
    """
    with _open_photo(data, max_decoded) as raw:
        taken_at = _taken_at(raw)
        icc = raw.info.get("icc_profile") if raw.mode != "CMYK" else None
        if raw.mode in SHRINKABLE_MODES and max(raw.size) > ORIGINAL_MAX:
            raw.thumbnail((ORIGINAL_MAX, ORIGINAL_MAX), Image.Resampling.LANCZOS)
        image = ImageOps.exif_transpose(raw) or raw
        image.load()
        has_alpha = image.mode in ("RGBA", "LA", "P")
        image = image.convert("RGBA" if has_alpha else "RGB")
        image.info = {}

    if max(image.size) > ORIGINAL_MAX:
        image.thumbnail((ORIGINAL_MAX, ORIGINAL_MAX), Image.Resampling.LANCZOS)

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
        variant = image.copy()
        variant.thumbnail((width, width * 4), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        variant.save(buf, format="WEBP", quality=82, method=4, icc_profile=icc)
        variants[name] = buf.getvalue()
    if square:
        for name, size in SQUARE_VARIANTS.items():
            fitted = ImageOps.fit(image, (size, size), Image.Resampling.LANCZOS)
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
