"""A write never goes over a file that holds something else, such as one that is broken."""

from datetime import date
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient

from divelog_server.store import log_repo
from divelog_server.store.files import read_markdown, write_markdown
from divelog_server.store.log_repo import ConflictError, FileTakenError, Gear
from divelog_server.store.models import DiveRecord
from divelog_server.store.store import Store
from tests.test_import_safety import import_subsurface, subsurface_xml
from tests.test_overlapping_writes import meanwhile

ADMIN = "/api/v1/admin"
BROKEN = "---\nnumber: [\n---\n\nA long story\n"


def broken(store: Store, relative: str) -> Path:
    """Put a file there that no load can read, and load."""
    path = store.root / relative
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(BROKEN)
    store.load()
    return path


DIVE = {"date": "2024-05-05", "duration_min": 3, "max_depth_m": 5}
NEW: dict[str, tuple[str, dict[str, Any]]] = {
    "dives/00004.md": ("dives", DIVE | {"number": 4}),
    "people/robin.md": ("people", {"first_name": "Robin"}),
    "trips/lot.md": ("trips", {"slug": "lot", "name": "Lot"}),
    "regions/nld-north.md": ("regions", {"id": "nld-north", "name": "North", "country": "NLD"}),
    "sites/nld-hole.md": ("sites", {"site_id": "nld-hole", "name": "Hole", "country": "NLD"}),
    "gear/items.json": ("gear/items", {"name": "Reel", "category": "other"}),
}


@pytest.mark.parametrize("relative", NEW)
async def test_a_new_record_is_refused_where_a_broken_file_is(
    owner_client: AsyncClient, store: Store, relative: str
) -> None:
    path = broken(store, relative)
    route, body = NEW[relative]
    response = await owner_client.post(f"{ADMIN}/{route}", json=body)
    assert response.status_code == 409 and relative in response.json()["detail"]
    assert path.read_text() == BROKEN


async def test_a_dive_does_not_move_onto_a_broken_file(
    owner_client: AsyncClient, store: Store
) -> None:
    path = broken(store, "dives/00004.md")
    response = await owner_client.put(f"{ADMIN}/dives/1", json=DIVE | {"number": 4})
    assert response.status_code == 409 and path.read_text() == BROKEN
    assert store.dive_path(1).exists() and 1 in store.dives


async def test_the_next_number_and_an_import_pass_over_a_broken_dive(
    owner_client: AsyncClient, store: Store
) -> None:
    path = broken(store, "dives/00004.md")
    assert store.next_dive_number() == 5
    data = subsurface_xml(site="").replace(b"number='900'", b"number='4'")
    response = await import_subsurface(owner_client, data)
    assert response.status_code == 200, response.text
    assert response.json()["created"] and 4 not in response.json()["created"]
    assert path.read_text() == BROKEN


async def test_a_new_map_gets_an_id_without_a_broken_file(
    owner_client: AsyncClient, store: Store
) -> None:
    path = broken(store, "maps/drawn/ressel-1.json")
    body = {"data": {"kind": "sitemap", "nodes": []}}
    made = await owner_client.post(f"{ADMIN}/sites/ressel/maps", json=body)
    assert made.status_code == 201 and made.json()["id"] != "ressel-1"
    assert path.read_text() == BROKEN


@pytest.mark.parametrize("text", ['{"id": "reel"}', '[{"id": "reel", "name": "Reel"}, {"id": 1}]'])
async def test_gear_that_was_read_in_part_is_not_written_back(store: Store, text: str) -> None:
    path = store.root / "gear" / "items.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(text)
    store.load()

    def change(gear: Gear) -> None:
        gear.setups.clear()

    with pytest.raises(ConflictError):
        await store.update_gear(change, "x")
    assert path.read_text() == text


async def test_a_dive_from_a_file_with_another_number_moves_to_its_own(store: Store) -> None:
    meta, _ = read_markdown(store.dive_path(1))
    write_markdown(store.dive_path(9), meta | {"number": 8}, "Eight")
    store.load()

    def retitle(dive: DiveRecord) -> DiveRecord:
        dive.title = "Later"
        return dive

    await store.update_dive(8, retitle, "x")
    assert store.dive_path(8).exists() and not store.dive_path(9).exists()
    write_markdown(store.dive_path(9), meta | {"number": 7}, "Seven")
    store.load()
    await store.delete_dive(7, "x")
    store.load()
    assert 7 not in store.dives and store.dives[8].title == "Later"


def boom(*args: Any) -> None:
    raise OSError("disk full")


async def test_a_renumber_that_cannot_be_written_keeps_the_dive(
    store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    def renumber(dive: DiveRecord) -> DiveRecord:
        dive.number = 50
        return dive

    with monkeypatch.context() as full:
        full.setattr(log_repo, "write_markdown", boom)
        with pytest.raises(OSError, match="disk full"):
            await store.update_dive(1, renumber, "x")
    assert store.dive_path(1).exists() and set(store.dives) == {1, 2, 3, 4}


@pytest.mark.parametrize("kind", ["person", "site"])
async def test_a_record_that_a_dive_names_meanwhile_is_not_deleted(
    owner_client: AsyncClient, store: Store, kind: str
) -> None:
    body = {"first_name": "Robin"}
    assert (await owner_client.post(f"{ADMIN}/people", json=body)).status_code == 201
    body = {"site_id": "nld-hole", "name": "Hole", "country": "NLD"}
    assert (await owner_client.post(f"{ADMIN}/sites", json=body)).status_code == 201

    async def rival() -> None:
        dive = DiveRecord(number=5, date=date(2024, 5, 5), duration_min=9)
        dive.people, dive.site = ["robin"], "nld-hole"
        await store._write_dive(dive, "x", None)

    path = "people/robin" if kind == "person" else "sites/nld-hole"
    response = await meanwhile(store, owner_client.delete(f"{ADMIN}/{path}"), rival)
    assert response.status_code == 409, response.text
    assert "robin" in store.people and "nld-hole" in store.sites


async def test_an_overlay_without_its_site_is_not_written_over(store: Store) -> None:
    path = store.root / "sites" / "nld-hole.md"
    write_markdown(path, {"site_id": "nld-hole", "extends": "commons", "notes": "Mine"}, "")
    store.load()
    text = path.read_text()
    site = store.sites["ressel"].model_copy(update={"site_id": "nld-hole"}, deep=True)
    with pytest.raises(FileTakenError):
        await store.create_site(site, "x")
    assert path.read_text() == text
