"""Two requests at once: a write changes the record as it is then, not as it was read before."""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import date
from typing import Any

import pytest
from httpx import AsyncClient, Response

from divelog_server.services.storage import get_storage
from divelog_server.store.files import read_markdown
from divelog_server.store.models import (
    DiveRecord,
    GearItemRecord,
    MediaRef,
    PersonRecord,
    SiteRecord,
    TripRecord,
)
from divelog_server.store.store import Store
from tests.test_import_safety import import_subsurface, subsurface_xml
from tests.test_media import jpeg

ADMIN = "/api/v1/admin"
PHOTO = MediaRef(id="photo-1", key="2024/01/photo-1.jpg", kind="photo", public=True)


async def queued(store: Store, tasks: list[asyncio.Task[Response]]) -> None:
    """Wait until every request stands before the write lock, or is done."""
    async with asyncio.timeout(10):
        while len(store.lock._waiters or ()) < sum(not t.done() for t in tasks):
            await asyncio.sleep(0.005)


async def meanwhile(
    store: Store, request: Awaitable[Response], rival: Callable[[], Awaitable[None]]
) -> Response:
    """The answer to ``request`` when ``rival`` writes while it waits for its turn."""
    async with store.lock:
        task = asyncio.ensure_future(request)
        await queued(store, [task])  # type: ignore[list-item]
        await rival()
    return await task


async def test_publishing_leaves_a_draft_as_it_is_by_then(
    owner_client: AsyncClient, client: AsyncClient, store: Store
) -> None:
    for number in (5, 6, 7):
        draft = DiveRecord(number=number, date=date(2024, 5, number), duration_min=40)
        draft.visibility, draft.body_md = "draft", "names somebody"
        await store.save_dive(draft, "draft")

    async def rival() -> None:
        store.dive_path(5).unlink()
        del store.dives[5]
        private = store.dives[6].model_copy(update={"visibility": "private"})
        await store._write_dive(private, "private", 6)
        edited = store.dives[7].model_copy(update={"body_md": "names nobody"})
        await store._write_dive(edited, "edited", 7)

    request = owner_client.post(f"{ADMIN}/dives/publish", json={"numbers": [5, 6, 7]})
    response = await meanwhile(store, request, rival)
    assert response.json() == {"published": [7], "unchanged": [5, 6]}
    assert 5 not in store.dives and not store.dive_path(5).exists()
    assert store.dives[6].visibility == "private"
    page = (await client.get("/api/v1/dive/dives/7")).text
    assert "names nobody" in page and "somebody" not in page


async def with_photo(store: Store, kind: str) -> None:
    """Give Kim, the site ressel or a gear item the photo."""
    if kind == "person":
        person = store.people["kim_de_boer"].model_copy(deep=True)
        person.media, person.avatar = [PHOTO.model_copy()], PHOTO.id
        await store.save_person(person, "photo")
    elif kind == "site":
        site = store.sites["ressel"].model_copy(deep=True)
        site.media = [PHOTO.model_copy()]
        await store.save_site(site, "photo")
    else:

        def add(gear: Any) -> None:
            gear.items["reel"] = GearItemRecord(id="reel", name="Reel", media=[PHOTO.model_copy()])

        await store.update_gear(add, "reel")


async def hide_or_rename(store: Store, kind: str) -> None:
    """The write that comes in between, by somebody who holds the lock."""
    if kind == "person":
        kim = store.people["kim_de_boer"].model_copy(update={"display": "hidden"}, deep=True)
        await store._write_person(kim, "hide")
    elif kind == "site":
        site = store.sites["ressel"].model_copy(
            update={"location_visibility": "region_only"}, deep=True
        )
        await store._write_site(site, "hide")
    else:
        reel = store.gear_items["reel"].model_copy(update={"name": "Spool"}, deep=True)
        store.gear_items = {"reel": reel}


@pytest.mark.parametrize("action", ["patch", "delete"])
@pytest.mark.parametrize("kind", ["person", "site", "gear"])
async def test_changing_an_attachment_keeps_what_was_saved_meanwhile(
    owner_client: AsyncClient, store: Store, kind: str, action: str
) -> None:
    await with_photo(store, kind)
    path = f"{ADMIN}/attachments/{PHOTO.id}"
    request = (
        owner_client.patch(path, json={"caption": "New"})
        if action == "patch"
        else owner_client.delete(path)
    )
    response = await meanwhile(store, request, lambda: hide_or_rename(store, kind))
    assert response.status_code == (200 if action == "patch" else 204), response.text
    record = {
        "person": store.people["kim_de_boer"],
        "site": store.sites["ressel"],
        "gear": store.gear_items.get("reel"),
    }[kind]
    assert record is not None
    assert [m.caption for m in record.media] == (["New"] if action == "patch" else [])
    assert store.people["kim_de_boer"].display == (
        "hidden" if kind == "person" else "alias-or-first"
    )
    if kind == "site":
        assert store.sites["ressel"].location_visibility == "region_only"
        assert read_markdown(store.site_path("ressel"))[0]["location_visibility"] == "region_only"
    if kind == "gear":
        assert store.gear_items["reel"].name == "Spool"


@pytest.mark.parametrize("gone", [False, True])
async def test_an_avatar_upload_keeps_what_was_saved_meanwhile(
    owner_client: AsyncClient, store: Store, monkeypatch: pytest.MonkeyPatch, gone: bool
) -> None:
    storing, go_on = asyncio.Event(), asyncio.Event()
    storage = get_storage()
    real_put = storage.put
    keys: list[str] = []

    async def held_put(key: str, data: bytes, content_type: str) -> None:
        keys.append(key)
        storing.set()
        await go_on.wait()
        await real_put(key, data, content_type)

    monkeypatch.setattr(storage, "put", held_put)
    files = {"file": ("a.jpg", jpeg(), "image/jpeg")}
    upload = asyncio.create_task(owner_client.post(f"{ADMIN}/people/ghost/avatar", files=files))
    await storing.wait()
    if gone:
        await store.delete_person("ghost", "delete")
    else:
        body = {"first_name": "Ghost", "display": "hidden", "email": "new@example.com"}
        assert (await owner_client.put(f"{ADMIN}/people/ghost", json=body)).status_code == 200
    go_on.set()
    response = await upload
    if gone:
        assert response.status_code == 404
        assert "ghost" not in store.people and not store.person_path("ghost").exists()
        for key in keys:
            assert await storage.get(key) is None
        return
    assert response.status_code == 201, response.text
    person = store.people["ghost"]
    assert (person.display, person.email) == ("hidden", "new@example.com")
    assert person.avatar == response.json()["id"] == person.media[0].id


async def test_a_photo_does_not_go_to_the_dive_that_got_the_number_during_the_upload(
    owner_client: AsyncClient, store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    storing, go_on = asyncio.Event(), asyncio.Event()
    storage = get_storage()
    real_put = storage.put
    keys: list[str] = []

    async def held_put(key: str, data: bytes, content_type: str) -> None:
        keys.append(key)
        storing.set()
        await go_on.wait()
        await real_put(key, data, content_type)

    monkeypatch.setattr(storage, "put", held_put)
    files = {"file": ("a.jpg", jpeg(), "image/jpeg")}
    upload = asyncio.create_task(owner_client.post(f"{ADMIN}/dives/1/attachments", files=files))
    await storing.wait()
    before = {n: list(store.dives[n].media) for n in (1, 2)}
    texts = [store.dive_path(n).read_text() for n in (1, 2)]
    store.dive_path(2).write_text(texts[0].replace("number: 1\n", "number: 2\n"))
    store.dive_path(1).write_text(texts[1].replace("number: 2\n", "number: 1\n"))
    await store.reload()
    go_on.set()
    assert (await upload).status_code == 409
    assert (store.dives[2].media, store.dives[1].media) == (before[1], before[2])
    for key in keys:
        assert await storage.get(key) is None


async def test_a_gear_photo_keeps_what_was_saved_meanwhile(
    owner_client: AsyncClient, store: Store
) -> None:
    await with_photo(store, "gear")
    files = {"file": ("a.jpg", jpeg(), "image/jpeg")}
    request = owner_client.post(f"{ADMIN}/gear/items/reel/photo", files=files)
    response = await meanwhile(store, request, lambda: hide_or_rename(store, "gear"))
    assert response.status_code == 201, response.text
    reel = store.gear_items["reel"]
    assert reel.name == "Spool" and [m.id for m in reel.media] == [response.json()["id"]]


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("people/kim_de_boer", {"first_name": "Kim", "last_name": "de Boer"}),
        ("sites/ressel", {"site_id": "ressel", "name": "Ressel"}),
        ("gear/items/reel", {"name": "Reel", "category": "other"}),
    ],
)
async def test_saving_a_form_keeps_a_photo_added_meanwhile(
    owner_client: AsyncClient, store: Store, path: str, body: dict[str, Any]
) -> None:
    await with_photo(store, "gear")
    second = PHOTO.model_copy(update={"id": "photo-2"})

    async def rival() -> None:
        kim = store.people["kim_de_boer"].model_copy(update={"media": [second]}, deep=True)
        await store._write_person(kim, "photo")
        site = store.sites["ressel"].model_copy(update={"media": [second]}, deep=True)
        await store._write_site(site, "photo")
        reel = store.gear_items["reel"].model_copy(update={"media": [second]}, deep=True)
        store.gear_items = {"reel": reel}

    response = await meanwhile(store, owner_client.put(f"{ADMIN}/{path}", json=body), rival)
    assert response.status_code == 200, response.text
    for record in (store.people["kim_de_boer"], store.sites["ressel"], store.gear_items["reel"]):
        assert [m.id for m in record.media] == ["photo-2"]


async def test_choosing_a_default_map_keeps_a_position_hidden_meanwhile(
    owner_client: AsyncClient, store: Store
) -> None:
    request = owner_client.patch(f"{ADMIN}/sites/ressel", json={"default_map": "osm"})
    response = await meanwhile(store, request, lambda: hide_or_rename(store, "site"))
    assert response.status_code == 200, response.text
    assert store.sites["ressel"].default_map == "osm"
    assert store.sites["ressel"].location_visibility == "region_only"


async def test_saving_a_trip_keeps_what_was_saved_meanwhile(
    owner_client: AsyncClient, store: Store
) -> None:
    await store.save_trip(TripRecord(slug="lot", name="Lot"), "add")

    async def rival() -> None:
        await store._write_trip(TripRecord(slug="lot", name="Lot", merge=["lot-2024-01"]), "merge")

    body = {"slug": "lot", "name": "Lot again"}
    response = await meanwhile(store, owner_client.put(f"{ADMIN}/trips/lot", json=body), rival)
    assert response.status_code == 200, response.text
    assert store.trips["lot"].name == "Lot again" and store.trips["lot"].merge == ["lot-2024-01"]


NEW_RECORDS: dict[str, dict[str, Any]] = {
    "people": {"first_name": "Robin"},
    "trips": {"slug": "lot", "name": "Lot"},
    "regions": {"id": "nld-north", "name": "North", "country": "NLD"},
    "gear/items": {"name": "Reel", "category": "other"},
    "gear/setups": {"slug": "wing", "name": "Wing"},
}


@pytest.mark.parametrize("path", NEW_RECORDS)
async def test_two_new_records_with_one_id_make_one_record(
    owner_client: AsyncClient, store: Store, path: str
) -> None:
    async with store.lock:
        tasks = [
            asyncio.create_task(owner_client.post(f"{ADMIN}/{path}", json=NEW_RECORDS[path]))
            for _ in range(2)
        ]
        await queued(store, tasks)
    statuses = [response.status_code for response in await asyncio.gather(*tasks)]
    assert sorted(statuses) == ([201, 201] if path == "gear/items" else [201, 409])
    assert path != "gear/items" or len(store.gear_items) == 2


async def test_two_new_maps_at_once_get_two_ids_and_two_edits_two_revisions(
    owner_client: AsyncClient, store: Store
) -> None:
    async def both(method: str, path: str) -> list[Response]:
        nodes = [{"id": "w", "x": x, "y": 5, "type": "wreck"} for x in (10, 20)]
        bodies = [{"data": {"kind": "sitemap", "nodes": [node]}} for node in nodes]
        async with store.lock:
            tasks = [
                asyncio.create_task(owner_client.request(method, path, json=body))
                for body in bodies
            ]
            await queued(store, tasks)
        return list(await asyncio.gather(*tasks))

    made = [r.json()["id"] for r in await both("POST", f"{ADMIN}/sites/ressel/maps")]
    assert len(set(made)) == 2 and set(made) <= set(store.maps)
    before = store.maps[made[0]].revision
    edits = await both("PUT", f"{ADMIN}/maps/{made[0]}")
    assert all(r.status_code == 200 for r in edits)
    changes = sum(r.json()["revision"] > before for r in edits)
    assert store.maps[made[0]].revision == before + changes
    assert len({e.revision for e in store.maps[made[0]].changelog}) == changes


def test_records_are_copies_until_they_are_written(store: Store) -> None:
    """A change that is refused leaves nothing behind in memory."""

    async def refused() -> None:
        def change(record: Any) -> Any:
            record.media.append(PHOTO)
            raise LookupError

        for update, key in (
            (store.update_person, "kim_de_boer"),
            (store.update_site, "ressel"),
        ):
            with pytest.raises(LookupError):
                await update(key, change, "no")  # type: ignore[operator]

    asyncio.run(refused())
    people: PersonRecord = store.people["kim_de_boer"]
    site: SiteRecord = store.sites["ressel"]
    assert people.media == [] and all(m.id != PHOTO.id for m in site.media)


async def test_an_import_never_writes_over_a_site_made_meanwhile(
    owner_client: AsyncClient, store: Store
) -> None:
    async def rival() -> None:
        await store._write_site(SiteRecord(site_id="xxx-nowhere-hole", name="Mine"), "mine")

    data = subsurface_xml(site="<site uuid='abc' name='Nowhere Hole'/>")
    response = await meanwhile(store, import_subsurface(owner_client, data), rival)
    assert response.status_code == 200, response.text
    assert store.sites["xxx-nowhere-hole"].name == "Mine"
    made = response.json()["sites"][0]["site_id"]
    assert made != "xxx-nowhere-hole" and store.sites[made].name == "Nowhere Hole"
