from pathlib import Path
from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response, status

from divelog_server.core.config import get_settings
from divelog_server.services import auth as auth_service
from divelog_server.services import overlays, signing
from divelog_server.store.git import GitRepo
from divelog_server.store.manifest import locate_commons, read_manifest
from divelog_server.store.models import DiveRecord
from divelog_server.store.sources import CommonsSource
from divelog_server.store.state import AdminSession, AuthState
from divelog_server.store.store import Store

_store: Store | None = None
_state: AuthState | None = None


def get_store() -> Store:
    """The process-wide store; created on first use and loaded by the app lifespan."""
    global _store
    if _store is None:
        settings = get_settings()
        root = Path(settings.DATA_ROOT)
        git = GitRepo(
            root,
            author_name=settings.GIT_AUTHOR_NAME,
            author_email=settings.GIT_AUTHOR_EMAIL or settings.OWNER_EMAIL,
            enabled=settings.GIT_ENABLED,
            ssh_key_path=settings.GIT_SSH_KEY_PATH,
            known_hosts=settings.GIT_SSH_KNOWN_HOSTS,
            state_dir=Path(settings.STATE_DIR),
        )
        _store = Store(
            root,
            git,
            home_countries=settings.home_countries,
            commons=build_commons(),
            owner_name=settings.OWNER_NAME,
            public_commons=settings.PUBLIC_COMMONS_SITES,
            public_commons_regions=settings.public_commons_regions,
        )
        _store.on_read = _follow_commits
        git.settle()
        if _store.commons is not None:
            _store.commons.git.settle()
        _store.load()
    return _store


def _follow_commits(before: dict[int, DiveRecord]) -> None:
    signing.follow_commits(get_store(), get_state(), before)


def build_commons() -> CommonsSource | None:
    """The read-only site commons, or None when there is none.

    Found as :func:`~divelog_server.store.manifest.locate_commons` describes, like the CLI:
    ``COMMONS_ROOT``, else the ``path`` of the first commons source in the log's
    ``divelog.yaml``, relative to ``DATA_ROOT``.
    """
    settings = get_settings()
    log_root = Path(settings.DATA_ROOT)
    try:
        manifest = read_manifest(log_root)
    except ValueError:
        manifest = None
    location = locate_commons(log_root, manifest)
    if location is None:
        return None
    root = location.root
    source = manifest.commons_source() if manifest and location.via == "divelog.yaml" else None
    name = source.name if source else None
    git = GitRepo(
        root,
        author_name="",
        author_email="",
        enabled=settings.COMMONS_GIT_ENABLED,
        ssh_key_path=settings.GIT_SSH_KEY_PATH,
        known_hosts=settings.GIT_SSH_KNOWN_HOSTS,
        state_dir=Path(settings.STATE_DIR),
        readonly=True,
    )
    return CommonsSource(root, git, name=name)


def get_state() -> AuthState:
    global _state
    if _state is None:
        _state = AuthState(Path(get_settings().STATE_DIR) / "auth.json")
    return _state


def reset_store() -> None:
    global _store, _state
    _store = None
    _state = None


async def ready_store(store: Annotated[Store, Depends(get_store)]) -> Store:
    """The store for a request, with how the overlays stand worked out off the event loop."""
    await overlays.prepare(store)
    return store


StoreDep = Annotated[Store, Depends(ready_store)]
StateDep = Annotated[AuthState, Depends(get_state)]


async def optional_owner(
    request: Request, response: Response, state: StateDep
) -> AdminSession | None:
    """The owner's session when the request carries a live cookie, otherwise None.

    When the session's expiry slides, the cookie is issued again with a fresh ``max_age``, so a
    session in use never outlives the cookie that carries it.
    """
    raw = request.cookies.get(get_settings().SESSION_COOKIE_NAME)
    if not raw:
        return None
    session, renewed = await auth_service.resolve_and_renew(state, raw)
    if session is not None and renewed:
        auth_service.set_session_cookie(response, raw, session)
    return session


OptionalOwnerDep = Annotated[AdminSession | None, Depends(optional_owner)]


def from_own_page(request: Request) -> bool:
    """Whether a request that changes something was sent by a page of this site.

    ``SameSite=Lax`` keeps the session cookie from other sites, but not from another hostname
    of the same domain. The browser's ``Sec-Fetch-Site`` decides where it is sent. Without it
    (an older browser, or plain http) ``Origin`` has to be ``SITE_URL`` or the host the request
    was made to. A request with neither comes from a program, not from a page in a browser, and
    passes: every browser names the origin of a write.
    """
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return True
    headers = request.headers
    site = headers.get("sec-fetch-site")
    if site is not None:
        return site in ("same-origin", "none")
    origin = headers.get("origin")
    if origin is None or origin == get_settings().SITE_URL.rstrip("/"):
        return True
    host = origin.partition("://")[2]
    return bool(host) and host in (headers.get("host"), headers.get("x-forwarded-host"))


async def require_own_page(request: Request) -> None:
    """Refuse a write that another site's page made the browser send."""
    if not from_own_page(request):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This request did not come from a page of this site",
        )


async def require_owner(
    session: OptionalOwnerDep, _own_page: Annotated[None, Depends(require_own_page)]
) -> AdminSession:
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not signed in")
    return session


OwnerDep = Annotated[AdminSession, Depends(require_owner)]
