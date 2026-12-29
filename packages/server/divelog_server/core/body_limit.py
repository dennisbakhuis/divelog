"""How large a request body may be, decided before anything of it is read."""

import asyncio
import contextlib
import re

from fastapi import HTTPException
from fastapi.responses import JSONResponse
from starlette.middleware.body_limit import RequestBodyLimitMiddleware
from starlette.requests import HTTPConnection
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from divelog_server.core.config import get_settings
from divelog_server.core.deps import get_state
from divelog_server.core.memory import return_freed_memory
from divelog_server.services import auth as auth_service

PUBLIC_BODY_BYTES = 256 * 1024
OWNER_BODY_BYTES = 4 * 1024 * 1024
UPLOAD_ENVELOPE_BYTES = 1024 * 1024
UPLOADS_AT_ONCE = 2
DISCARDED_BYTES = 200 * 1024 * 1024
SILENT_SECONDS = 30.0
STOPPED = "The upload stopped halfway. Check the connection and try again."
ADMIN_PREFIX = "/api/v1/admin/"
SEVERAL_FILES_PATH = "/api/v1/admin/import/shearwater"
UPLOAD_PATH = re.compile(
    r"/api/v1/admin/"
    r"(?:(?:dives|sites)/[^/]+/attachments|people/[^/]+/avatar|gear/items/[^/]+/photo|import/[^/]+)"
)


def owner_body_bytes(path: str) -> int:
    """The largest body the signed-in owner may send to an admin path."""
    if UPLOAD_PATH.fullmatch(path):
        return get_settings().MAX_UPLOAD_BYTES + UPLOAD_ENVELOPE_BYTES
    return OWNER_BODY_BYTES


def over_upload_limit(what: str = "This file is") -> str:
    """What a refused upload answers: the limit in plain words."""
    limit = get_settings().MAX_UPLOAD_BYTES
    size = f"{limit / 1024**2:.3g} MB" if limit >= 1024**2 else f"{limit / 1024:.3g} KB"
    return f"{what} over {size}, the most the log takes."


def _too_large(path: str) -> str:
    if path == SEVERAL_FILES_PATH:
        return over_upload_limit("These files are together")
    return over_upload_limit() if UPLOAD_PATH.fullmatch(path) else "Content Too Large"


def _refuse(status_code: int, detail: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"detail": detail})


def _declares_more(scope: Scope, limit: int) -> bool:
    length = HTTPConnection(scope).headers.get("content-length", "")
    return length.isascii() and length.isdigit() and int(length[:20]) > limit


def _signed_in(scope: Scope) -> bool:
    raw = HTTPConnection(scope).cookies.get(get_settings().SESSION_COOKIE_NAME)
    return bool(raw) and auth_service.live_session(get_state(), raw or "") is not None


async def _discard(receive: Receive) -> None:
    """Take a body in without keeping it, up to ``DISCARDED_BYTES``.

    A browser that is still sending when the connection closes shows no answer at all.
    """
    taken = 0
    while taken < DISCARDED_BYTES:
        message = await receive()
        taken += len(message.get("body", b""))
        if not message.get("more_body", False):
            return


def _while_it_arrives(receive: Receive) -> Receive:
    """``receive`` that gives up (408) on a body of which nothing comes for ``SILENT_SECONDS``."""
    arrived = False

    async def received() -> Message:
        nonlocal arrived
        if arrived:
            return await receive()
        try:
            message = await asyncio.wait_for(receive(), SILENT_SECONDS)
        except TimeoutError as exc:
            raise HTTPException(408, STOPPED) from exc
        arrived = not message.get("more_body", False)
        return message

    return received


class BodyLimitMiddleware:
    """Refuse a body over the limit of its path with 413, counting the bytes that arrive.

    Everybody may send ``PUBLIC_BODY_BYTES``. The admin API takes more, up to a whole upload
    on the upload and import routes, but only with the owner's session: a write without one is
    answered 401 with its body unread. The owner's upload over the limit is taken in and thrown
    away, so that the answer arrives. ``UPLOADS_AT_ONCE`` uploads are received and handled at a
    time; the others wait with their body unread, so together they do not fill the memory. One
    that stalls gives its place to the next.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self._uploads = asyncio.Semaphore(UPLOADS_AT_ONCE)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = PUBLIC_BODY_BYTES
        if scope["path"].startswith(ADMIN_PREFIX) and scope["method"] not in ("GET", "HEAD"):
            if not _signed_in(scope):
                await _refuse(401, "Not signed in")(scope, receive, send)
                return
            limit = owner_body_bytes(scope["path"])
        uploads = scope["method"] == "POST" and UPLOAD_PATH.fullmatch(scope["path"]) is not None
        if _declares_more(scope, limit):
            if uploads:
                with contextlib.suppress(HTTPException):
                    await _discard(_while_it_arrives(receive))
            await _refuse(413, _too_large(scope["path"]))(scope, receive, send)
            return

        async def app(scope: Scope, receive: Receive, send: Send) -> None:
            async def received() -> Message:
                try:
                    return await receive()
                except HTTPException as exc:
                    if exc.status_code != 413:
                        raise
                    raise HTTPException(413, _too_large(scope["path"])) from exc

            await self.app(scope, received, send)

        limited = RequestBodyLimitMiddleware(app, max_body_size=limit)
        if uploads:
            async with self._uploads:
                await limited(scope, _while_it_arrives(receive), send)
                return_freed_memory()
            return
        await limited(scope, receive, send)
