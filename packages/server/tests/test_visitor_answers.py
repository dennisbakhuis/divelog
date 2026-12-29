"""No answer to a visitor holds what only the owner may see.

Every ``GET`` route of the public router has to be listed here, so a new one is checked too.
"""

from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from httpx import AsyncClient

from divelog_server.api.v1 import public
from divelog_server.services.auth import hash_token
from divelog_server.store.files import write_json, write_markdown
from divelog_server.store.state import AuthState, DiveMark, SignInvite

API = "/api/v1/dive"
TOKEN = "visitor-test-token"

SITE_LAT, SITE_LON = 44.1234567, 1.5432109
MAP_LAT, MAP_LON = 44.7654321, 1.8765432
OPEN_LAT = 45.2468135

POSITION = (str(SITE_LAT), str(SITE_LON), str(MAP_LAT), str(MAP_LON))
REFERENCE = ("secretsurvey", "SURVEYTITLE", "SURVEYSOURCE", "SURVEYWARNING")
NODE = ("OSM node/987654321",)
LOGGED = ("RAWPLACE", "RAWAREA")
GAS = ("RAWGAS",)
NEVER = POSITION + REFERENCE + NODE + LOGGED + GAS

MAPPED = (str(SITE_LAT), str(MAP_LAT), "secretsurvey", "SURVEYTITLE", *NODE)
TEXT = ("RAWPLACE", "RAWAREA", "RAWGAS")
LISTS_UNLINKED = TEXT

ROUTES: dict[str, tuple[str, tuple[str, ...]]] = {
    "/stats": ("/stats", ()),
    "/summary": ("/summary", ()),
    "/timeline": ("/timeline", ()),
    "/dives": ("/dives", LISTS_UNLINKED),
    "/dives/{number}": ("/dives/11", (*MAPPED, "RAWGAS", "RAWPLACE")),
    "/sign/{token}": (f"/sign/{TOKEN}", ()),
    "/sites": ("/sites", MAPPED),
    "/sites/{slug}": ("/sites/hidden-spring", (*MAPPED, "RAWGAS")),
    "/regions": ("/regions", ()),
    "/regions/{region_id}": ("/regions/hidden-region", ()),
    "/trips": ("/trips", ()),
    "/trips/{slug}": ("/trips/visitor-trip", LISTS_UNLINKED),
    "/people": ("/people", ()),
    "/people/{slug}": ("/people/kim", LISTS_UNLINKED),
    "/gear": ("/gear", ()),
}


def _dive(root: Path, number: int, **meta: object) -> None:
    payload = {
        "number": number,
        "date": "2025-06-01",
        "time_in": f"{number}:00",
        "duration_min": 40,
        "max_depth_m": 20,
        "country": "FRA",
        "people": ["kim_de_boer"],
        "visibility": "public",
        **meta,
    }
    write_markdown(root / "dives" / f"{number:05d}.md", payload, "")


def invite_for(number: int, day: str, time_in: str, minutes: float, depth: float) -> SignInvite:
    """A live sign invite of Kim for the dive with these facts."""
    return SignInvite(
        dive=number,
        person="kim_de_boer",
        email="kim@example.com",
        created_at=datetime.now(UTC),
        expires_at=datetime.now(UTC) + timedelta(days=1),
        mark=DiveMark(
            day=date.fromisoformat(day),
            time_in=time_in,
            duration_min=minutes,
            max_depth_m=depth,
        ),
    )


@pytest.fixture(autouse=True)
def hidden_things(fresh_data: None, tmp_path: Path, state: AuthState) -> None:
    """A ``region_only`` site with a drawn and a reference map, and a dive without a site."""
    root = tmp_path / "data"
    write_markdown(
        root / "regions" / "hidden-region.md",
        {"region": "hidden-region", "name": "Hidden region", "country": "FRA"},
        "",
    )
    write_markdown(
        root / "sites" / "hidden-spring.md",
        {
            "site_id": "hidden-spring",
            "name": "Hidden Spring",
            "region": "hidden-region",
            "country": "FRA",
            "type": "cave",
            "lat": SITE_LAT,
            "lon": SITE_LON,
            "location_visibility": "region_only",
            "geo_source": NODE[0],
            "maps": ["reference:secretsurvey/plan.png"],
            "reference_maps": ["reference:secretsurvey/plan.png"],
            "default_map": "reference:secretsurvey/plan.png",
        },
        "",
    )
    write_json(
        root / "maps" / "reference" / "index.json",
        {
            "maps": [
                {
                    "file": "secretsurvey/plan.png",
                    "title": "SURVEYTITLE",
                    "site_ids": ["hidden-spring"],
                    "source": "SURVEYSOURCE",
                    "warning": "SURVEYWARNING",
                    "public": False,
                }
            ]
        },
    )
    write_json(
        root / "maps" / "drawn" / "hidden-spring-1.json",
        {
            "version": 3,
            "kind": "stickmap",
            "id": "hidden-spring-1",
            "site_id": "hidden-spring",
            "revision": 1,
            "origin": {"lat": MAP_LAT, "lon": MAP_LON},
            "underlay": {"ref": "reference:secretsurvey/plan.png"},
        },
    )
    write_markdown(
        root / "trips" / "visitor-trip.md",
        {"slug": "visitor-trip", "start_date": "2025-06-01", "end_date": "2025-06-02"},
        "",
    )
    _dive(root, 10, site_name_raw="RAWPLACE", area_raw="RAWAREA")
    _dive(root, 11, site="hidden-spring", gas_raw="RAWGAS")
    _dive(root, 12, site_name_raw="RAWPLACE", area_raw="RAWAREA")
    _dive(root, 13, date="2025-07-01", map_annotation={"map_id": "hidden-spring-1"})
    state.sign_invites[hash_token(TOKEN)] = invite_for(11, "2025-06-01", "11:00", 40, 20)


def test_every_public_route_is_checked() -> None:
    routes = {r.path for r in public.router.routes if "GET" in r.methods}  # type: ignore[attr-defined]
    assert routes == set(ROUTES)


@pytest.mark.parametrize("route", ROUTES)
async def test_visitor_answer_holds_nothing_of_the_owner(
    route: str, client: AsyncClient, owner_client: AsyncClient
) -> None:
    path, owner_sees = ROUTES[route]
    response = await client.get(API + path)
    assert response.status_code == 200, response.text
    assert [s for s in NEVER if s in response.text] == []
    owned = await owner_client.get(API + path)
    assert owned.status_code == 200, owned.text
    assert [s for s in owner_sees if s not in owned.text] == []


async def test_visitor_keeps_the_origin_of_an_exact_site(
    client: AsyncClient, tmp_path: Path
) -> None:
    write_json(
        tmp_path / "data" / "maps" / "drawn" / "ressel-1.json",
        {
            "id": "ressel-1",
            "site_id": "ressel",
            "revision": 1,
            "origin": {"lat": OPEN_LAT, "lon": 1.9},
            "underlay": {"ref": "upload:scan"},
        },
    )
    site = (await client.get(f"{API}/sites/ressel")).json()["site"]
    drawn = site["maps"][0]["drawn"]
    assert drawn["origin"] == {"lat": OPEN_LAT, "lon": 1.9}
    assert drawn["underlay"] is None
    assert site["geo_source"] is None


async def test_owner_keeps_origin_underlay_and_the_logged_names(
    owner_client: AsyncClient,
) -> None:
    dive = (await owner_client.get(f"{API}/dives/11")).json()
    assert dive["map"]["origin"] == {"lat": MAP_LAT, "lon": MAP_LON}
    assert dive["map"]["underlay"]["ref"] == "reference:secretsurvey/plan.png"
    assert dive["gas_raw"] == "RAWGAS"
    assert dive["site"]["default_map"] == "reference:secretsurvey/plan.png"
    assert dive["prev_site_name"] == "RAWPLACE"
    assert {d["site_name"] for d in dive["same_day"]} == {"RAWPLACE"}
    edited = (await owner_client.get("/api/v1/admin/dives/11")).json()
    assert edited["gas_raw"] == "RAWGAS"


async def test_the_map_a_dive_is_drawn_on_hides_the_same(
    client: AsyncClient, owner_client: AsyncClient
) -> None:
    shown = (await client.get(f"{API}/dives/13")).json()["map"]
    assert shown["id"] == "hidden-spring-1"
    assert shown["origin"] is None and shown["underlay"] is None
    assert (await owner_client.get(f"{API}/dives/13")).json()["map"]["origin"] is not None
