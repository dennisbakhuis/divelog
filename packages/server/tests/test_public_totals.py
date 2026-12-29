"""Private and draft dives change nothing a visitor gets."""

import json
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient

from divelog_server.api.v1 import public
from divelog_server.core import deps
from divelog_server.services.auth import hash_token
from divelog_server.store.files import write_json, write_markdown
from divelog_server.store.state import AuthState
from divelog_server.tools.tiles import placed_sites
from tests.test_visitor_answers import TOKEN, invite_for

API = "/api/v1/dive"
TILES_INDEX = "/media/tiles/index.json"
NEW_SITE = "mex-unseen"
NEW_REGION = "mex-unseen-coast"


def _dive(root: Path, number: int, **meta: object) -> None:
    payload = {
        "number": number,
        "date": "2024-01-01",
        "duration_min": 45,
        "max_depth_m": 20,
        "water_temp_c": 12,
        "visibility": "public",
        **meta,
    }
    write_markdown(root / "dives" / f"{number:05d}.md", payload, "")


def _records(data: Path, commons: Path, media: Path) -> None:
    """What the extra dives point at: it is there with and without them."""
    write_markdown(
        commons / "regions" / f"{NEW_REGION}.md",
        {"region": NEW_REGION, "name": "Unseen coast", "country": "MEX"},
        "",
    )
    write_markdown(
        commons / "sites" / f"{NEW_SITE}.md",
        {
            "site_id": NEW_SITE,
            "name": "Unseen",
            "region": NEW_REGION,
            "country": "MEX",
            "type": "cave",
            "lat": 20.2,
            "lon": -87.4,
        },
        "",
    )
    write_markdown(
        data / "people" / "newbie.md", {"id": "newbie", "slug": "newbie", "first_name": "New"}, ""
    )
    items = json.loads((data / "gear" / "items.json").read_text())
    items.append({"id": "new-scooter", "name": "New scooter", "category": "dpv"})
    write_json(data / "gear" / "items.json", items)
    setups = json.loads((data / "gear" / "setups.json").read_text())
    setups.append({"id": "new-setup", "name": "New setup", "items": ["new-scooter"]})
    write_json(data / "gear" / "setups.json", setups)
    for slug, start, end in (
        ("unseen-trip", "2030-03-01", "2030-03-09"),
        ("seen-trip", "2024-01-01", "2024-01-03"),
    ):
        write_markdown(
            data / "trips" / f"{slug}.md", {"slug": slug, "start_date": start, "end_date": end}, ""
        )
    write_json(
        media / "tiles" / "index.json",
        {
            "archives": [
                {"file": "fra-ressel.pmtiles", "sites": ["ressel"]},
                {"file": "mex-unseen.pmtiles", "sites": [NEW_SITE]},
            ]
        },
    )


def _extra_dives(data: Path) -> None:
    """Private and draft dives that would lead every figure they counted in."""
    usual = {"site": "zeelandbrug", "people": ["kim_de_boer"], "gear_setup": "new-setup"}
    unseen = {
        "site": NEW_SITE,
        "people": ["newbie", "kim_de_boer"],
        "gear_setup": "new-setup",
        "tags": ["wreck", "cave", "dpv"],
        "max_depth_m": 150,
        "duration_min": 400,
        "water_temp_c": 1,
    }
    _dive(data, 901, visibility="private", date="1990-01-01", **unseen)
    _dive(data, 902, visibility="draft", date="1980-01-01", **{**unseen, "max_depth_m": 160})
    _dive(data, 903, visibility="private", date="2030-03-02", **unseen)
    _dive(data, 904, visibility="private", date="2030-03-03", **unseen)
    _dive(data, 905, visibility="draft", date="2040-01-01", **{**unseen, "duration_min": 500})
    _dive(data, 906, visibility="private", time_in="08:00", **usual)
    _dive(data, 907, visibility="draft", time_in="09:00", **usual)


@pytest.fixture
def records(commons_root: Path, tmp_path: Path, state: AuthState) -> Path:
    """The log with a commons, a public dive with gear, and a sign link for it."""
    data = tmp_path / "data"
    _records(data, commons_root, tmp_path / "media")
    _dive(data, 5, site="ressel", people=["kim_de_boer"], gear_setup="new-setup", time_in="12:00")
    deps.reset_store()
    state.sign_invites[hash_token(TOKEN)] = invite_for(5, "2024-01-01", "12:00", 45, 20)
    return data


def _paths() -> list[str]:
    store = deps.get_store()
    values: dict[str, list[str]] = {
        "/sites/{slug}": sorted(store.sites),
        "/regions/{region_id}": sorted(store.regions),
        "/trips/{slug}": sorted(store.trips_owner.trips),
        "/people/{slug}": sorted(store.person_by_slug),
        "/dives/{number}": [str(n) for n, d in store.dives.items() if d.visibility == "public"],
        "/sign/{token}": [TOKEN],
    }
    routes = [r.path for r in public.router.routes if "GET" in r.methods]  # type: ignore[attr-defined]
    paths = [TILES_INDEX]
    for route in routes:
        if "{" not in route:
            paths.append(API + route)
            continue
        head = route[: route.index("{")]
        paths += [f"{API}{head}{value}" for value in values[route]]
    return paths


async def _answers(client: AsyncClient, paths: list[str]) -> dict[str, tuple[int, Any]]:
    answers = {}
    for path in paths:
        response = await client.get(path)
        answers[path] = (response.status_code, response.json())
    return answers


async def test_visitor_answers_ignore_private_and_draft_dives(
    records: Path, client: AsyncClient, owner_client: AsyncClient
) -> None:
    without = _paths()
    before = await _answers(client, without)
    _extra_dives(records)
    deps.get_store().load()
    paths = _paths()
    assert set(without) <= set(paths)
    after = await _answers(client, paths)
    assert not [p for p in without if after[p] != before[p]]
    assert {p for p in paths if p not in without} == {f"{API}/trips/unseen-trip"}
    assert after[f"{API}/trips/unseen-trip"][0] == 404
    assert after[f"{API}/people/newbie"][0] == 404
    assert [a["file"] for a in after[TILES_INDEX][1]["archives"]] == ["fra-ressel.pmtiles"]
    owned = await owner_client.get(f"{API}/stats")
    assert owned.json()["total_dives"] > after[f"{API}/stats"][1]["total_dives"]


@pytest.mark.parametrize("route", ["stats", "gear", "sites"])
async def test_owner_figures_count_private_dives_and_stay_out_of_shared_caches(
    route: str, records: Path, client: AsyncClient, owner_client: AsyncClient
) -> None:
    _extra_dives(records)
    deps.get_store().load()
    seen = await client.get(f"{API}/{route}")
    owned = await owner_client.get(f"{API}/{route}")
    assert owned.json() != seen.json()
    assert seen.headers["Cache-Control"].startswith("public")
    assert owned.headers["Cache-Control"] == "private, no-store"
    assert owned.headers["Vary"] == "Cookie"


def test_no_tiles_are_cut_for_a_commons_site_without_public_dives(records: Path) -> None:
    _extra_dives(records)
    store = deps.get_store()
    store.load()
    assert NEW_SITE not in {site_id for site_id, _, _ in placed_sites(store)}
    _dive(records, 908, site=NEW_SITE)
    store.load()
    assert NEW_SITE in {site_id for site_id, _, _ in placed_sites(store)}


async def test_owner_counts_leave_drafts_out(records: Path, owner_client: AsyncClient) -> None:
    _extra_dives(records)
    deps.get_store().load()
    assert (await owner_client.get(f"{API}/stats")).json()["total_dives"] == 8
    gear = (await owner_client.get(f"{API}/gear")).json()
    assert {s["id"]: s["dive_count"] for s in gear["setups"]}["new-setup"] == 5
    assert {i["id"]: i["dive_count"] for i in gear["items"]}["new-scooter"] == 5
