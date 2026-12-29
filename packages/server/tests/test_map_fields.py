"""The optional fields of a drawn map, and kinds of objects from a newer version."""

import json
import re
from pathlib import Path
from typing import Any, get_args

import httpx
import pytest
from pydantic import ValidationError

from divelog_server.schemas.sitemap import MapObjectKind, SiteMap
from divelog_server.store.files import read_json
from divelog_server.store.models import SiteMapRecord
from divelog_server.store.store import Store
from divelog_server.tools.maps_render import map_points, render

SITE = Path(__file__).parent / "fixtures" / "maps" / "fra-lake-1.json"
KIT_KINDS = Path(__file__).parents[2] / "kit" / "src" / "lib" / "core" / "dive" / "objects.ts"
NEW = {"turn", "size", "label_dx", "label_dy", "on"}


def drawing(**node: Any) -> dict[str, Any]:
    """A site map with one object and a line that is tied to it."""
    return {
        "kind": "sitemap",
        "nodes": [
            {"id": "a", "x": 0, "y": 0, "type": "entry"},
            {"id": "b", "x": 30, "y": 10, "type": "object", "label": "Bus", **node},
        ],
        "lines": [
            {"id": "l1", "kind": "line", "points": [{"x": 0, "y": 0}, {"x": 30, "y": 10}]},
        ],
    }


def test_a_map_without_the_new_fields_is_written_without_them() -> None:
    payload = read_json(SITE)
    written = SiteMapRecord.model_validate(payload).model_dump(mode="json", by_alias=True)
    for thing in [*written["nodes"], *written["areas"], *written["lines"]]:
        assert not NEW & set(thing)
    assert [list(n)[:10] for n in written["nodes"]] == [list(n) for n in written["nodes"]]


def test_the_new_fields_are_kept() -> None:
    data = drawing(object_kind="bicycle", turn=90, size=2.5, label_dx=3, label_dy=-4)
    data["lines"][0] |= {"on": [None, "b"], "label_dx": 1, "label_dy": 2}
    written = SiteMap.model_validate(data).model_dump(mode="json", by_alias=True)
    node, line = written["nodes"][1], written["lines"][0]
    assert (node["turn"], node["size"], node["label_dx"], node["label_dy"]) == (90, 2.5, 3, -4)
    assert (line["on"], line["label_dx"], line["label_dy"]) == ([None, "b"], 1, 2)


@pytest.mark.parametrize("field", [{"turn": 360}, {"turn": -1}, {"size": 0}, {"size": 2_000_000}])
def test_a_turn_and_a_size_have_limits(field: dict[str, float]) -> None:
    with pytest.raises(ValidationError):
        SiteMap.model_validate(drawing(**field))


@pytest.mark.parametrize("kind", ["", "Bus stop", "x" * 41, 3])
def test_a_kind_is_one_short_word(kind: object) -> None:
    with pytest.raises(ValidationError):
        SiteMap.model_validate(drawing(object_kind=kind))


@pytest.mark.skipif(not KIT_KINDS.is_file(), reason="outside the monorepo checkout")
def test_the_kit_offers_the_same_kinds() -> None:
    offered = re.findall(r"\bkind: '(\w+)'", KIT_KINDS.read_text(encoding="utf-8"))
    assert offered == list(get_args(MapObjectKind))


async def test_a_kind_from_a_newer_version_survives_a_save(
    owner_client: httpx.AsyncClient, store: Store
) -> None:
    created = await owner_client.post(
        "/api/v1/admin/sites/ressel/maps", json={"data": drawing(object_kind="hoverboard")}
    )
    assert created.status_code == 201, created.text
    map_id = created.json()["id"]
    assert created.json()["nodes"][1]["object_kind"] == "hoverboard"
    changed = drawing(object_kind="hoverboard", depth=7)
    saved = await owner_client.put(f"/api/v1/admin/maps/{map_id}", json={"data": changed})
    assert saved.json()["revision"] == 2
    stored = json.loads(store.map_path(map_id).read_text(encoding="utf-8"))
    assert stored["nodes"][1]["object_kind"] == "hoverboard"
    assert not NEW & set(stored["nodes"][1])


def test_the_picture_shows_size_turn_and_a_moved_name() -> None:
    def picture(**node: Any) -> bytes:
        record = SiteMapRecord.model_validate({"id": "x-1", "site_id": "x", **drawing(**node)})
        return render(record).tobytes()

    plain = picture()
    assert picture(size=12) != plain
    assert picture(size=12, turn=90) != picture(size=12)
    assert picture(label_dx=-10, label_dy=0) != plain
    assert picture(turn=90) == plain


def test_an_object_with_a_size_fits_in_the_picture() -> None:
    record = SiteMapRecord.model_validate({"id": "x-1", "site_id": "x", **drawing(size=100)})
    xs = [x for x, _ in map_points(record)]
    assert (min(xs), max(xs)) == (-20, 80)


async def test_a_name_without_an_object_is_kept(
    owner_client: httpx.AsyncClient, store: Store
) -> None:
    data = drawing(object_kind="text")
    created = await owner_client.post("/api/v1/admin/sites/ressel/maps", json={"data": data})
    assert created.status_code == 201, created.text
    map_id = created.json()["id"]
    assert created.json()["nodes"][1]["object_kind"] == "text"
    stored = json.loads(store.map_path(map_id).read_text(encoding="utf-8"))
    assert (stored["nodes"][1]["object_kind"], stored["nodes"][1]["label"]) == ("text", "Bus")
    assert not NEW & set(stored["nodes"][1])
    assert "text" in get_args(MapObjectKind)


def test_the_picture_shows_only_the_name_of_a_text() -> None:
    def picture(**node: Any) -> bytes:
        record = SiteMapRecord.model_validate({"id": "x-1", "site_id": "x", **drawing(**node)})
        return render(record).tobytes()

    text = picture(object_kind="text")
    assert text != picture(object_kind="other")
    assert picture(object_kind="text", size=40, color="#000000") == picture(
        object_kind="text", color="#000000"
    )
    assert picture(object_kind="text", label="") != text
