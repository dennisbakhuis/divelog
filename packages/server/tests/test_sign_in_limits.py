"""How often a sign-in link can be asked for, by whom, and what the answer tells."""

import logging
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import ASGITransport, AsyncClient

from divelog_server.core.config import get_settings
from divelog_server.main import create_app
from divelog_server.services import auth as auth_service
from divelog_server.store.state import AuthState

LINK = "/api/v1/auth/magic-link"
SIGN = "/api/v1/dive/sign/nope"
OWNER = {"email": "owner@example.com"}
STRANGER = {"email": "stranger@example.com"}
PROXY = "172.18.0.3"


@pytest.fixture
def mails(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    sent: list[str] = []

    async def fake_send(to: str, subject: str, text: str) -> None:
        sent.append(to)

    monkeypatch.setattr(auth_service, "send_mail", fake_send)
    return sent


def client_at(address: str) -> AsyncClient:
    transport = ASGITransport(app=create_app(), client=(address, 1234))
    return AsyncClient(transport=transport, base_url="http://test")


def test_the_addresses_of_one_ipv6_network_count_as_one_client() -> None:
    now = datetime.now(UTC)
    answers = [auth_service.is_rate_limited(f"2001:db8:1:2::{n}", now) for n in range(6)]
    assert answers == [False] * 5 + [True]
    assert not auth_service.is_rate_limited("2001:db8:1:3::1", now)


def test_an_ipv4_client_is_the_same_in_ipv6_notation() -> None:
    now = datetime.now(UTC)
    for _ in range(5):
        auth_service.is_rate_limited("203.0.113.7", now)
    assert auth_service.is_rate_limited("::ffff:203.0.113.7", now)
    assert not auth_service.is_rate_limited("::ffff:203.0.113.8", now)


@pytest.mark.parametrize("signing", [False, True])
def test_clients_are_forgotten_after_the_window(signing: bool) -> None:
    now = datetime.now(UTC)
    table = auth_service._recent_signs if signing else auth_service._recent_requests
    for n in range(100):
        auth_service.is_rate_limited(f"203.0.113.{n}", now, signing=signing)
    assert len(table) == 100
    later = now + timedelta(minutes=11)
    auth_service.is_rate_limited("198.51.100.1", later, signing=signing)
    assert list(table) == ["198.51.100.1"]


def test_the_number_of_remembered_clients_is_bounded(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth_service, "_MAX_CLIENTS", 10)
    now = datetime.now(UTC)
    for n in range(50):
        auth_service.is_rate_limited(f"203.0.113.{n}", now)
    assert len(auth_service._recent_requests) == 10
    assert "203.0.113.49" in auth_service._recent_requests


async def test_sign_in_mails_have_a_total_limit_that_opens_again(
    state: AuthState, mails: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    now = datetime.now(UTC)
    monkeypatch.setattr(auth_service, "_now", lambda: now)
    for _ in range(50):
        await auth_service.request_magic_link(state, OWNER["email"])
    assert len(mails) == 10
    assert len(state.tokens) == 10

    now += timedelta(minutes=2)
    for _ in range(50):
        await auth_service.request_magic_link(state, OWNER["email"])
    assert len(mails) == 11


async def test_requests_for_other_addresses_leave_the_owners_mails_alone(
    state: AuthState, mails: list[str]
) -> None:
    for _ in range(50):
        await auth_service.request_magic_link(state, STRANGER["email"])
    await auth_service.request_magic_link(state, OWNER["email"])
    assert mails == [OWNER["email"]]


async def test_a_held_back_mail_gives_the_usual_answer(mails: list[str]) -> None:
    answers = []
    for n in range(12):
        async with client_at(f"203.0.113.{n}") as client:
            answers.append(await client.post(LINK, json=OWNER))
    assert {(a.status_code, a.text) for a in answers} == {(202, answers[0].text)}
    assert len(mails) == 10


@pytest.mark.parametrize("path", [LINK, SIGN])
async def test_visitors_behind_an_unnamed_proxy_are_counted_apart(
    mails: list[str], path: str, caplog: pytest.LogCaptureFixture
) -> None:
    body = STRANGER | {"comment": "x"}
    with caplog.at_level(logging.WARNING, logger="divelog_server.services.auth"):
        async with client_at(PROXY) as client:
            for _ in range(6):
                headers = {"x-forwarded-for": "198.51.100.66, 203.0.113.7"}
                busy = await client.post(path, json=body, headers=headers)
            other = await client.post(path, json=body, headers={"x-forwarded-for": "203.0.113.8"})
    assert busy.status_code == 429
    assert other.status_code != 429
    assert [r.getMessage() for r in caplog.records if PROXY in r.getMessage()] == [
        f"requests arrive through a proxy at {PROXY} that is not trusted: name it in "
        "FORWARDED_ALLOW_IPS or TRUSTED_PROXY_IPS. Until then the rate limits use the "
        "visitor address it forwards, unchecked"
    ]


async def test_a_trusted_proxy_names_the_visitor(
    mails: list[str], monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("TRUSTED_PROXY_IPS", PROXY)
    get_settings.cache_clear()
    async with client_at(PROXY) as client:
        await client.post(LINK, json=STRANGER, headers={"x-forwarded-for": "10.0.0.9"})
    assert list(auth_service._recent_requests) == ["10.0.0.9"]
    assert "not trusted" not in caplog.text


async def test_a_visitor_from_the_internet_cannot_name_another_address() -> None:
    async with client_at("8.8.8.8") as client:
        for n in range(6):
            headers = {"x-forwarded-for": f"203.0.113.{n}"}
            answer = await client.post(LINK, json=STRANGER, headers=headers)
    assert answer.status_code == 429


async def order_of_events(
    monkeypatch: pytest.MonkeyPatch, mail: Callable[[], Awaitable[None]], email: dict[str, str]
) -> list[str]:
    events: list[str] = []

    async def send_mail(to: str, subject: str, text: str) -> None:
        events.append("mail")
        await mail()

    monkeypatch.setattr(auth_service, "send_mail", send_mail)
    app = create_app()

    async def watched(scope: Any, receive: Any, send: Any) -> None:
        async def note(message: Any) -> None:
            if message["type"] == "http.response.start":
                events.append(str(message["status"]))
            await send(message)

        await app(scope, receive, note)

    async with AsyncClient(transport=ASGITransport(app=watched), base_url="http://test") as client:
        await client.post(LINK, json=email)
    return events


async def test_the_answer_does_not_wait_for_the_mail(monkeypatch: pytest.MonkeyPatch) -> None:
    async def sent() -> None:
        return None

    assert await order_of_events(monkeypatch, sent, OWNER) == ["202", "mail"]
    assert await order_of_events(monkeypatch, sent, STRANGER) == ["202"]


async def test_a_mail_that_fails_is_logged_and_not_answered(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    async def broken() -> None:
        raise OSError("relay is down")

    assert await order_of_events(monkeypatch, broken, OWNER) == ["202", "mail"]
    assert "sign-in mail not sent" in caplog.text


async def test_sessions_end_when_the_owner_address_changes(
    owner_client: AsyncClient, state: AuthState, monkeypatch: pytest.MonkeyPatch
) -> None:
    link = await auth_service.create_magic_link(state, OWNER["email"])
    next(iter(state.sessions.values())).expires_at = datetime.now(UTC) + timedelta(days=5)
    assert (await owner_client.get("/api/v1/auth/me")).status_code == 200

    monkeypatch.setenv("OWNER_EMAIL", "new@example.com")
    get_settings.cache_clear()
    me = await owner_client.get("/api/v1/auth/me")
    assert me.status_code == 401
    assert "set-cookie" not in me.headers
    assert (await owner_client.get("/api/v1/admin/dives")).status_code == 401
    token = link.split("token=", 1)[1]
    assert await auth_service.redeem_magic_link(state, token, "pytest") is None
    assert len(state.sessions) == 1


def test_one_visitor_never_uses_up_the_owners_mails() -> None:
    start = datetime(2027, 1, 1, tzinfo=UTC)
    for minute in range(24 * 60):
        moment = start + timedelta(minutes=minute)
        if not auth_service.is_rate_limited("198.51.100.7", moment):
            assert auth_service._may_mail_owner(moment)
    assert auth_service._may_mail_owner(start + timedelta(days=1))


def test_a_clock_that_is_set_back_holds_nobody_out() -> None:
    now = datetime(2027, 1, 1, tzinfo=UTC)
    ahead = now + timedelta(days=1)
    for _ in range(5):
        auth_service.is_rate_limited("198.51.100.7", ahead)
    assert auth_service._may_mail_owner(ahead)
    assert not auth_service.is_rate_limited("198.51.100.7", now)
    assert auth_service._may_mail_owner(now)
