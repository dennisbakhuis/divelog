"""Which logged dive a dive of a Subsurface file is, and what the import does with a doubt."""

from dataclasses import replace
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient

from divelog_server.importers.dive_match import match_dive, parse_choices, same_moment
from divelog_server.importers.subsurface import DraftDive
from divelog_server.store.models import DiveRecord
from divelog_server.store.store import Store

URL = "/api/v1/admin/import/subsurface"
SUBSURFACE = Path(__file__).parent / "fixtures" / "subsurface.xml"
START = datetime(2024, 5, 8, 10, 30)


def logged(number: int = 120, start: datetime = START, **fields: Any) -> DiveRecord:
    """A logged dive like dive 120 of the fixture."""
    values: dict[str, Any] = {
        "number": number,
        "date": start.date(),
        "time_in": start.strftime("%H:%M"),
        "duration_min": 84,
        "max_depth_m": 40.2,
        **fields,
    }
    return DiveRecord(**values)


def in_file(number: int | None = 120, start: datetime = START) -> DraftDive:
    """Dive 120 of the fixture."""
    return DraftDive(
        number=number,
        date=start.date(),
        time_in=start.time(),
        duration_min=84,
        max_depth_m=40.2,
        avg_depth_m=None,
        water_temp_c=None,
        air_temp_c=None,
        site_uuid=None,
    )


@pytest.mark.parametrize(
    ("apart", "same"),
    [
        (timedelta(minutes=10), True),
        (timedelta(minutes=11), False),
        (timedelta(hours=7, minutes=-4), True),
        (timedelta(hours=-14), True),
        (timedelta(hours=2, minutes=30), False),
        (timedelta(hours=15), False),
        (timedelta(days=1), False),
    ],
)
def test_the_clock_may_differ_a_little_or_by_whole_hours(apart: timedelta, same: bool) -> None:
    assert same_moment(in_file(), logged(start=START + apart)) is same


def test_whole_hours_need_the_same_depth_and_duration() -> None:
    later = START + timedelta(hours=3)
    assert not same_moment(in_file(), logged(start=later, max_depth_m=18.0))
    assert not same_moment(in_file(), logged(start=later, duration_min=45))


def test_without_a_time_the_date_decides() -> None:
    assert same_moment(in_file(), logged(time_in=None))
    assert not same_moment(in_file(), logged(time_in=None, date=date(2024, 5, 9)))


def test_the_same_start_goes_before_the_same_number() -> None:
    other = logged(120, START + timedelta(days=90))
    renumbered = logged(133)
    dives = {120: other, 133: renumbered}
    found = match_dive(in_file(), dives, dives.values())
    assert found is not None and found.dive is renumbered and found.agrees == "start"
    found = match_dive(in_file(), {120: other}, [other])
    assert found is not None and found.dive is other and found.agrees == "number"
    assert match_dive(in_file(None), {120: other}, [other]) is None


def test_a_dive_without_a_time_is_found_by_its_day_and_shape() -> None:
    draft = replace(in_file(), time_in=None)
    other_day = logged(120, START - timedelta(days=30))
    imported = logged(121, time_in=None)
    by_number = {120: other_day, 121: imported}
    found = match_dive(draft, by_number, [other_day])
    assert found is not None
    assert (found.dive.number, found.agrees) == (121, "start")


def test_parse_choices() -> None:
    assert parse_choices("") == {}
    assert parse_choices("0:new,4:attach") == {0: "new", 4: "attach"}
    with pytest.raises(ValueError):
        parse_choices("0:delete")


async def send(client: AsyncClient, **params: str) -> dict[str, Any]:
    """Import the fixture and return the report."""
    response = await client.post(
        URL,
        params=params,
        files={"file": ("log.xml", SUBSURFACE.read_bytes(), "application/xml")},
    )
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def test_the_same_number_on_another_day_attaches_nothing(
    owner_client: AsyncClient, store: Store
) -> None:
    await store.save_dive(logged(start=START + timedelta(days=90)), "another dive 120")
    report = await send(owner_client)
    [match] = report["matches"]
    assert match["agrees"] == "number" and match["choice"] == "new" and match["can_attach"]
    assert match["in_file"]["date"] == "2024-05-08" and match["logged"]["date"] == "2024-08-06"
    assert report["updated"] == [] and 120 not in report["created"]
    assert store.dives[120].profiles == []


async def test_the_owner_may_attach_or_leave_out(owner_client: AsyncClient, store: Store) -> None:
    await store.save_dive(logged(start=START + timedelta(days=90)), "another dive 120")
    left = await send(owner_client, dry_run="true", choices="0:skip")
    assert left["updated"] == [] and left["skipped"] == 1 and left["created"] == [121]
    done = await send(owner_client, choices="0:attach")
    assert done["updated"] == [120] and store.dives[120].profiles


async def test_the_same_start_under_another_number_asks(
    owner_client: AsyncClient, store: Store
) -> None:
    await store.save_dive(logged(133), "renumbered")
    report = await send(owner_client, dry_run="true")
    [match] = report["matches"]
    assert match["agrees"] == "start" and match["choice"] == "skip"
    assert report["updated"] == [] and report["created"] == [121]


async def test_a_sure_match_is_attached_without_a_question(
    owner_client: AsyncClient, store: Store
) -> None:
    await store.save_dive(logged(), "dive 120")
    report = await send(owner_client)
    assert report["matches"] == [] and report["updated"] == [120]


async def test_a_bad_choice_is_refused(owner_client: AsyncClient) -> None:
    response = await owner_client.post(
        URL,
        params={"choices": "0:delete"},
        files={"file": ("log.xml", SUBSURFACE.read_bytes(), "application/xml")},
    )
    assert response.status_code == 422
