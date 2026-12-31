"""A write with the owner's session has to come from a page of this site."""

import pytest
from httpx import AsyncClient

from divelog_server.core.config import get_settings
from divelog_server.store.state import AuthState

RELOAD = "/api/v1/admin/repo/reload"
COMMONS_PULL = "/api/v1/admin/commons/pull"
LOGOUT = "/api/v1/auth/logout"
SITE = "http://localhost:5173"

ELSEWHERE = [
    {"sec-fetch-site": "same-site", "origin": "http://dev.test"},
    {"sec-fetch-site": "cross-site", "origin": SITE},
    {"origin": "http://dev.test"},
    {"origin": "http://test.example.com"},
    {"origin": "null"},
    {"origin": ""},
]
OWN_PAGE = [
    {"sec-fetch-site": "same-origin", "origin": "http://test"},
    {"origin": SITE},
    {"origin": "http://test"},
    {"origin": "http://phone.lan:5173", "host": "phone.lan:5173"},
    {"origin": "https://dives.lan", "host": "server:8000", "x-forwarded-host": "dives.lan"},
    {},
]


@pytest.mark.parametrize("headers", ELSEWHERE)
@pytest.mark.parametrize("path", [RELOAD, COMMONS_PULL])
async def test_a_write_from_another_origin_is_refused(
    owner_client: AsyncClient, path: str, headers: dict[str, str]
) -> None:
    answer = await owner_client.post(path, headers=headers)
    assert answer.status_code == 403
    assert answer.json()["detail"] == "This request did not come from a page of this site"


async def test_an_upload_from_another_origin_stores_nothing(owner_client: AsyncClient) -> None:
    path = "/api/v1/admin/dives/1"
    before = (await owner_client.get(path)).json()["attachments"]
    answer = await owner_client.post(
        f"{path}/attachments?public=true",
        files={"file": ("page.html", b"<p>hello</p>")},
        headers={"origin": "http://dev.test"},
    )
    assert answer.status_code == 403
    assert (await owner_client.get(path)).json()["attachments"] == before


@pytest.mark.parametrize("headers", OWN_PAGE)
async def test_a_write_from_the_site_itself_or_a_script_passes(
    owner_client: AsyncClient, headers: dict[str, str]
) -> None:
    assert (await owner_client.post(RELOAD, headers=headers)).status_code == 200


async def test_a_page_elsewhere_may_link_to_the_editor(owner_client: AsyncClient) -> None:
    headers = {"sec-fetch-site": "cross-site"}
    assert (await owner_client.get("/api/v1/admin/dives", headers=headers)).status_code == 200


@pytest.mark.parametrize("headers", ELSEWHERE)
async def test_another_site_cannot_sign_the_owner_out(
    owner_client: AsyncClient, state: AuthState, headers: dict[str, str]
) -> None:
    answer = await owner_client.post(LOGOUT, headers=headers)
    assert answer.status_code == 403
    assert "set-cookie" not in answer.headers
    assert (await owner_client.get("/api/v1/auth/me")).status_code == 200


@pytest.mark.parametrize("headers", OWN_PAGE)
async def test_the_sites_own_sign_out_works(
    owner_client: AsyncClient, headers: dict[str, str]
) -> None:
    answer = await owner_client.post(LOGOUT, headers=headers)
    assert answer.status_code == 204
    assert get_settings().SESSION_COOKIE_NAME in answer.headers["set-cookie"]
