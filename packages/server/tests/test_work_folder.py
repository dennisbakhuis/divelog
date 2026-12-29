"""Uploads and working files stay on disk, in a folder of their own, and leave nothing behind."""

import asyncio
import errno
import io
import os
import subprocess
import sys
import tempfile
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio
from httpx import AsyncClient
from PIL import Image

from divelog_server import main
from divelog_server.core import work_folder as work_folder_module
from divelog_server.core.config import get_settings
from divelog_server.core.work_folder import DISK_TROUBLE, files_in_work_folder, work_folder
from divelog_server.services import images
from divelog_server.services.storage import LocalStorage

UPLOAD = "/api/v1/admin/dives/1/attachments"


def photo(size: tuple[int, int] = (900, 640), fmt: str = "JPEG", **params: Any) -> bytes:
    buf = io.BytesIO()
    Image.effect_noise(size, 60).convert("RGB").save(buf, fmt, **params)
    return buf.getvalue()


def folder() -> Path:
    return Path(get_settings().STATE_DIR) / "tmp"


def stored() -> list[Path]:
    return [path for path in Path(get_settings().MEDIA_ROOT).rglob("*") if path.is_file()]


@pytest_asyncio.fixture
async def running(owner_client: AsyncClient) -> AsyncIterator[AsyncClient]:
    """The owner's client, with the server started as it is in production."""
    async with main.lifespan(main.app):
        yield owner_client


async def send(client: AsyncClient, data: bytes, path: str = UPLOAD, name: str = "a.jpg") -> Any:
    return await client.post(path, files={"file": (name, data)})


async def test_the_running_server_keeps_temporary_files_in_the_state_folder(
    tmp_path: Path,
) -> None:
    before = tempfile.tempdir, os.environ.get("TMPDIR")
    async with main.lifespan(main.app):
        assert tempfile.gettempdir() == os.environ["TMPDIR"] == work_folder() == str(folder())
        assert folder().stat().st_mode & 0o777 == 0o700
        child = "import tempfile; print(tempfile.gettempdir())"
        ran = subprocess.run([sys.executable, "-c", child], capture_output=True, text=True)
        assert ran.stdout.strip() == str(folder())
    assert (tempfile.tempdir, os.environ.get("TMPDIR")) == before


def test_what_a_crash_left_goes_and_nothing_else(tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "keep").write_text("mine")
    left = folder() / "photo-old" / "deep"
    left.mkdir(parents=True)
    (left / "pixels").write_text("x")
    (left / "link").symlink_to(outside)
    (folder() / "file").write_text("x")
    (folder() / "link").symlink_to(outside)
    (folder() / "file link").symlink_to(outside / "keep")
    (folder().parent / "auth.json").write_text("{}")
    folder().chmod(0o755)
    with files_in_work_folder():
        assert list(folder().iterdir()) == []
        assert folder().stat().st_mode & 0o777 == 0o700
    assert (outside / "keep").read_text() == "mine"
    assert (folder().parent / "auth.json").exists()


def test_a_link_in_place_of_the_folder_is_not_followed(tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    outside.mkdir(mode=0o755)
    (outside / "keep").write_text("mine")
    folder().parent.mkdir(parents=True, exist_ok=True)
    folder().symlink_to(outside)
    with files_in_work_folder():
        assert folder().is_dir() and not folder().is_symlink()
    assert (outside / "keep").read_text() == "mine"
    assert outside.stat().st_mode & 0o777 == 0o755


def test_a_tool_without_a_state_folder_uses_the_one_of_the_system(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("STATE_DIR", str(tmp_path / "nowhere"))
    get_settings.cache_clear()
    assert work_folder() is None
    assert images.process_image(photo(fmt="WEBP")).variants
    assert not (tmp_path / "nowhere").exists()


@pytest.mark.parametrize(
    ("data", "status"),
    [
        (photo(), 201),
        (photo((1300, 1100), quality=100), 201),
        (photo(fmt="WEBP"), 201),
        (photo(fmt="WEBP")[:-900], 400),
        (photo((1300, 1100), "PNG")[:-9000], 400),
    ],
    ids=["small", "over a megabyte", "with a working copy", "cut off", "cut off while scaling"],
)
async def test_an_upload_leaves_no_working_files(
    running: AsyncClient, monkeypatch: pytest.MonkeyPatch, data: bytes, status: int
) -> None:
    used: list[str] = []
    real = images.TemporaryDirectory

    def recorded(**options: Any) -> Any:
        used.append(options["dir"])
        return real(**options)

    monkeypatch.setattr(images, "TemporaryDirectory", recorded)
    assert (await send(running, data)).status_code == status
    assert set(used) <= {str(folder())}
    assert list(folder().iterdir()) == []


async def test_a_cancelled_upload_leaves_nothing(
    running: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    begun = asyncio.Event()
    real = LocalStorage.put

    async def slow(self: LocalStorage, key: str, data: Any, mime: str) -> None:
        await real(self, key, data, mime)
        if key.endswith(".webp"):
            begun.set()
            await asyncio.sleep(10)

    monkeypatch.setattr(LocalStorage, "put", slow)
    sending = asyncio.create_task(send(running, photo()))
    await begun.wait()
    sending.cancel()
    with pytest.raises(asyncio.CancelledError):
        await sending
    assert stored() == [] and list(folder().iterdir()) == []


async def test_a_photo_is_stored_whole_or_not_at_all(
    running: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = Path.write_bytes

    def full(path: Path, data: bytes) -> int:
        if path.name.endswith("-w800.webp"):
            real(path, data[:10])
            raise OSError(errno.ENOSPC, "No space left on device")
        return real(path, data)

    monkeypatch.setattr(Path, "write_bytes", full)
    answer = await send(running, photo())
    assert (answer.status_code, answer.json()) == (507, {"detail": DISK_TROUBLE})
    assert stored() == []


@pytest.mark.parametrize("kind", ["small photo", "large file", "import"])
async def test_a_folder_that_cannot_be_written_is_named_as_the_reason(
    owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch, kind: str
) -> None:
    def refused(path: Path) -> None:
        raise PermissionError(errno.EACCES, "Permission denied", str(path))

    monkeypatch.setattr(work_folder_module, "_prepare", refused)
    data = photo() if kind == "small photo" else b"x" * 1_500_000
    path = "/api/v1/admin/import/subsurface" if kind == "import" else UPLOAD
    with files_in_work_folder():
        answer = await send(owner_client, data, path, "a.jpg" if "photo" in kind else "a.bin")
    assert (answer.status_code, answer.json()) == (507, {"detail": DISK_TROUBLE})
    assert stored() == []


def test_libvips_errors_name_a_full_disk(monkeypatch: pytest.MonkeyPatch) -> None:
    vips = images._vips()

    def full(*args: Any) -> None:
        raise vips.Error("unable to call jpegsave", f"system error: {os.strerror(errno.ENOSPC)}")

    monkeypatch.setattr(images, "_write_original", full)
    with pytest.raises(OSError, match="disk is full"):
        images.process_image(photo())


async def test_a_photo_without_room_now_is_not_called_too_large(
    running: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(images, "ROOM_WAITS", (0,))
    monkeypatch.setattr(images, "container_room", lambda: 10_000_000)
    answer = await send(running, photo())
    assert answer.status_code == 503
    assert answer.json()["detail"] == (
        "The server is short of memory right now. Try again in a minute, or make the photo smaller."
    )
    assert stored() == []
