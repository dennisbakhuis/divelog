"""Overlays over HTTP: earlier maps from git, what follows, what needs a look, and saving."""

import json
import os
import subprocess
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from divelog_server.core import deps
from divelog_server.core.config import get_settings
from divelog_server.main import create_app
from divelog_server.schemas.overlay import OldMapOut
from divelog_server.schemas.sitemap import DiveMapAnnotation
from divelog_server.services import auth as auth_service
from divelog_server.services import overlays
from divelog_server.services.overlay_place import Drawing, place_overlay
from divelog_server.store.files import replace_key, write_json
from divelog_server.store.models import DiveRecord, SiteMapRecord
from divelog_server.store.store import Store
from divelog_server.store.validate import validate_log
from tests.commons_repos import git
from tests.logbuilder import dive, site

ADMIN = "/api/v1/admin"
PUBLIC = "/api/v1/dive"
MAP = "fra-overlay-1"
SITE = "fra-overlay"
STATIONS = {"a": (0, 0), "b": (30, 0), "c": (60, 0), "d": (90, 0), "e": (60, 40)}
LINES = ["a-b", "b-c", "c-d", "c-e"]


def drawing(
    stations: dict[str, tuple[float, float]], lines: list[str], **extra: Any
) -> dict[str, Any]:
    return {
        "version": 3,
        "kind": "stickmap",
        "title": "Overlay cave",
        "nodes": [{"id": i, "x": x, "y": y} for i, (x, y) in stations.items()],
        "edges": [dict(zip(("from", "to"), line.split("-"), strict=True)) for line in lines],
        **extra,
    }


def overlay(*route: str, **extra: Any) -> dict[str, Any]:
    legs = [dict(zip(("from", "to"), leg.split("-"), strict=True)) for leg in route]
    return {"map_id": MAP, "revision": 1, "route": legs, **extra}


def drawn(*stations: str) -> dict[str, Any]:
    points = [
        {"x": x, "y": y, "node": station} for station in stations for x, y in [STATIONS[station]]
    ]
    return overlay(parts=[{"id": "1", "points": points}])


@pytest.fixture
def root() -> Path:
    """The log with a cave of five stations and four dives in it, under git."""
    root = Path(os.environ["DATA_ROOT"])
    site(root, SITE, name="Overlay cave", country="FRA", type="cave", lat=44.12345, lon=1.54321)
    origin = {"lat": 44.12345, "lon": 1.54321}
    stored = drawing(STATIONS, LINES, origin=origin, id=MAP, site_id=SITE, sort=0, revision=1)
    write_json(root / "maps" / "drawn" / f"{MAP}.json", stored)
    dive(root, 901, SITE, date="2024-02-01", map_annotation=overlay("a-b", "b-c", turn="c"))
    dive(root, 902, SITE, date="2024-02-02", map_annotation=drawn("a", "b", "c", "e"))
    dive(root, 903, SITE, date="2024-02-03", map_annotation=drawn("c", "d"), visibility="private")
    dive(root, 904, SITE, date="2024-02-04")
    return root


@pytest.fixture
def under_git(root: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    git(root, "init", "-q", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "log")
    monkeypatch.setenv("GIT_ENABLED", "true")
    monkeypatch.setenv("GIT_AUTHOR_NAME", "Sam")
    get_settings.cache_clear()
    deps.reset_store()
    return root


@pytest_asyncio.fixture
async def owner(root: Path) -> AsyncIterator[AsyncClient]:
    token = await auth_service.create_session(deps.get_state(), "owner@example.com", "pytest")
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test") as c:
        c.cookies.set(get_settings().SESSION_COOKIE_NAME, token)
        yield c


@pytest_asyncio.fixture
async def visitor(root: Path) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=create_app()), base_url="http://test") as c:
        yield c


async def save(client: AsyncClient, data: dict[str, Any], **extra: Any) -> dict[str, Any]:
    answer = await client.put(f"{ADMIN}/maps/{MAP}", json={"data": data, **extra})
    assert answer.status_code == 200, answer.text
    return dict(answer.json())


WITHOUT_B = drawing({k: v for k, v in STATIONS.items() if k != "b"}, ["a-c", "c-d", "c-e"])
WITHOUT_E = drawing({k: v for k, v in STATIONS.items() if k != "e"}, ["a-b", "b-c", "c-d"])
MOVED = drawing({**STATIONS, "b": (30, 9)}, LINES)
ANEW = drawing({f"n{i}": (i * 17 % 50, i * 29 % 70) for i in range(8)}, ["n0-n1", "n1-n2"])


async def test_the_versions_of_a_map_come_from_git(under_git: Path, owner: AsyncClient) -> None:
    await save(owner, MOVED, note="Moved the second station")
    await save(owner, WITHOUT_B)
    versions = (await owner.get(f"{ADMIN}/maps/{MAP}/versions")).json()
    assert [(v["revision"], v["note"], v["current"]) for v in versions] == [
        (3, "Updated the drawing", True),
        (2, "Moved the second station", False),
        (1, "log", False),
    ]
    assert all(v["date"] and v["author"] for v in versions)
    first = (await owner.get(f"{ADMIN}/maps/{MAP}/versions/1")).json()
    assert {n["id"]: (n["x"], n["y"]) for n in first["nodes"]} == STATIONS
    assert (await owner.get(f"{ADMIN}/maps/{MAP}/versions/9")).status_code == 404
    assert (await owner.get(f"{ADMIN}/maps/nothing/versions")).status_code == 404


async def test_bringing_a_version_back_is_a_new_revision(
    under_git: Path, owner: AsyncClient
) -> None:
    await save(owner, WITHOUT_B)
    back = await owner.post(f"{ADMIN}/maps/{MAP}/versions/1/restore")
    assert back.status_code == 200, back.text
    out = back.json()
    assert out["revision"] == 3
    assert {n["id"] for n in out["nodes"]} == set(STATIONS)
    assert out["changelog"][0]["note"] == "Brought back version 1"
    assert (await owner.get(f"{PUBLIC}/dives/901")).json()["overlay"]["state"] == "as-drawn"
    same = (await owner.post(f"{ADMIN}/maps/{MAP}/versions/3/restore")).json()
    assert same["revision"] == 3


async def test_a_renamed_station_is_followed_back(under_git: Path, owner: AsyncClient) -> None:
    other = {("x" if k == "b" else k): v for k, v in STATIONS.items()}
    named = drawing(other, ["a-x", "x-c", "c-d", "c-e"])
    await save(owner, named, renamed_nodes={"b": "x"})
    assert (await owner.get(f"{PUBLIC}/dives/901")).json()["overlay"]["state"] != "look"
    body = {"map_annotation": {**overlay("a-x", "x-c"), "revision": 2}}
    assert (await owner.put(f"{ADMIN}/dives/904/map-annotation", json=body)).status_code == 200
    await owner.post(f"{ADMIN}/maps/{MAP}/versions/1/restore")
    for number in (901, 904):
        out = (await owner.get(f"{PUBLIC}/dives/{number}")).json()
        assert out["overlay"]["state"] != "look", number


async def test_a_log_without_git_has_no_versions(owner: AsyncClient) -> None:
    await save(owner, WITHOUT_B)
    assert (await owner.get(f"{ADMIN}/maps/{MAP}/versions")).json() == []
    assert (await owner.get(f"{ADMIN}/maps/{MAP}/versions/1")).status_code == 404
    out = (await owner.get(f"{PUBLIC}/dives/901")).json()
    assert out["overlay"]["was"]["known"] is False


async def test_a_dive_comes_with_what_placing_needs(under_git: Path, owner: AsyncClient) -> None:
    before = (await owner.get(f"{PUBLIC}/dives/901")).json()
    assert before["overlay"] == {"state": "as-drawn", "reason": "", "was": None, "old_map": False}
    assert "overlay" not in (await owner.get(f"{PUBLIC}/dives/904")).json()
    await save(owner, MOVED)
    file = under_git / "dives" / "00901.md"
    text = file.read_bytes()
    after = (await owner.get(f"{PUBLIC}/dives/901")).json()
    assert after["overlay"]["state"] == "follows"
    assert {n["id"] for n in after["overlay"]["was"]["nodes"]} >= {"a", "b", "c"}
    assert file.read_bytes() == text, "a dive is not rewritten because its map changed"
    routes = (await owner.get(f"{PUBLIC}/sites/{SITE}")).json()["routes"]
    assert {r["number"]: r["overlay"]["state"] for r in routes}[901] == "follows"


async def test_a_map_drawn_anew_shows_the_dive_on_the_old_one(
    under_git: Path, owner: AsyncClient, visitor: AsyncClient
) -> None:
    await save(owner, ANEW)
    for client in (owner, visitor):
        out = (await client.get(f"{PUBLIC}/dives/901")).json()
        assert (out["overlay"]["state"], out["overlay"]["old_map"]) == ("look", True)
        assert {n["id"] for n in out["map"]["nodes"]} == set(STATIONS)
        assert out["map"]["revision"] == 1


async def test_the_lists_say_which_dives_need_a_look(under_git: Path, owner: AsyncClient) -> None:
    async def looks() -> tuple[list[int], int]:
        listed = (await owner.get(f"{ADMIN}/dives")).json()
        maps = (await owner.get(f"{PUBLIC}/sites/{SITE}")).json()["site"]["maps"]
        return [d["number"] for d in listed if d.get("needs_look")], maps[0]["needs_look"]

    assert await looks() == ([], 0)
    await save(owner, WITHOUT_E)
    assert await looks() == ([902], 1)


async def test_a_visitor_gets_no_count(visitor: AsyncClient) -> None:
    out = (await visitor.get(f"{PUBLIC}/sites/{SITE}")).json()
    assert "needs_look" not in out["site"]["maps"][0]
    assert {r["number"] for r in out["routes"]} == {901, 902}, "903 is private"


async def test_the_preview_says_what_a_save_does_and_saves_nothing(
    under_git: Path, owner: AsyncClient
) -> None:
    file = under_git / "maps" / "drawn" / f"{MAP}.json"
    text = file.read_bytes()
    answer = await owner.post(f"{ADMIN}/maps/{MAP}/changes", json={"data": WITHOUT_E})
    assert answer.status_code == 200, answer.text
    out = answer.json()
    assert (out["follow"], out["look"]) == (2, 1)
    assert [d["number"] for d in out["dives"]] == [902, 901, 903]
    assert out["dives"][0]["reason"]
    assert out["dives"][0]["before"]["state"] == "as-drawn"
    assert out["dives"][0]["after"]["parts"][0]["legs"][-1]["how"] == "drawn"
    assert file.read_bytes() == text
    await save(owner, WITHOUT_E)
    listed = (await owner.get(f"{ADMIN}/maps/{MAP}/dives")).json()
    assert {d["number"]: d["state"] == "look" for d in listed} == {
        901: False,
        902: True,
        903: False,
    }


async def test_saving_an_overlay_leaves_the_rest_of_the_file(
    under_git: Path, owner: AsyncClient
) -> None:
    file = under_git / "dives" / "00902.md"
    before = file.read_text(encoding="utf-8")
    text = before.replace("number: 902\n", "# by hand\nnumber:   902\n") + "\nBody  \n\n\nEnd"
    assert text != before + "\nBody  \n\n\nEnd"
    file.write_text(text, encoding="utf-8")
    git(under_git, "commit", "-q", "-am", "by hand")
    deps.reset_store()
    body = {"map_annotation": drawn("a", "b")}
    saved = await owner.put(f"{ADMIN}/dives/902/map-annotation", json=body)
    assert saved.status_code == 200, saved.text
    after = file.read_text(encoding="utf-8")
    start = text.index("map_annotation:")
    assert after.startswith(text[:start])
    assert after.endswith("\nBody  \n\n\nEnd")
    assert "# by hand\nnumber:   902\n" in after
    log = subprocess.run(
        ["git", "log", "-1", "--format=%s", "--name-only"],
        cwd=under_git,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.split("\n")
    assert log[0] == "Draw the overlay of dive #902"
    assert [line for line in log[1:] if line] == ["dives/00902.md"]
    store = Store(under_git)
    store.load()
    stored = overlays.annotation_of(store.dives[902])
    assert stored and stored.parts and [p.node for p in stored.parts[0].points] == ["a", "b"]
    await owner.put(f"{ADMIN}/dives/902/map-annotation", json={"map_annotation": None})
    assert "map_annotation" not in file.read_text(encoding="utf-8")


async def test_an_overlay_on_another_sites_map_is_refused(owner: AsyncClient) -> None:
    for wrong in (
        {"map_id": "nowhere"},
        {"map_id": "locator"},
        {**drawn("a", "b"), "map_id": "fra-ressel-1"},
    ):
        answer = await owner.put(
            f"{ADMIN}/dives/902/map-annotation", json={"map_annotation": wrong}
        )
        assert answer.status_code == 422
    gone = await owner.put(f"{ADMIN}/dives/999/map-annotation", json={"map_annotation": None})
    assert gone.status_code == 404


async def test_deleting_a_map_names_the_dives_on_it(owner: AsyncClient) -> None:
    refused = await owner.delete(f"{ADMIN}/maps/{MAP}")
    assert refused.status_code == 409
    out = refused.json()
    assert isinstance(out["detail"], str)
    assert [d["number"] for d in out["dives"]] == [901, 902, 903]
    for number in (901, 902, 903):
        await owner.put(f"{ADMIN}/dives/{number}/map-annotation", json={"map_annotation": None})
    assert (await owner.delete(f"{ADMIN}/maps/{MAP}")).status_code == 204


LOCATOR = {
    "map_id": "locator",
    "locator": {"lat": 44.12345, "lon": 1.54321},
    "parts": [{"id": "1", "points": [{"x": 0, "y": 0}, {"x": 5, "y": 5}]}],
}


async def test_a_dive_can_be_drawn_on_the_locator_map(
    owner: AsyncClient, visitor: AsyncClient
) -> None:
    saved = await owner.put(f"{ADMIN}/dives/904/map-annotation", json={"map_annotation": LOCATOR})
    assert saved.status_code == 200, saved.text
    out = (await visitor.get(f"{PUBLIC}/dives/904")).json()
    assert out["map_annotation"]["locator"] == LOCATOR["locator"]
    assert (out["overlay"]["state"], out["annotation_stale"], out["map"]) == (
        "as-drawn",
        False,
        None,
    )


async def test_the_position_of_a_region_only_site_stays_hidden(
    under_git: Path, owner: AsyncClient, visitor: AsyncClient
) -> None:
    await owner.put(f"{ADMIN}/dives/904/map-annotation", json={"map_annotation": LOCATOR})
    await save(owner, {**ANEW, "origin": {"lat": 44.12345, "lon": 1.54321}})
    hidden = await owner.patch(f"{ADMIN}/sites/{SITE}", json={"location_visibility": "region_only"})
    assert hidden.status_code == 200, hidden.text
    for url in (f"{PUBLIC}/dives/904", f"{PUBLIC}/dives/901", f"{PUBLIC}/sites/{SITE}"):
        answer = await visitor.get(url)
        assert answer.status_code == 200
        assert "44.12" not in answer.text, url
        assert "1.543" not in answer.text, url
    assert "44.12345" in (await owner.get(f"{PUBLIC}/dives/904")).text


async def test_a_broken_overlay_does_not_break_the_dive(root: Path, owner: AsyncClient) -> None:
    dive(root, 904, SITE, date="2024-02-04", map_annotation={"map_id": MAP, "parts": [{"id": "1"}]})
    for url in (f"{PUBLIC}/dives/904", f"{ADMIN}/dives/904", f"{ADMIN}/dives"):
        assert (await owner.get(url)).status_code == 200, url
    problems = [p for p in validate_log(root) if "00904" in str(p)]
    assert problems and "map_annotation.parts.0.points" in str(problems[0])


def test_a_file_without_the_new_fields_is_written_as_before(root: Path) -> None:
    old = DiveMapAnnotation.model_validate(
        overlay("a-b", turn="b", pins=[{"id": "p", "x": 1, "y": 2}])
    )
    assert set(old.model_dump(by_alias=True, mode="json")) == {
        "map_id",
        "revision",
        "route",
        "turn",
        "pins",
        "path",
        "turn_at",
        "note",
    }
    assert set(old.model_dump(mode="json")["pins"][0]) == {"id", "x", "y", "note"}


def test_what_a_later_version_marks_is_kept() -> None:
    pin = {"id": "p", "x": 1, "y": 2, "note": "", "kind": "seahorse", "depth": 0, "minute": 0}
    stored = DiveMapAnnotation.model_validate(overlay(pins=[pin])).model_dump(mode="json")
    assert stored["pins"] == [pin]


def test_replacing_a_key_never_touches_another() -> None:
    text = "---\na: 1\nkey:\n- x\n- y\n# about b\nb: 'two'  # two\n---\n\nBody\n"
    assert replace_key(text, "key", ["z"], ["b"]) == text.replace("- x\n- y\n", "- z\n")
    assert replace_key(text, "key", None, ["b"]) == text.replace("key:\n- x\n- y\n", "")
    fresh = replace_key(text, "new", 5, ["b"])
    assert fresh == text.replace("b: 'two'", "new: 5\nb: 'two'")
    assert replace_key("---\n{a: 1, key: 2}\n---\n", "key", 3, []) is None


def sent(part: OldMapOut) -> Drawing:
    return Drawing(
        nodes={n.id: (n.x, n.y) for n in part.nodes},
        edges=[(e.from_, e.to) for e in part.edges],
        lines={s.id: [(p.x, p.y) for p in s.points] for s in part.lines},
        areas={s.id: [(p.x, p.y) for p in s.points] for s in part.areas},
        size=part.size,
    )


def test_the_part_of_the_old_map_that_is_sent_is_enough() -> None:
    old = SiteMapRecord.model_validate(
        {**drawing(STATIONS, LINES), "id": MAP, "site_id": SITE, "revision": 1}
    )
    for data in (MOVED, WITHOUT_B, WITHOUT_E, ANEW):
        now = SiteMapRecord.model_validate(
            {**json.loads(json.dumps(data)), "id": MAP, "site_id": SITE, "revision": 2}
        )
        for raw in (overlay("a-b", "b-c", "c-e"), drawn("a", "b", "c", "e")):
            annotation = DiveMapAnnotation.model_validate(raw)
            part = overlays.old_map_for(annotation, old, now)
            coming = Drawing.of(now, 2, now.renamed_nodes)
            assert place_overlay(coming, annotation, sent(part)) == place_overlay(
                coming, annotation, Drawing.of(old)
            )


def test_the_dive_of_the_record_is_never_changed(root: Path) -> None:
    store = Store(root)
    store.load()
    record: DiveRecord = store.dives[901]
    kept = record.model_dump_json()
    assert overlays.standing(store, record) is overlays.standing(store, record)
    assert record.model_dump_json() == kept
