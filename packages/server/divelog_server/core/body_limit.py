"""How large a request body may be, decided before anything of it is read."""

import re

from fastapi.responses import JSONResponse
from starlette.middleware.body_limit import RequestBodyLimitMiddleware
from starlette.requests import HTTPConnection
from starlette.types import ASGIApp, Receive, Scope, Send

from divelog_server.core.config import get_settings
from divelog_server.core.deps import get_state
from divelog_server.services import auth as auth_service

PUBLIC_BODY_BYTES = 256 * 1024
OWNER_BODY_BYTES = 4 * 1024 * 1024
UPLOAD_ENVELOPE_BYTES = 1024 * 1024
ADMIN_PREFIX = "/api/v1/admin/"
UPLOAD_PATH = re.compile(
    r"/api/v1/admin/"
    r"(?:(?:dives|sites)/[^/]+/attachments|people/[^/]+/avatar|gear/items/[^/]+/photo|import/[^/]+)"
)


def owner_body_bytes(path: str) -> int:
    """The largest body the signed-in owner may send to an admin path."""
    if UPLOAD_PATH.fullmatch(path):
        return get_settings().MAX_UPLOAD_BYTES + UPLOAD_ENVELOPE_BYTES
    return OWNER_BODY_BYTES


def _refuse(status_code: int, detail: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"detail": detail})


def _declares_more(scope: Scope, limit: int) -> bool:
    length = HTTPConnection(scope).headers.get("content-length", "")
    return length.isascii() and length.isdigit() and int(length[:20]) > limit


def _signed_in(scope: Scope) -> bool:
    raw = HTTPConnection(scope).cookies.get(get_settings().SESSION_COOKIE_NAME)
    return bool(raw) and auth_service.live_session(get_state(), raw or "") is not None


class BodyLimitMiddleware:
    """Refuse a body over the limit of its path with 413, counting the bytes that arrive.

    Everybody may send ``PUBLIC_BODY_BYTES``. The admin API takes more, up to a whole upload
    on the upload and import routes, but only with the owner's session: a write without one is
    answered 401 with its body unread.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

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
        if _declares_more(scope, limit):
            await _refuse(413, "Content Too Large")(scope, receive, send)
            return
        await RequestBodyLimitMiddleware(self.app, max_body_size=limit)(scope, receive, send)
