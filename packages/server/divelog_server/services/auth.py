import hashlib
import hmac
import ipaddress
import logging
import secrets
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from functools import lru_cache

from fastapi import Request, Response

from divelog_server.core.config import get_settings
from divelog_server.services.email import send_mail
from divelog_server.store.state import AdminSession, AuthState, MagicToken

logger = logging.getLogger(__name__)

_MAGIC_LINK_LIMIT = 5
_MAGIC_LINK_WINDOW = timedelta(minutes=10)
_MAX_CLIENTS = 2000
_RENEW_AFTER = timedelta(days=1)
_OWNER_MAIL_BURST = 10
_OWNER_MAIL_INTERVAL = timedelta(minutes=2)
_recent_requests: dict[str, list[datetime]] = defaultdict(list)
_recent_signs: dict[str, list[datetime]] = defaultdict(list)
_owner_mail_due = datetime.min.replace(tzinfo=UTC)


def hash_token(token: str) -> str:
    """The keyed hash a mailed or session token is stored under; the token itself never is."""
    settings = get_settings()
    return hmac.new(settings.SESSION_SECRET.encode(), token.encode(), hashlib.sha256).hexdigest()


def _now() -> datetime:
    return datetime.now(UTC)


def reset_limits() -> None:
    """Forget every counted request and mail."""
    global _owner_mail_due
    _recent_requests.clear()
    _recent_signs.clear()
    _owner_mail_due = datetime.min.replace(tzinfo=UTC)
    _warn_about_proxy.cache_clear()


@lru_cache(maxsize=16)
def _warn_about_proxy(peer: str) -> None:
    logger.warning(
        "requests arrive through a proxy at %s that is not trusted: name it in "
        "FORWARDED_ALLOW_IPS or TRUSTED_PROXY_IPS. Until then the rate limits use the "
        "visitor address it forwards, unchecked",
        peer,
    )


def _on_local_network(address: str) -> bool:
    try:
        return ipaddress.ip_address(address).is_private
    except ValueError:
        return False


def client_address(request: Request) -> str:
    """The visitor's address, for counting requests.

    A proxy in front that no setting names would make every visitor one client, so that a few
    requests of one lock out all, the owner included. When a peer on the local network forwards
    an address that was not taken over, the last one it names is used and a warning is logged.
    """
    peer = request.client.host if request.client else "unknown"
    named = ",".join(request.headers.getlist("x-forwarded-for")).split(",")
    forwarded = [address.strip() for address in named if address.strip()]
    if not forwarded or peer in forwarded or not _on_local_network(peer):
        return peer
    _warn_about_proxy(peer)
    return forwarded[-1]


def _client_key(address: str) -> str:
    """One key per client: an IPv6 client has a whole /64 to choose its address from."""
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return "unknown"
    if isinstance(ip, ipaddress.IPv4Address):
        return str(ip)
    if ip.ipv4_mapped is not None:
        return str(ip.ipv4_mapped)
    return str(ipaddress.IPv6Network((int(ip), 64), strict=False))


def is_rate_limited(ip: str, now: datetime | None = None, *, signing: bool = False) -> bool:
    """Five requests per client per ten minutes; anything more is dropped.

    Magic-link requests and dive signatures (``signing``) are counted apart, so buddies
    signing from one network never lock the owner out of signing in. A client is an IPv4
    address or an IPv6 /64. Clients are forgotten after the window, and the longest silent one
    when there are more than ``_MAX_CLIENTS``.
    """
    moment = now or _now()
    window_start = moment - _MAGIC_LINK_WINDOW
    requests = _recent_signs if signing else _recent_requests
    for silent in [
        key for key, times in requests.items() if not window_start < times[-1] <= moment
    ]:
        del requests[silent]
    client = _client_key(ip)
    recent = [t for t in requests.pop(client, []) if window_start < t <= moment]
    refused = len(recent) >= _MAGIC_LINK_LIMIT
    if not refused:
        recent.append(moment)
    requests[client] = recent
    if len(requests) > _MAX_CLIENTS:
        del requests[next(iter(requests))]
    return refused


def _may_mail_owner(now: datetime) -> bool:
    """Ten sign-in mails at once, then one per two minutes, whoever asks.

    One client may ask no faster than that, so a single visitor never uses up the owner's
    mails. After the clock is set back the count starts again.
    """
    global _owner_mail_due
    due = max(_owner_mail_due, now)
    if due - now > _OWNER_MAIL_BURST * _OWNER_MAIL_INTERVAL:
        due = now
    if due - now > (_OWNER_MAIL_BURST - 1) * _OWNER_MAIL_INTERVAL:
        return False
    _owner_mail_due = due + _OWNER_MAIL_INTERVAL
    return True


def is_owner(email: str) -> bool:
    """True for the configured owner address; nobody is the owner while it is unset."""
    owner = get_settings().OWNER_EMAIL.strip().lower()
    return bool(owner) and email.strip().lower() == owner


async def create_magic_link(state: AuthState, email: str) -> str:
    """Store a single-use token and return the full login URL."""
    settings = get_settings()
    token = secrets.token_urlsafe(32)
    async with state.lock:
        state.tokens[hash_token(token)] = MagicToken(
            token_hash=hash_token(token),
            email=email.lower(),
            created_at=_now(),
            expires_at=_now() + timedelta(minutes=settings.MAGIC_LINK_MINUTES),
        )
        state.save()
    return f"{settings.SITE_URL.rstrip('/')}/api/v1/auth/verify?token={token}"


async def request_magic_link(state: AuthState, email: str) -> None:
    """Mail a login link when the address is the owner's; silently ignore otherwise.

    Runs after the answer went out, so a mail that is held back or fails is only logged.
    """
    if not is_owner(email):
        logger.info("magic link requested for non-owner address")
        return
    if not _may_mail_owner(_now()):
        logger.warning("sign-in mail held back: too many were asked for")
        return
    url = await create_magic_link(state, email)
    settings = get_settings()
    if settings.DEBUG:
        logger.info("magic link: %s", url)
    greeting = settings.MAIL_GREETING.format(owner_name=settings.OWNER_NAME)
    try:
        await send_mail(
            email,
            settings.MAIL_SUBJECT.format(site_name=settings.SITE_NAME),
            f"{greeting}\n\nClick to sign in (valid {settings.MAGIC_LINK_MINUTES} minutes):\n\n"
            f"{url}\n\nIf you did not request this, ignore this mail.\n",
        )
    except Exception:
        logger.exception("sign-in mail not sent")


async def redeem_magic_link(state: AuthState, token: str, user_agent: str) -> str | None:
    """Exchange a valid, unused token for a session; return the raw session token.

    Both happen under one lock, so signing out everywhere ends the link or the session it gave.
    """
    async with state.lock:
        row = state.tokens.get(hash_token(token))
        if row is None or row.used_at is not None or row.expires_at < _now():
            return None
        row.used_at = _now()
        session_token = _open_session(state, row.email, user_agent) if is_owner(row.email) else None
        state.save()
    return session_token


async def create_session(state: AuthState, email: str, user_agent: str) -> str:
    """Store a new session and return its raw token."""
    async with state.lock:
        token = _open_session(state, email, user_agent)
        state.save()
    return token


def _open_session(state: AuthState, email: str, user_agent: str) -> str:
    settings = get_settings()
    token = secrets.token_urlsafe(32)
    now = _now()
    state.sessions[hash_token(token)] = AdminSession(
        token_hash=hash_token(token),
        email=email,
        created_at=now,
        expires_at=now + timedelta(days=min(settings.SESSION_DAYS, settings.SESSION_MAX_DAYS)),
        last_seen_at=now,
        user_agent=user_agent[:300],
    )
    return token


def _last_end(session: AdminSession) -> datetime:
    return session.created_at + timedelta(days=get_settings().SESSION_MAX_DAYS)


def session_end(session: AdminSession) -> datetime:
    """When a session ends, at most ``SESSION_MAX_DAYS`` after signing in."""
    return min(session.expires_at, _last_end(session))


def _next_end(session: AdminSession, now: datetime) -> datetime | None:
    """The end a session in use slides to, or None while it was moved less than a day ago."""
    lifetime = timedelta(days=get_settings().SESSION_DAYS)
    end = min(now + lifetime, _last_end(session))
    moved_at = session.expires_at - lifetime
    if end <= session.expires_at or now - moved_at < _RENEW_AFTER:
        return None
    return end


def live_session(state: AuthState, token: str) -> AdminSession | None:
    """The session of a token while it lasts and its address is still the owner's."""
    session = state.sessions.get(hash_token(token))
    if session is None or session.revoked_at is not None or session_end(session) <= _now():
        return None
    return session if is_owner(session.email) else None


async def resolve_session(state: AuthState, token: str) -> AdminSession | None:
    """Look up a live session and slide its expiry, at most once a day."""
    session, _ = await resolve_and_renew(state, token)
    return session


async def resolve_and_renew(state: AuthState, token: str) -> tuple[AdminSession | None, bool]:
    """A live session, sliding its expiry at most once a day, and whether it slid.

    When it slid the browser's cookie has to be issued again: its ``max_age`` was set when the
    cookie was, and it would otherwise end before the session does.
    """
    session = live_session(state, token)
    if session is None:
        return None, False
    now = _now()
    session.last_seen_at = now
    if _next_end(session, now) is None:
        return session, False
    async with state.lock:
        session = live_session(state, token)
        if session is None:
            return None, False
        end = _next_end(session, now)
        if end is None:
            return session, False
        session.expires_at = end
        state.save()
    return session, True


def set_session_cookie(response: Response, token: str, session: AdminSession) -> None:
    """Give the browser the session cookie until the session ends."""
    settings = get_settings()
    response.set_cookie(
        settings.SESSION_COOKIE_NAME,
        token,
        max_age=round((session_end(session) - _now()).total_seconds()),
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


async def revoke_session(state: AuthState, token: str) -> None:
    async with state.lock:
        session = state.sessions.get(hash_token(token))
        if session is not None:
            session.revoked_at = _now()
            state.save()


async def revoke_everything(state: AuthState) -> None:
    """End every session and every sign-in link that is out; buddies' sign invites stay."""
    async with state.lock:
        state.sessions.clear()
        state.tokens.clear()
        state.save()
