"""When a sign-in ends: unused for a while, a year after it at the latest, or everywhere at once."""

import asyncio
import re
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from pydantic import ValidationError

from divelog_server.core.config import Settings, get_settings
from divelog_server.services import auth as auth_service
from divelog_server.store.state import AuthState
from tests.test_own_page import ELSEWHERE, OWN_PAGE

OWNER = "owner@example.com"
ME = "/api/v1/auth/me"
EVERYWHERE = "/api/v1/auth/logout-everywhere"
DAY = timedelta(days=1)
SECOND = timedelta(seconds=1)


class Clock:
    """The clock of the sign-in code, put at a time after the start of the test."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.start = self.now = datetime.now(UTC)
        monkeypatch.setattr(auth_service, "_now", lambda: self.now)

    def __call__(self, after: timedelta) -> None:
        self.now = self.start + after


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    return Clock(monkeypatch)


def max_age(cookie: str) -> int:
    found = re.search(r"Max-Age=(\d+)", cookie)
    assert found is not None
    return int(found[1])


async def test_an_unused_session_ends_after_90_days(state: AuthState, clock: Clock) -> None:
    token = await auth_service.create_session(state, OWNER, "pytest")
    clock(90 * DAY - SECOND)
    assert auth_service.live_session(state, token) is not None
    clock(90 * DAY)
    assert auth_service.live_session(state, token) is None
    assert await auth_service.resolve_and_renew(state, token) == (None, False)


async def test_each_day_of_use_starts_the_90_days_again(state: AuthState, clock: Clock) -> None:
    token = await auth_service.create_session(state, OWNER, "pytest")
    clock(2 * DAY)
    assert (await auth_service.resolve_and_renew(state, token))[1]
    clock(92 * DAY - SECOND)
    assert auth_service.live_session(AuthState(state.path), token) is not None
    clock(92 * DAY)
    assert auth_service.live_session(state, token) is None


async def test_a_session_in_use_is_saved_at_most_once_a_day(
    state: AuthState, clock: Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    token = await auth_service.create_session(state, OWNER, "pytest")
    saves: list[None] = []
    monkeypatch.setattr(state, "save", lambda: saves.append(None))
    for hour in range(72):
        clock(timedelta(hours=hour))
        assert await auth_service.resolve_session(state, token) is not None
    assert len(saves) == 2


async def test_a_session_in_daily_use_ends_a_year_after_signing_in(
    state: AuthState, clock: Clock
) -> None:
    token = await auth_service.create_session(state, OWNER, "pytest")
    for day in range(365):
        clock(day * DAY)
        session = await auth_service.resolve_session(state, token)
        assert session is not None
        assert session.expires_at <= clock.start + 365 * DAY
    clock(365 * DAY - SECOND)
    assert await auth_service.resolve_session(state, token) is not None
    clock(365 * DAY)
    assert await auth_service.resolve_session(state, token) is None


async def test_a_session_from_before_gets_the_same_end(
    owner_client: AsyncClient, state: AuthState
) -> None:
    session = next(iter(state.sessions.values()))
    now = datetime.now(UTC)
    session.created_at = now - 350 * DAY
    session.expires_at = now + 20 * DAY
    answer = await owner_client.get(ME)
    assert answer.status_code == 200
    assert datetime.fromisoformat(answer.json()["expires_at"]) == session.created_at + 365 * DAY

    session.created_at = now - 366 * DAY
    assert (await owner_client.get(ME)).status_code == 401
    save = await owner_client.put("/api/v1/admin/dives/1", json={})
    assert (save.status_code, save.json()["detail"]) == (401, "Not signed in")


async def test_the_cookie_lasts_as_long_as_the_session(
    client: AsyncClient, state: AuthState, clock: Clock
) -> None:
    url = await auth_service.create_magic_link(state, OWNER)
    signed_in = await client.post("/api/v1/auth/verify", data={"token": url.split("token=", 1)[1]})
    assert max_age(signed_in.headers["set-cookie"]) == 90 * 86400
    clock(80 * DAY)
    assert max_age((await client.get(ME)).headers["set-cookie"]) == 90 * 86400
    clock(160 * DAY)
    assert max_age((await client.get(ME)).headers["set-cookie"]) == 90 * 86400
    clock(240 * DAY)
    assert max_age((await client.get(ME)).headers["set-cookie"]) == 90 * 86400
    clock(300 * DAY)
    assert max_age((await client.get(ME)).headers["set-cookie"]) == 65 * 86400
    clock(310 * DAY)
    assert "set-cookie" not in (await client.get(ME)).headers


async def test_the_shorter_of_the_two_settings_wins(
    state: AuthState, clock: Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SESSION_DAYS", "90")
    monkeypatch.setenv("SESSION_MAX_DAYS", "7")
    get_settings.cache_clear()
    token = await auth_service.create_session(state, OWNER, "pytest")
    assert state.sessions[auth_service.hash_token(token)].expires_at == clock.start + 7 * DAY
    clock(7 * DAY)
    assert await auth_service.resolve_session(state, token) is None


@pytest.mark.parametrize("name", ["SESSION_DAYS", "SESSION_MAX_DAYS"])
@pytest.mark.parametrize("days", ["0", "-1", "3651", "soon"])
def test_impossible_lifetimes_are_refused(
    monkeypatch: pytest.MonkeyPatch, name: str, days: str
) -> None:
    monkeypatch.setenv(name, days)
    with pytest.raises(ValidationError, match=name):
        Settings()


async def test_signing_out_everywhere_ends_every_session_and_link(
    owner_client: AsyncClient, state: AuthState
) -> None:
    phone = await auth_service.create_session(state, OWNER, "phone")
    link = await auth_service.create_magic_link(state, OWNER)
    answer = await owner_client.post(EVERYWHERE)
    assert answer.status_code == 204
    assert max_age(answer.headers["set-cookie"]) == 0
    for known in (state, AuthState(state.path)):
        assert known.sessions == {}
        assert known.tokens == {}
    assert await auth_service.resolve_session(state, phone) is None
    token = link.split("token=", 1)[1]
    assert await auth_service.redeem_magic_link(state, token, "pytest") is None


async def test_signing_out_everywhere_takes_the_cookie_it_just_renewed(
    owner_client: AsyncClient, state: AuthState
) -> None:
    next(iter(state.sessions.values())).expires_at = datetime.now(UTC) + 5 * DAY
    answer = await owner_client.post(EVERYWHERE)
    assert max_age(answer.headers.get_list("set-cookie")[-1]) == 0
    assert (await owner_client.get(ME)).status_code == 401


async def test_only_the_owner_signs_out_everywhere(client: AsyncClient, state: AuthState) -> None:
    await auth_service.create_session(state, OWNER, "phone")
    assert (await client.post(EVERYWHERE)).status_code == 401
    assert len(state.sessions) == 1


@pytest.mark.parametrize("headers", ELSEWHERE)
async def test_another_site_cannot_sign_out_everywhere(
    owner_client: AsyncClient, state: AuthState, headers: dict[str, str]
) -> None:
    answer = await owner_client.post(EVERYWHERE, headers=headers)
    assert answer.status_code == 403
    assert "set-cookie" not in answer.headers
    assert len(state.sessions) == 1


@pytest.mark.parametrize("headers", OWN_PAGE)
async def test_the_sites_own_page_signs_out_everywhere(
    owner_client: AsyncClient, headers: dict[str, str]
) -> None:
    assert (await owner_client.post(EVERYWHERE, headers=headers)).status_code == 204


async def test_a_renewal_that_waited_does_not_bring_a_session_back(
    state: AuthState, clock: Clock
) -> None:
    token = await auth_service.create_session(state, OWNER, "pytest")
    clock(10 * DAY)
    async with state.lock:
        everywhere = asyncio.create_task(auth_service.revoke_everything(state))
        await asyncio.sleep(0)
        renewal = asyncio.create_task(auth_service.resolve_and_renew(state, token))
        await asyncio.sleep(0)
    await everywhere
    assert await renewal == (None, False)
    assert AuthState(state.path).sessions == {}


async def test_two_requests_at_once_renew_a_session_once(state: AuthState, clock: Clock) -> None:
    token = await auth_service.create_session(state, OWNER, "pytest")
    clock(10 * DAY)
    async with state.lock:
        both = [asyncio.create_task(auth_service.resolve_and_renew(state, token)) for _ in range(2)]
        await asyncio.sleep(0)
    assert [renewed for _, renewed in await asyncio.gather(*both)] == [True, False]


async def test_a_link_opened_meanwhile_gives_no_session_that_stays(state: AuthState) -> None:
    link = await auth_service.create_magic_link(state, OWNER)
    async with state.lock:
        opened = asyncio.create_task(
            auth_service.redeem_magic_link(state, link.split("token=", 1)[1], "pytest")
        )
        await asyncio.sleep(0)
        everywhere = asyncio.create_task(auth_service.revoke_everything(state))
        await asyncio.sleep(0)
    await asyncio.gather(opened, everywhere)
    assert state.sessions == {}


async def test_ended_sessions_and_old_links_leave_the_file_with_the_next_write(
    state: AuthState,
) -> None:
    for _ in range(2):
        await auth_service.create_session(state, OWNER, "pytest")
        await auth_service.create_magic_link(state, OWNER)
    past = datetime.now(UTC) - SECOND
    ended, revoked = state.sessions.values()
    ended.expires_at = past
    revoked.revoked_at = past
    for link in state.tokens.values():
        link.expires_at = past
    token = await auth_service.create_session(state, OWNER, "pytest")
    saved = AuthState(state.path)
    assert auth_service.hash_token(token) in saved.sessions
    assert ended.token_hash not in saved.sessions
    assert revoked.token_hash not in saved.sessions
    assert saved.tokens == {}
