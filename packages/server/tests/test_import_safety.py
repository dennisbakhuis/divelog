"""What an import of a stranger's file cannot do: leave its folder, replace or publish things
that are there, break the public pages or use up the memory."""

import asyncio
import gzip
import json
import sqlite3
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient, Response
from lxml import etree

from divelog_server.importers import (
    shearwater,
    shearwater_cloud,
    shearwater_pnf,
    subsurface,
    xml_stream,
)
from divelog_server.services.storage import get_storage
from divelog_server.store.models import DiveRecord
from divelog_server.store.store import Store
from tests.test_shearwater_cloud import Log, cloud_db, pnf_log, upload

ADMIN = "/api/v1/admin"
PERDIX = (Path(__file__).parent / "fixtures" / "perdix_sample.xml").read_bytes()
SAMPLES = "<sample time='1:00 min' depth='8.5 m'/><sample time='2:00 min' depth='9.0 m'/>"


def perdix(**replace: str) -> bytes:
    """The Perdix fixture with the text of some elements replaced."""
    encoding = "utf-16" if PERDIX.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8"
    text = PERDIX.decode(encoding)
    for tag, value in replace.items():
        head, _, rest = text.partition(f"<{tag}>")
        _, _, tail = rest.partition(f"</{tag}>")
        text = f"{head}<{tag}>{value}</{tag}>{tail}"
    return text.encode(encoding)


def subsurface_xml(
    *,
    number: int = 120,
    day: str = "2023-03-03",
    at: str = "09:00:00",
    buddy: str = "",
    site: str = "",
    samples: str = SAMPLES,
    depth: str = "22.0 m",
) -> bytes:
    """A Subsurface export of one dive."""
    return (
        "<divelog><divesites>"
        f"{site}</divesites><dives><dive number='{number}' date='{day}' time='{at}'"
        f" duration='40:00 min' divesiteid='abc'><buddy>{buddy}</buddy>"
        f"<divecomputer model='X'><depth max='{depth}'/>{samples}</divecomputer>"
        "</dive></dives></divelog>"
    ).encode()


async def import_subsurface(client: AsyncClient, data: bytes) -> Response:
    files = {"file": ("log.xml", data, "application/xml")}
    return await client.post(f"{ADMIN}/import/subsurface", files=files)


async def import_perdix(client: AsyncClient, data: bytes) -> Response:
    files = [("files", ("dive.xml", data, "application/xml"))]
    return await client.post(f"{ADMIN}/import/shearwater", files=files)


def stored_profile(store: Store, number: int) -> dict[str, Any]:
    payload: dict[str, Any] = json.loads((store.root / store.dives[number].profiles[0]).read_text())
    return payload


async def put_on_perdix_day(store: Store) -> None:
    """Move dive 1 to where the Perdix fixture starts, so that it is attached to it."""
    dive = store.dives[1].model_copy(update={"date": date(2019, 5, 14), "time_in": "10:02"})
    await store.save_dive(dive, "move dive 1")


@pytest.mark.parametrize("serial", ["x/../../escape", "..\\escape", "A" * 17])
async def test_computer_serial_stays_out_of_file_names(
    owner_client: AsyncClient, store: Store, serial: str
) -> None:
    response = await import_perdix(owner_client, perdix(computerSerial=serial))
    assert response.status_code == 400, response.text
    assert not list(store.root.parent.rglob("escape*"))
    assert 5 not in store.dives


def test_profile_names_are_plain_file_names(store: Store) -> None:
    with pytest.raises(ValueError, match="not a profile file name"):
        store.save_profile("../escape.json", {})
    assert not (store.root / "escape.json").exists()


def test_cloud_serial_is_letters_and_digits_only(tmp_path: Path) -> None:
    db = cloud_db(tmp_path, [Log(pnf_log(), serial="../../x", file_name="log")])
    (log,) = shearwater_cloud.open_export(db).logs
    assert log.serial == ""


@pytest.mark.parametrize("value", ["inf", "nan", "1e308"])
async def test_impossible_depths_and_times_are_left_out(
    owner_client: AsyncClient, store: Store, value: str
) -> None:
    data = perdix(currentDepth=value, maxDepth=value, maxTime=value, number=value)
    response = await import_perdix(owner_client, data)
    assert response.status_code == 200, response.text
    number = response.json()["created"][0]
    text = (store.root / store.dives[number].profiles[0]).read_text()
    assert "NaN" not in text and "Infinity" not in text and "e+308" not in text
    assert store.dives[number].max_depth_m == 0
    assert (await owner_client.get("/api/v1/dive/dives")).status_code == 200


async def test_endless_subsurface_numbers_and_coordinates_are_left_out(
    owner_client: AsyncClient, store: Store
) -> None:
    huge = "9" * 400
    data = subsurface_xml(
        site="<site uuid='abc' name='Nowhere Hole' gps='nan inf'/>",
        samples=f"<sample time='1:00 min' depth='{huge} m'/>{SAMPLES}",
        depth=f"{huge} m",
    )
    response = await import_subsurface(owner_client, data)
    assert response.status_code == 200, response.text
    number = response.json()["created"][0]
    assert [s["d"] for s in stored_profile(store, number)["samples"]] == [8.5, 9.0]
    assert store.dives[number].max_depth_m == 0
    site = store.sites[store.dives[number].site or ""]
    assert site.lat is None and site.lon is None


async def test_subsurface_import_keeps_a_profile_file_that_is_there(
    owner_client: AsyncClient, store: Store
) -> None:
    store.save_profile("import_00120.json", {"keep": True})
    response = await import_subsurface(owner_client, subsurface_xml())
    assert response.json()["created"] == [120], response.text
    assert json.loads((store.root / "profiles/import_00120.json").read_text()) == {"keep": True}
    assert store.dives[120].profiles == ["profiles/import_00120_2.json"]


async def test_perdix_import_keeps_a_profile_file_that_is_there(
    owner_client: AsyncClient, store: Store
) -> None:
    store.save_profile("perdix_DEADBEEF_11.json", {"keep": True})
    response = await import_perdix(owner_client, PERDIX)
    number = response.json()["created"][0]
    kept = store.root / "profiles/perdix_DEADBEEF_11.json"
    assert json.loads(kept.read_text()) == {"keep": True}
    assert store.dives[number].profiles == ["profiles/perdix_DEADBEEF_11_2.json"]


def hide_during_import(
    monkeypatch: pytest.MonkeyPatch, store: Store, owner: Any, name: str
) -> None:
    """Make dive 1 private the first time ``owner.name`` is awaited, as another request would."""
    original = getattr(owner, name)
    done = False

    async def wrapped(*args: Any, **kwargs: Any) -> Any:
        nonlocal done
        if not done:
            done = True

            def hide(dive: DiveRecord) -> DiveRecord:
                dive.visibility = "private"
                return dive

            await store.update_dive(1, hide, "hide dive 1")
        return await original(*args, **kwargs)

    monkeypatch.setattr(owner, name, wrapped)


async def test_perdix_attach_keeps_a_change_made_during_the_import(
    owner_client: AsyncClient, store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    await put_on_perdix_day(store)
    hide_during_import(monkeypatch, store, get_storage(), "put")
    response = await import_perdix(owner_client, PERDIX)
    assert response.json()["updated"] == [1], response.text
    assert store.dives[1].visibility == "private" and store.dives[1].profiles


async def test_subsurface_attach_keeps_a_change_made_during_the_import(
    owner_client: AsyncClient, store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    dive = store.dives[1].model_copy(update={"time_in": "09:00", "profiles": []})
    await store.save_dive(dive, "give dive 1 a time")
    hide_during_import(monkeypatch, store, store, "create_site")
    data = subsurface_xml(
        number=1, day=dive.date.isoformat(), site="<site uuid='abc' name='Nowhere Hole'/>"
    )
    response = await import_subsurface(owner_client, data)
    assert response.json()["updated"] == [1], response.text
    assert store.dives[1].visibility == "private" and store.dives[1].profiles


@pytest.mark.parametrize("spelling", ["Kim de Bóer", "Kim  de Boer", "Kim de-Boer"])
async def test_import_never_overwrites_a_person(
    owner_client: AsyncClient, store: Store, spelling: str
) -> None:
    person = store.people["kim_de_boer"].model_copy(update={"email": "kim@example.org"})
    person.display = "hidden"
    await store.save_person(person, "hide Kim")
    before = store.person_path("kim_de_boer").read_text()
    response = await import_subsurface(owner_client, subsurface_xml(buddy=spelling))
    number = response.json()["created"][0]
    assert store.person_path("kim_de_boer").read_text() == before
    if spelling != "Kim de-Boer":
        assert store.dives[number].people == ["kim_de_boer"]


async def test_imported_site_is_public_and_its_notes_are_not(
    client: AsyncClient, owner_client: AsyncClient, store: Store
) -> None:
    site = (
        "<site uuid='abc' name='Nowhere Hole' gps='12.345600 65.432100'>"
        "<notes>Gate code 4711, park behind the barn.</notes></site>"
    )
    response = await import_subsurface(owner_client, subsurface_xml(site=site))
    site_id = response.json()["sites"][0]["site_id"]
    public = await client.get(f"/api/v1/dive/sites/{site_id}")
    assert public.status_code == 200, public.text
    assert "4711" not in public.text
    assert public.json()["site"]["lat"] == 12.3456
    mine = (await owner_client.get(f"{ADMIN}/sites/{site_id}")).json()
    assert mine["private"]["notes"] == "Gate code 4711, park behind the barn."
    assert mine["lat"] == 12.3456


@pytest.mark.parametrize(
    "body",
    [
        "<dive date='2024-01-01'>" + "<a/>" * 250_000 + "</dive>",
        "<settings>" + "<a b='' c='' d=''/>" * 60_000 + "</settings>",
        "<a " + " ".join(f"b{i}=''" for i in range(300_000)) + "/>",
    ],
    ids=["elements", "attributes", "one tag"],
)
async def test_oversized_xml_is_refused(owner_client: AsyncClient, body: str) -> None:
    response = await import_subsurface(owner_client, f"<divelog>{body}</divelog>".encode())
    assert response.status_code == 400, response.text
    assert "too" in response.json()["detail"]


async def test_document_type_declaration_is_refused(owner_client: AsyncClient) -> None:
    data = b'<!DOCTYPE divelog [<!ENTITY a "b">]><divelog/>'
    response = await import_subsurface(owner_client, data)
    assert response.status_code == 400 and "document type" in response.text


def test_records_are_dropped_as_they_are_read() -> None:
    held: list[int] = []

    def count(element: etree._Element) -> None:
        parent = element.getparent()
        assert parent is not None
        held.append(len(parent))

    xml_stream.read_records(f"<a>{'<r><s/></r>' * 100_000}</a>".encode(), {"r"}, count)
    assert len(held) == 100_000
    assert max(held) < 10_000


@pytest.mark.parametrize(
    ("name", "limit"), [("MAX_DIVES", 1), ("MAX_KEPT_SAMPLES", 3), ("MAX_SITES", 1)]
)
def test_subsurface_counts_are_bounded(
    monkeypatch: pytest.MonkeyPatch, name: str, limit: int
) -> None:
    monkeypatch.setattr(subsurface, name, limit, raising=False)
    dive = f"<dive date='2024-01-01'><divecomputer>{SAMPLES}</divecomputer></dive>"
    data = f"<divelog><site uuid='a'/><site uuid='b'/>{dive * 2}</divelog>".encode()
    with pytest.raises(ValueError, match="too many"):
        subsurface.parse_subsurface(data)


def test_perdix_samples_are_bounded(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(shearwater, "MAX_SAMPLES", 2, raising=False)
    with pytest.raises(ValueError, match="too many samples"):
        shearwater.parse_shearwater(PERDIX)


def test_repeated_dive_details_do_not_repeat_a_log(tmp_path: Path) -> None:
    path = tmp_path / "repeat.db"
    connection = sqlite3.connect(path)
    connection.execute("CREATE TABLE log_data (log_id, file_name, format, data_bytes_1)")
    connection.execute("CREATE TABLE dive_details (DiveId, SerialNumber, DiveDate)")
    connection.execute("INSERT INTO log_data VALUES ('1', 'x', 'sw-pnf', ?)", (pnf_log(),))
    connection.executemany("INSERT INTO dive_details VALUES (?, 'AB', NULL)", [("1",)] * 50)
    connection.commit()
    connection.close()
    assert len(shearwater_cloud.open_export(path.read_bytes()).logs) == 1


@pytest.mark.parametrize(
    ("name", "limit"),
    [
        ("MAX_LOGS", 1),
        ("MAX_TOTAL_BLOB_BYTES", 100),
        ("MAX_VALUE_BYTES", 50),
        ("MAX_TOTAL_SAMPLES", 8),
    ],
)
async def test_database_reading_is_bounded(
    owner_client: AsyncClient,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    name: str,
    limit: int,
) -> None:
    later = pnf_log(number=8, start=datetime(2025, 3, 1, 12))
    db = cloud_db(tmp_path, [pnf_log(number=7), later])
    monkeypatch.setattr(shearwater_cloud, name, limit, raising=False)
    response = await upload(owner_client, db, dry_run="true")
    assert response.status_code == 400, response.text


def test_inflated_log_is_bounded() -> None:
    body = bytes(32 * 200_000)
    blob = len(body).to_bytes(4, "little") + gzip.compress(body)
    with pytest.raises(ValueError, match="over 4 MB"):
        shearwater_pnf.unwrap(blob)


async def log_dive_while_it_waits(store: Store, number: int, request: Any) -> Response:
    """Log dive ``number`` while ``request`` waits to write, as another request would."""
    other = DiveRecord(number=number, date=date(2024, 1, 1), duration_min=30, max_depth_m=9)
    other.title = "logged meanwhile"
    async with store.lock:
        task = asyncio.create_task(request)
        while not store.lock._waiters and not task.done():
            await asyncio.sleep(0.01)
        await store._write_dive(other, "meanwhile", None)
    response: Response = await task
    return response


@pytest.mark.parametrize("route", ["subsurface", "shearwater", "new dive"])
async def test_a_dive_logged_meanwhile_is_not_written_over(
    owner_client: AsyncClient, store: Store, route: str
) -> None:
    requests = {
        "subsurface": lambda: import_subsurface(owner_client, subsurface_xml(number=5)),
        "shearwater": lambda: import_perdix(owner_client, PERDIX),
        "new dive": lambda: owner_client.post(f"{ADMIN}/dives", json=new_dive(5)),
    }
    response = await log_dive_while_it_waits(store, 5, requests[route]())
    assert store.dives[5].title == "logged meanwhile"
    assert response.status_code == (409 if route == "new dive" else 200), response.text
    if route != "new dive":
        assert response.json()["created"] == [6] and store.dives[6].profiles


def new_dive(number: int, **fields: Any) -> dict[str, Any]:
    return {"number": number, "date": "2024-02-02", "duration_min": 30, "max_depth_m": 9} | fields


async def test_drawn_profile_of_a_renumbered_dive_is_kept(
    owner_client: AsyncClient, store: Store
) -> None:
    drawn = [{"t": 0, "d": 0}, {"t": 60, "d": 7}]
    again = [{"t": 0, "d": 0}, {"t": 60, "d": 3}]
    first = await owner_client.post(f"{ADMIN}/dives", json=new_dive(301, profile=drawn))
    assert first.status_code == 201, first.text
    moved = await owner_client.put(f"{ADMIN}/dives/301", json=new_dive(302))
    assert moved.status_code == 200, moved.text
    await owner_client.post(f"{ADMIN}/dives", json=new_dive(301, profile=again))
    assert store.dives[302].profiles != store.dives[301].profiles
    assert stored_profile(store, 302)["samples"][1]["d"] == 7
    await owner_client.put(f"{ADMIN}/dives/301", json=new_dive(301, profile=drawn))
    assert store.dives[301].profiles == ["profiles/manual_00301_2.json"]
    assert stored_profile(store, 301)["samples"][1]["d"] == 7


def delete_during_import(monkeypatch: pytest.MonkeyPatch, store: Store) -> None:
    """Delete dive 1 when the first raw file is stored, as another request would."""
    storage = get_storage()
    put = storage.put

    async def wrapped(*args: Any, **kwargs: Any) -> Any:
        if 1 in store.dives:
            await store.delete_dive(1, "delete dive 1")
        return await put(*args, **kwargs)

    monkeypatch.setattr(storage, "put", wrapped)


async def test_perdix_import_goes_on_past_a_deleted_dive(
    owner_client: AsyncClient, store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    await put_on_perdix_day(store)
    delete_during_import(monkeypatch, store)
    other = perdix(startDate="2019-06-20 10:00:00", number="12")
    files = [("files", (f"{i}.xml", d, "application/xml")) for i, d in enumerate([PERDIX, other])]
    response = await owner_client.post(f"{ADMIN}/import/shearwater", files=files)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["skipped"] == 1 and len(body["created"]) == 1
    assert body["import_id"] in store.imports


async def test_cloud_import_goes_on_past_a_deleted_dive(
    owner_client: AsyncClient, store: Store, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dive = store.dives[1].model_copy(
        update={"date": date(2025, 3, 1), "time_in": "09:30", "profiles": []}
    )
    await store.save_dive(dive, "move dive 1")
    delete_during_import(monkeypatch, store)
    later = pnf_log(number=8, start=datetime(2025, 3, 1, 12))
    response = await upload(owner_client, cloud_db(tmp_path, [pnf_log(number=7), later]))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["skipped"] == 1 and len(body["created"]) == 1
    assert body["dives"][0]["dive_number"] is None
    assert body["import_id"] in store.imports


async def test_a_bad_file_stops_the_import_before_it_writes(
    owner_client: AsyncClient, store: Store
) -> None:
    files = [("files", (f"{i}.xml", d, "text/xml")) for i, d in enumerate([PERDIX, b"<x/>"])]
    response = await owner_client.post(f"{ADMIN}/import/shearwater", files=files)
    assert response.status_code == 400, response.text
    assert 5 not in store.dives


@pytest.mark.parametrize("value", ["999", "", "nan"])
async def test_a_missing_water_temperature_is_not_zero(
    owner_client: AsyncClient, store: Store, value: str
) -> None:
    response = await import_perdix(owner_client, perdix(waterTemp=value))
    number = response.json()["created"][0]
    profile = stored_profile(store, number)
    assert profile["temp_c"][0] is None
    assert profile["temp_min_c"] == store.dives[number].water_temp_c == 18


def test_listed_cloud_dives_keep_no_samples(tmp_path: Path) -> None:
    export = shearwater_cloud.open_export(cloud_db(tmp_path, [pnf_log()]))
    (listed,) = export.dives(samples=False)
    (kept,) = export.dives()
    assert listed.dive is not None and listed.dive.t_s == []
    assert kept.dive is not None and listed.full().profile() == kept.dive.profile()


async def test_a_long_dive_history_can_be_listed_and_imported_in_part(
    owner_client: AsyncClient, tmp_path: Path
) -> None:
    depths = [0.0, *[18.5, 12.0] * 900, 0.0]
    start = datetime(2024, 1, 1, 9)
    logs = [
        pnf_log(number=n, start=start + timedelta(days=n), depths=depths) for n in range(1, 561)
    ]
    db = cloud_db(tmp_path, logs)
    response = await upload(owner_client, db, dry_run="true")
    assert response.status_code == 200, response.text
    assert response.json()["dives_in_file"] == 560
    one = await upload(owner_client, db, only="1")
    assert one.status_code == 200 and len(one.json()["created"]) == 1, one.text


def test_the_samples_of_one_dive_are_bounded(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(shearwater_cloud, "MAX_DIVE_SAMPLES", 8, raising=False)
    later = pnf_log(start=datetime(2025, 3, 1, 9, 40))
    export = shearwater_cloud.open_export(cloud_db(tmp_path, [pnf_log(), later]))
    with pytest.raises(ValueError, match="one dive"):
        list(export.dives())


@pytest.mark.parametrize("data", [b"", b" \n"])
async def test_an_empty_file_is_called_empty(owner_client: AsyncClient, data: bytes) -> None:
    response = await import_subsurface(owner_client, data)
    assert response.status_code == 400
    assert response.json()["detail"] == "Could not parse export: Document is empty"
