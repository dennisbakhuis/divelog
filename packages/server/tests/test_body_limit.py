"""A request body is refused over the limit of its path, before it is read whole."""

import asyncio
from collections.abc import AsyncIterator

import pytest
from fastapi import HTTPException
from httpx import AsyncClient, Response

from divelog_server.api.v1 import admin
from divelog_server.core import body_limit
from divelog_server.core.body_limit import (
    OWNER_BODY_BYTES,
    PUBLIC_BODY_BYTES,
    over_upload_limit,
    owner_body_bytes,
)
from divelog_server.core.config import get_settings
from divelog_server.main import create_app
from divelog_server.store.models import MAX_STROKE_POINTS

CHUNK = 64 * 1024
JSON = {"content-type": "application/json"}
FORM = {"content-type": "multipart/form-data; boundary=x"}
SIGN = "/api/v1/dive/sign/nope"
UPLOAD = "/api/v1/admin/dives/1/attachments"
PUBLIC_POSTS = (SIGN, "/api/v1/auth/magic-link", "/api/v1/auth/verify")


class Body:
    """A body sent in chunks without a length, that counts what was taken from it."""

    def __init__(self, size: int, head: bytes = b"", tail: bytes = b"") -> None:
        self.parts = [head, *[b"x" * CHUNK] * (size // CHUNK), tail]
        self.taken = 0

    async def __aiter__(self) -> AsyncIterator[bytes]:
        for part in self.parts:
            self.taken += len(part)
            yield part


async def stream(client: AsyncClient, path: str, body: Body, headers: dict[str, str]) -> Response:
    return await client.post(path, content=body.__aiter__(), headers=headers)


@pytest.mark.parametrize("path", PUBLIC_POSTS)
async def test_a_large_public_body_is_refused_while_it_arrives(
    client: AsyncClient, path: str
) -> None:
    body = Body(20 * PUBLIC_BODY_BYTES)
    headers = {"content-type": "application/x-www-form-urlencoded"} if "verify" in path else JSON
    answer = await stream(client, path, body, headers)
    assert answer.status_code == 413
    assert answer.json() == {"detail": "Content Too Large"}
    assert body.taken <= PUBLIC_BODY_BYTES + CHUNK


async def test_a_large_declared_length_is_refused_unread(client: AsyncClient) -> None:
    body = Body(20 * PUBLIC_BODY_BYTES)
    headers = JSON | {"content-length": str(20 * PUBLIC_BODY_BYTES)}
    answer = await stream(client, SIGN, body, headers)
    assert answer.status_code == 413
    assert answer.json() == {"detail": "Content Too Large"}
    assert body.taken == 0


async def test_the_largest_signature_fits(client: AsyncClient) -> None:
    point = [123.45678901234567, 123.45678901234567]
    strokes = [[point] * (MAX_STROKE_POINTS // 4)] * 4
    answer = await client.post(SIGN, json={"comment": "x" * 200, "strokes": strokes})
    assert answer.status_code == 410


@pytest.mark.parametrize(
    ("path", "headers"),
    [(UPLOAD, FORM), ("/api/v1/admin/import/subsurface", FORM), ("/api/v1/admin/dives", JSON)],
)
async def test_a_body_for_the_editor_is_not_read_without_a_session(
    client: AsyncClient, path: str, headers: dict[str, str]
) -> None:
    body = Body(20 * PUBLIC_BODY_BYTES)
    client.cookies.set(get_settings().SESSION_COOKIE_NAME, "made-up")
    answer = await stream(client, path, body, headers)
    assert answer.status_code == 401
    assert answer.json() == {"detail": "Not signed in"}
    assert body.taken == 0


async def test_the_owner_uploads_more_than_visitors_may_send(owner_client: AsyncClient) -> None:
    data = b"x" * (2 * OWNER_BODY_BYTES)
    answer = await owner_client.post(f"{UPLOAD}?kind=file", files={"file": ("log.txt", data)})
    assert answer.status_code == 201, answer.text


async def test_an_upload_stops_at_the_upload_limit(
    owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MAX_UPLOAD_BYTES", str(CHUNK))
    get_settings.cache_clear()
    head = b'--x\r\nContent-Disposition: form-data; name="file"; filename="a"\r\n\r\n'
    limit = owner_body_bytes(UPLOAD)
    body = Body(4 * limit, head, b"\r\n--x--\r\n")
    assert (await stream(owner_client, UPLOAD, body, FORM)).status_code == 413
    assert body.taken <= limit + CHUNK


def test_the_default_limit_is_20_mb() -> None:
    assert get_settings().MAX_UPLOAD_BYTES == 20 * 1024 * 1024
    assert over_upload_limit() == "This file is over 20 MB, the most the log takes."


@pytest.mark.parametrize(
    ("path", "field", "name", "said"),
    [
        (UPLOAD, "file", "a.jpg", "This file is"),
        ("/api/v1/admin/people/kim_de_boer/avatar", "file", "a.jpg", "This file is"),
        ("/api/v1/admin/import/subsurface", "file", "a.xml", "This file is"),
        ("/api/v1/admin/import/shearwater-cloud", "file", "a.db", "This file is"),
        ("/api/v1/admin/import/shearwater", "files", "a.xml", "a.xml is"),
    ],
)
async def test_a_file_over_the_limit_is_refused_in_plain_words(
    owner_client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    path: str,
    field: str,
    name: str,
    said: str,
) -> None:
    monkeypatch.setenv("MAX_UPLOAD_BYTES", str(1024 * 1024))
    get_settings.cache_clear()
    over = {field: (name, b"x" * (1024 * 1024 + 1))}
    answer = await owner_client.post(path, files=over)
    assert answer.status_code == 413
    assert answer.json() == {"detail": f"{said} over 1 MB, the most the log takes."}
    far_over = {field: (name, b"x" * (3 * 1024 * 1024))}
    answer = await owner_client.post(path, files=far_over)
    assert answer.status_code == 413
    together = "These files are together" if field == "files" else "This file is"
    assert answer.json() == {"detail": f"{together} over 1 MB, the most the log takes."}


async def test_the_owners_upload_over_the_limit_is_taken_in_before_the_answer(
    owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A browser that is cut off while it sends does not show the answer."""
    monkeypatch.setenv("MAX_UPLOAD_BYTES", str(CHUNK))
    get_settings.cache_clear()
    size = 4 * owner_body_bytes(UPLOAD)
    body = Body(size)
    answer = await stream(owner_client, UPLOAD, body, FORM | {"content-length": str(size)})
    assert answer.status_code == 413
    assert body.taken == size


@pytest.mark.usefixtures("store")
async def test_two_uploads_are_received_at_a_time(
    owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    receiving = most = 0

    async def slow(*args: object, **kwargs: object) -> None:
        nonlocal receiving, most
        receiving += 1
        most = max(most, receiving)
        await asyncio.sleep(0.02)
        receiving -= 1
        raise HTTPException(400)

    monkeypatch.setattr(admin, "_store_upload", slow)
    files = {"file": ("a.txt", b"x")}
    answers = await asyncio.gather(*(owner_client.post(UPLOAD, files=files) for _ in range(6)))
    assert [answer.status_code for answer in answers] == [400] * 6
    assert most == 2


@pytest.mark.usefixtures("store")
async def test_a_stalled_upload_gives_its_place_to_the_next(
    owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(body_limit, "SILENT_SECONDS", 0.1)
    never = asyncio.Event()

    async def stalled() -> AsyncIterator[bytes]:
        yield b"--x\r\n"
        await never.wait()

    async def send() -> Response:
        return await owner_client.post(UPLOAD, content=stalled(), headers=FORM)

    stuck = [asyncio.create_task(send()) for _ in range(body_limit.UPLOADS_AT_ONCE)]
    await asyncio.sleep(0.02)
    files = {"file": ("a.txt", b"x")}
    async with asyncio.timeout(5):
        assert (await owner_client.post(UPLOAD, files=files)).status_code == 201
        answers = await asyncio.gather(*stuck)
    assert [answer.status_code for answer in answers] == [408] * len(stuck)
    assert answers[0].json() == {"detail": body_limit.STOPPED}


async def test_a_slow_upload_that_keeps_coming_is_taken(
    owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(body_limit, "SILENT_SECONDS", 0.2)
    head = b'--x\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n\r\n'

    async def slow() -> AsyncIterator[bytes]:
        yield head
        for _ in range(6):
            await asyncio.sleep(0.05)
            yield b"x"
        yield b"\r\n--x--\r\n"

    assert (await owner_client.post(UPLOAD, content=slow(), headers=FORM)).status_code == 201


async def test_the_owners_json_has_its_own_limit(owner_client: AsyncClient) -> None:
    path = "/api/v1/admin/dives"
    fits = Body(OWNER_BODY_BYTES // 2)
    assert (await stream(owner_client, path, fits, JSON)).status_code == 422
    body = Body(4 * OWNER_BODY_BYTES)
    assert (await stream(owner_client, path, body, JSON)).status_code == 413
    assert body.taken <= OWNER_BODY_BYTES + CHUNK


def test_only_the_routes_that_take_files_get_the_upload_limit() -> None:
    uploads = 0
    for path, methods in create_app().openapi()["paths"].items():
        for operation in methods.values():
            content = operation.get("requestBody", {}).get("content", {})
            takes_files = path.startswith("/api/v1/admin/") and "multipart/form-data" in content
            uploads += takes_files
            assert (owner_body_bytes(path) > OWNER_BODY_BYTES) == takes_files, path
    assert uploads >= 7
