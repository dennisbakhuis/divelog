"""What an import of a stranger's file cannot do: leave its folder, replace or publish things
that are there, break the public pages or use up the memory."""

import gzip
import json
import sqlite3
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient, Response

from divelog_server.importers import shearwater, shearwater_cloud, shearwater_pnf, subsurface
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
    hide_during_import(monkeypatch, store, store, "save_site")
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


def test_many_dives_are_read_one_by_one() -> None:
    samples = "".join(f"<sample time='{i}:00 min' depth='{i % 30}.5 m'/>" for i in range(400))
    dive = f"<dive date='2024-01-01'><divecomputer>{samples}</divecomputer></dive>"
    log = subsurface.parse_subsurface(f"<divelog><dives>{dive * 1000}</dives></divelog>".encode())
    assert len(log.dives) == 1000
    assert len(log.dives[-1].samples) == 241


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
