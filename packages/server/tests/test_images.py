"""Photo processing: HEIC input, colour profiles, the date taken and format detection."""

import io
from datetime import UTC, datetime, timedelta, timezone

import pillow_heif
import pytest
from PIL import Image, ImageChops, ImageCms, ImageStat
from PIL.PngImagePlugin import PngInfo

from divelog_server.services import images
from divelog_server.services.heif_tiles import open_tiled
from divelog_server.services.images import (
    DATE_TIME,
    DATE_TIME_ORIGINAL,
    EXIF_IFD,
    OFFSET_TIME_ORIGINAL,
    image_format,
    process_image,
)
from tests.heic_boxes import mirror, rotation, with_boxes

TURN_BACK = {90: Image.Transpose.ROTATE_90, 180: Image.Transpose.ROTATE_180}
TURN_BACK[270] = Image.Transpose.ROTATE_270


def _encode(image: Image.Image, fmt: str, **params: object) -> bytes:
    buf = io.BytesIO()
    image.save(buf, format=fmt, **params)
    return buf.getvalue()


def _icc() -> bytes:
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB"))
    return bytes(profile.tobytes())


def test_a_heic_photo_is_read_and_converted() -> None:
    heic = _encode(Image.new("RGB", (1000, 750), (20, 90, 160)), "HEIF")
    assert heic[4:12] == b"ftypheic"
    assert image_format(heic) == "HEIF"
    processed = process_image(heic)
    assert processed.original_mime == "image/jpeg"
    assert (processed.width, processed.height) == (1000, 750)
    assert set(processed.variants) == {"thumb", "w800"}


def test_the_colour_profile_reaches_the_original_and_the_variants() -> None:
    icc = _icc()
    data = _encode(Image.new("RGB", (1000, 600), (200, 40, 40)), "JPEG", icc_profile=icc)
    processed = process_image(data, square=True)
    with Image.open(io.BytesIO(processed.original)) as original:
        assert original.info.get("icc_profile") == icc
    for name, blob in processed.variants.items():
        with Image.open(io.BytesIO(blob)) as variant:
            assert variant.info.get("icc_profile") == icc, name


def test_a_png_keeps_its_profile_too() -> None:
    icc = _icc()
    data = _encode(Image.new("RGBA", (300, 200), (0, 0, 0, 0)), "PNG", icc_profile=icc)
    processed = process_image(data)
    assert processed.original_mime == "image/png"
    with Image.open(io.BytesIO(processed.original)) as original:
        assert original.info.get("icc_profile") == icc


def _with_dates(**tags: str) -> bytes:
    image = Image.new("RGB", (64, 48))
    exif = image.getexif()
    if "modified" in tags:
        exif[DATE_TIME] = tags["modified"]
    sub = exif.get_ifd(EXIF_IFD)
    if "original" in tags:
        sub[DATE_TIME_ORIGINAL] = tags["original"]
    if "offset" in tags:
        sub[OFFSET_TIME_ORIGINAL] = tags["offset"]
    return _encode(image, "JPEG", exif=exif)


def test_the_date_taken_prefers_the_original_with_its_offset() -> None:
    data = _with_dates(
        modified="2026:10:25 18:00:00", original="2026:10:24 10:15:30", offset="+02:00"
    )
    taken = process_image(data).taken_at
    assert taken == datetime(2026, 10, 24, 10, 15, 30, tzinfo=timezone(timedelta(hours=2)))
    assert taken.astimezone(UTC).hour == 8


def test_the_date_taken_without_an_offset_is_the_wall_clock() -> None:
    data = _with_dates(modified="2026:10:25 18:00:00", original="2026:10:24 10:15:30")
    assert process_image(data).taken_at == datetime(2026, 10, 24, 10, 15, 30)


def test_the_date_taken_falls_back_to_the_modified_date() -> None:
    data = _with_dates(modified="2026:10:25 18:00:00")
    assert process_image(data).taken_at == datetime(2026, 10, 25, 18, 0, 0)


def test_the_format_comes_from_the_bytes() -> None:
    assert image_format(_encode(Image.new("RGB", (8, 8)), "JPEG")) == "JPEG"
    assert image_format(_encode(Image.new("RGB", (8, 8)), "WEBP")) == "WEBP"
    assert image_format(b"%PDF-1.7\n" + b"0" * 64) is None
    assert image_format(_encode(Image.new("RGB", (8, 8)), "BMP")) is None


SECRET = b"44.1234N"
PIECES = b"SECRETPLACE"


def _drawn(size: tuple[int, int] = (900, 640), mode: str = "RGB") -> Image.Image:
    noise = Image.effect_noise((90, 64), 80)
    drawn = Image.merge("RGB", (noise, noise.rotate(180), noise.transpose(0).resize(noise.size)))
    return drawn.resize(size, Image.Resampling.BICUBIC).convert(mode)


def _with_metadata(fmt: str) -> bytes:
    """A photo with a position, camera and text in every place ``fmt`` has for them."""
    exif = Image.Exif()
    exif[0x010F] = SECRET.decode()
    exif[DATE_TIME] = "2026:05:01 10:00:00"
    exif.get_ifd(0x8825)[29] = SECRET.decode()
    xmp = b"<x:xmpmeta xmlns:x='adobe:ns:meta/'>" + PIECES + b"</x:xmpmeta>"
    params: dict[str, object] = {"exif": exif}
    if fmt != "GIF":
        params["xmp"] = xmp
    if fmt in ("JPEG", "MPO", "GIF"):
        params["comment"] = PIECES
    if fmt == "PNG":
        text = PngInfo()
        text.add_text("Comment", PIECES.decode())
        text.add_itxt("XML:com.adobe.xmp", xmp.decode())
        params["pnginfo"] = text
        del params["xmp"]
    if fmt == "MPO":
        params |= {"save_all": True, "append_images": [_drawn((300, 200))]}
    return _encode(_drawn(), fmt, **params)


@pytest.mark.parametrize("fmt", ["JPEG", "MPO", "PNG", "WEBP", "HEIF", "GIF"])
@pytest.mark.parametrize("icc", [None, _icc()])
def test_nothing_but_the_picture_is_kept(fmt: str, icc: bytes | None) -> None:
    data = _with_metadata(fmt)
    if icc and fmt != "GIF":
        with Image.open(io.BytesIO(data)) as image:
            options = {"exif": image.getexif(), "icc_profile": icc}
            data = _encode(image, "JPEG" if fmt == "MPO" else fmt, **options)
    assert SECRET in data or PIECES in data
    processed = process_image(data, square=True)
    if fmt != "GIF":
        assert processed.taken_at == datetime(2026, 5, 1, 10)
    for name, blob in {"original": processed.original, **processed.variants}.items():
        for mark in (SECRET, PIECES, b"Exif", b"xmpmeta", b"MPF\0", b"libvips"):
            assert mark not in blob, (name, mark)
        with Image.open(io.BytesIO(blob)) as image:
            allowed = {"icc_profile", "jfif", "jfif_version", "jfif_unit", "jfif_density", "dpi"}
            allowed |= {"loop", "background", "timestamp", "duration"}
            assert set(image.info) <= allowed, name
            assert not image.getexif()


@pytest.mark.parametrize(
    "data",
    [
        _encode(Image.new("RGB", (8, 8)), "TIFF"),
        _encode(Image.new("RGB", (8, 8)), "BMP"),
        _encode(Image.new("RGB", (8, 8)), "PPM"),
        b"<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'></svg>",
        b"%PDF-1.4\n%%EOF",
        b"no photo",
        b"",
    ],
    ids=["tiff", "bmp", "ppm", "svg", "pdf", "text", "empty"],
)
def test_other_formats_are_refused(data: bytes) -> None:
    assert image_format(data) is None
    with pytest.raises(OSError):
        process_image(data)


@pytest.mark.parametrize("fmt", ["PPM", "TIFF", "GIF"])
def test_libvips_opens_no_other_formats_itself(fmt: str) -> None:
    vips = images._vips()
    with pytest.raises(vips.Error):
        vips.Image.new_from_buffer(_encode(_drawn(), fmt), "").avg()


@pytest.mark.parametrize("kind", ["JPEG", "progressive", "PNG", "WEBP", "HEIF", "tiles", "GIF"])
@pytest.mark.parametrize("part", [0.02, 0.5, 0.9])
def test_a_photo_that_is_cut_off_is_refused(kind: str, part: float) -> None:
    params: dict[str, object] = {"progressive": True} if kind == "progressive" else {}
    if kind == "tiles":
        params = {"tile_size": 256}
    fmt = {"progressive": "JPEG", "tiles": "HEIF"}.get(kind, kind)
    whole = _encode(_drawn(), fmt, **params)
    with pytest.raises((OSError, ValueError, SyntaxError)):
        process_image(whole[: int(part * len(whole))])


@pytest.mark.parametrize(
    ("fmt", "mode", "mime"),
    [
        ("JPEG", "L", "image/jpeg"),
        ("JPEG", "CMYK", "image/jpeg"),
        ("PNG", "L", "image/jpeg"),
        ("PNG", "1", "image/jpeg"),
        ("PNG", "P", "image/png"),
        ("PNG", "LA", "image/png"),
        ("PNG", "RGBA", "image/png"),
        ("WEBP", "RGBA", "image/png"),
        ("HEIF", "RGBA", "image/png"),
        ("HEIF", "L", "image/jpeg"),
        ("GIF", "P", "image/png"),
    ],
)
def test_every_kind_of_pixel_keeps_its_colours(fmt: str, mode: str, mime: str) -> None:
    drawn = _drawn(mode=mode)
    if mode in ("RGBA", "LA"):
        drawn.putalpha(Image.linear_gradient("L").resize(drawn.size).point(lambda v: 128 + v // 2))
    data = _encode(drawn, fmt, **({"quality": 95} if fmt != "PNG" else {}))
    with Image.open(io.BytesIO(data)) as raw:
        wanted = raw.convert("RGBA" if mime == "image/png" else "RGB")
    processed = process_image(data)
    assert processed.original_mime == mime
    with Image.open(io.BytesIO(processed.original)) as ours:
        assert ours.mode == wanted.mode
        apart = ImageChops.difference(ours, wanted)
    assert max(ImageStat.Stat(apart).mean) < 5


@pytest.mark.parametrize("mode", ["RGB", "L"])
def test_a_png_with_one_clear_colour_is_a_jpeg(mode: str) -> None:
    clear = (0, 0, 0) if mode == "RGB" else 0
    data = _encode(_drawn(mode=mode), "PNG", transparency=clear)
    assert process_image(data).original_mime == "image/jpeg"


def test_a_png_of_16_bits_is_scaled_to_8() -> None:
    grey = Image.new("I;16", (400, 300), 0x8000)
    with Image.open(io.BytesIO(process_image(_encode(grey, "PNG")).original)) as ours:
        assert all(126 <= low <= high <= 130 for low, high in ours.getextrema())


@pytest.mark.parametrize("fmt", ["GIF", "WEBP", "PNG"])
def test_an_animation_gives_its_first_picture(fmt: str) -> None:
    first, second = Image.new("RGB", (300, 200), "red"), Image.new("RGB", (300, 200), "blue")
    processed = process_image(_encode(first, fmt, save_all=True, append_images=[second]))
    assert (processed.width, processed.height) == (300, 200)
    with Image.open(io.BytesIO(processed.original)) as ours:
        red, _, blue = ours.convert("RGB").getpixel((150, 100))
    assert red > 240 and blue < 15


@pytest.mark.parametrize("size", [(900, 640), (512, 512), (1000, 257)])
@pytest.mark.parametrize("turn", [1, 3, 6, 8])
def test_a_heic_read_by_tiles_is_the_same_picture(size: tuple[int, int], turn: int) -> None:
    exif = Image.Exif()
    exif[0x0112] = turn
    data = _encode(_drawn(size), "HEIF", tile_size=256, exif=exif)
    whole = pillow_heif.open_heif(data)
    pixels = whole.to_pillow().convert("RGB")
    with open_tiled(data) as tiled:
        assert tiled is not None and tiled.size == pixels.size
        height = pixels.height
        parts = [tiled.rows(top, min(top + 50, height)) for top in range(0, height, 50)]
    assert b"".join(parts) == pixels.tobytes()


@pytest.mark.parametrize("mirrored", [None, 0, 1])
@pytest.mark.parametrize("quarters", [0, 1, 2, 3])
@pytest.mark.parametrize("size", [(900, 640), (610, 310), (512, 512)])
def test_a_heic_that_its_own_boxes_turn_is_read_upright(
    size: tuple[int, int], quarters: int, mirrored: int | None
) -> None:
    drawn = _drawn(size)
    turns = [rotation(quarters)] + ([] if mirrored is None else [mirror(mirrored)])
    data = with_boxes(_encode(drawn, "HEIF", tile_size=256, quality=95), *turns)
    wanted = drawn if not quarters else drawn.transpose(TURN_BACK[90 * quarters])
    if mirrored is not None:
        flips = Image.Transpose.FLIP_TOP_BOTTOM, Image.Transpose.FLIP_LEFT_RIGHT
        wanted = wanted.transpose(flips[mirrored])
    with open_tiled(data) as tiled:
        assert tiled is not None and tiled.size == wanted.size
    with Image.open(io.BytesIO(process_image(data).original)) as ours:
        assert ours.size == wanted.size
        assert max(ImageStat.Stat(ImageChops.difference(ours, wanted)).mean) < 10


def test_a_heic_of_one_tile_is_not_read_by_tiles() -> None:
    with open_tiled(_encode(_drawn(), "HEIF")) as tiled:
        assert tiled is None


def test_the_sizes_are_the_same_for_every_format() -> None:
    for fmt in ("JPEG", "PNG", "WEBP", "HEIF"):
        processed = process_image(_encode(_drawn((3600, 1200)), fmt), square=True)
        assert (processed.width, processed.height) == (3200, 1067), fmt
        sizes = {}
        for name, blob in processed.variants.items():
            with Image.open(io.BytesIO(blob)) as variant:
                sizes[name] = variant.size
        assert sizes == {
            "thumb": (480, 160),
            "w800": (800, 267),
            "w1600": (1600, 534),
            "avatar": (256, 256),
        }
    small = process_image(_encode(_drawn((100, 3000)), "PNG"))
    with Image.open(io.BytesIO(small.variants["thumb"])) as thumb:
        assert thumb.size == (64, 1920)
