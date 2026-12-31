"""Photos whose header or first bytes say less than reading them takes."""

import io
import struct
import subprocess
import sys
import zlib
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from divelog_server.services import images
from divelog_server.services.images import PhotoTooLarge, memory_needed, process_image

PASSES = ((0, 0, 8, 8), (4, 0, 8, 8), (0, 4, 4, 8), (2, 0, 4, 4))
PASSES += ((0, 2, 2, 4), (1, 0, 2, 2), (0, 1, 1, 2))
CHANNELS = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
START_OF_SCAN = b"\xff\xda"


def encoded(photo: Image.Image, fmt: str, **params: Any) -> bytes:
    buf = io.BytesIO()
    photo.save(buf, fmt, **params)
    return buf.getvalue()


def plain(size: tuple[int, int], colour: str = "navy") -> Image.Image:
    return Image.new("RGB", size, colour)


def chunk(name: bytes, content: bytes) -> bytes:
    check = zlib.crc32(name + content)
    return struct.pack(">I", len(content)) + name + content + struct.pack(">I", check)


def segment(marker: int, content: bytes) -> bytes:
    return bytes([0xFF, marker]) + struct.pack(">H", len(content) + 2) + content


def interlaced(size: tuple[int, int], depth: int, colour: int, extra: bytes = b"") -> bytes:
    """A black PNG in seven passes, which Pillow cannot write."""
    width, height = size
    packed = zlib.compressobj(9)
    lines = []
    for left, top, across, down in PASSES:
        pixels = (width - left + across - 1) // across
        line = bytes(1 + (pixels * depth * CHANNELS[colour] + 7) // 8)
        rows = (height - top + down - 1) // down
        lines.extend(packed.compress(line) for _ in range(rows))
    body = b"".join([*lines, packed.flush()])
    header = struct.pack(">IIBBBBB", width, height, depth, colour, 0, 0, 1)
    parts = chunk(b"IHDR", header) + extra + chunk(b"IDAT", body) + chunk(b"IEND", b"")
    return b"\x89PNG\r\n\x1a\n" + parts


def held(data: bytes) -> int:
    return images._header(data).held_bytes


@pytest.fixture
def undecoded(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fail when a photo is decoded after all."""

    def decoded(*args: Any, **kwargs: Any) -> None:
        raise AssertionError("the photo was decoded")

    monkeypatch.setattr(images, "_processed", decoded)


@pytest.mark.usefixtures("undecoded")
@pytest.mark.parametrize(
    ("depth", "colour", "channels"),
    [(1, 0, 1), (1, 3, 3), (2, 3, 3), (4, 3, 3), (4, 0, 1), (16, 0, 2), (16, 2, 6), (16, 6, 8)],
)
def test_an_interlaced_png_counts_whole_bytes(depth: int, colour: int, channels: int) -> None:
    palette = chunk(b"PLTE", bytes(6)) if colour == 3 else b""
    data = interlaced((2700, 24000), depth, colour, palette)
    assert held(data) >= channels * 2700 * 24000
    with pytest.raises(PhotoTooLarge):
        process_image(data)


def scan_for_each_colour(width: int, height: int) -> tuple[bytes, bytes]:
    """The start and the scans of a grey JPEG that is not progressive, which Pillow cannot write."""
    model = encoded(plain((16, 16)), "JPEG", subsampling=0)
    tables, at = b"", 2
    while model[at + 1] != START_OF_SCAN[1]:
        end = at + 2 + int.from_bytes(model[at + 2 : at + 4])
        tables += model[at:end] if model[at + 1] in (0xDB, 0xC4) else b""
        at = end
    parts = bytes([1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0])
    frame = segment(0xC0, struct.pack(">BHHB", 8, height, width, 3) + parts)
    blocks = b"\x28\xa2\x8a" * (width * height // 64 // 4)
    scans = (segment(0xDA, bytes([1, part, 0, 0, 63, 0])) + blocks for part in (1, 2, 3))
    return b"\xff\xd8" + tables + frame, b"".join(scans) + b"\xff\xd9"


@pytest.mark.parametrize(
    "between",
    [b"\xff\xd0", b"\xff\xd7", b"\xff", b""],
    ids=["restart 0", "restart 7", "fill byte", "nothing"],
)
def test_the_scans_of_a_jpeg_are_found_behind_any_marker(between: bytes) -> None:
    """Whatever a reader lands on when it takes ``between`` for the start of a segment."""
    start, scans = scan_for_each_colour(3200, 2400)
    whole_scan = START_OF_SCAN + b"\0\x0c\x03\x03"
    for shift in range(len(whole_scan)):
        decoys = segment(0xEF, bytes(shift) + whole_scan * 10_000)
        decoys += segment(0xEF, whole_scan * 10_000)
        assert held(start + between + decoys + scans) >= 2 * 3 * 3200 * 2400


@pytest.mark.parametrize("profile", [0, 6000, 600_001])
def test_a_lossless_webp_is_found_behind_its_profile(profile: int) -> None:
    data = encoded(plain((3000, 2000)), "WEBP", lossless=True, icc_profile=bytes(profile))
    assert held(data) >= 3 * 3000 * 2000


def test_a_lossless_picture_in_an_animation_is_found() -> None:
    frames = [plain((3000, 2000), "red")]
    params = {"save_all": True, "append_images": frames, "icc_profile": bytes(6000)}
    assert held(encoded(plain((3000, 2000)), "WEBP", lossless=True, **params)) > 0
    assert held(encoded(plain((3000, 2000)), "WEBP", **params)) == 0


def in_jpeg(marker: int, start: bytes = b"") -> Callable[[int], bytes]:
    def written(size: int) -> bytes:
        photo = encoded(plain((900, 600)), "JPEG")
        full = segment(marker, start + bytes(65_000))
        return photo[:2] + full * (size // 65_000) + photo[2:]

    return written


def in_png(size: int) -> bytes:
    photo = encoded(plain((900, 600)), "PNG")
    return photo[:33] + chunk(b"prVt", bytes(size)) + photo[33:]


def in_webp(size: int) -> bytes:
    return encoded(plain((900, 600)), "WEBP", icc_profile=bytes(size))


def in_heic(name: str) -> Callable[[int], bytes]:
    return lambda size: encoded(plain((900, 600)), "HEIF", **{name: bytes(size)})


@pytest.mark.usefixtures("undecoded")
@pytest.mark.parametrize(
    "written",
    [
        in_jpeg(0xE1, b"http://ns.adobe.com/xap/1.0/\0"),
        in_jpeg(0xE2, b"ICC_PROFILE\0\1\1"),
        in_jpeg(0xFE),
        in_png,
        in_webp,
        in_heic("xmp"),
        in_heic("icc_profile"),
    ],
    ids=["jpeg xmp", "jpeg profile", "jpeg comment", "png", "webp", "heic xmp", "heic profile"],
)
def test_what_a_file_has_beside_its_picture_counts(written: Callable[[int], bytes]) -> None:
    small, larger = (memory_needed(images._header(written(size))) for size in (0, 2_000_000))
    assert larger - small >= 3 * 1_900_000
    with pytest.raises(PhotoTooLarge):
        images.image_format(written(12_000_000))
    with pytest.raises(PhotoTooLarge):
        process_image(written(12_000_000))


def test_packed_text_in_a_png_stays_small() -> None:
    photo = encoded(plain((900, 600)), "PNG")
    text = chunk(b"zTXt", b"k\0\0" + zlib.compress(bytes(1_000_000), 9))
    assert images.image_format(photo[:33] + text * 40 + photo[33:]) is None


def test_a_profile_of_megabytes_is_dropped() -> None:
    profile = bytes(1_500_000)
    data = encoded(plain((900, 600)), "JPEG", icc_profile=profile)
    processed = process_image(data)
    assert len(processed.original) < 100_000
    assert all(len(blob) < 100_000 for blob in processed.variants.values())


@pytest.mark.parametrize("size", [(5000, 1), (4001, 3), (1, 5000), (3, 4001)])
@pytest.mark.parametrize("fmt", ["JPEG", "PNG"])
def test_a_photo_of_a_few_pixels_high_is_read(size: tuple[int, int], fmt: str) -> None:
    processed = process_image(encoded(plain(size), fmt))
    assert max(processed.width, processed.height) == 3200
    assert min(processed.width, processed.height) >= 1


@pytest.mark.skipif(sys.platform != "linux", reason="limits the memory of a process")
def test_a_photo_that_takes_more_than_estimated_fails_alone(tmp_path: Path) -> None:
    (tmp_path / "photo.png").write_bytes(interlaced((2700, 24000), 16, 6))
    script = """
import sys
from pathlib import Path
from divelog_server.services import images
images.memory_needed = lambda photo: 0
images.container_room = lambda: 60_000_000
try:
    images.process_image(images.mapped_file(Path(sys.argv[1])))
except images.PhotoTooLarge:
    print("refused")
"""
    command = [sys.executable, "-c", script, str(tmp_path / "photo.png")]
    ran = subprocess.run(command, capture_output=True, text=True, check=True)
    assert ran.stdout.strip() == "refused"
