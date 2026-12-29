"""What a commons may hold when others write in it: bad records are reported, never obeyed."""

import io
import json
import math
import os
from datetime import date
from pathlib import Path

import pytest
from httpx import AsyncClient
from PIL import Image
from PIL.PngImagePlugin import PngInfo

from divelog_server.core import deps
from divelog_server.services.images import without_metadata
from divelog_server.services.markdown import render
from divelog_server.store.files import read_json, read_markdown, write_json, write_markdown
from divelog_server.store.models import MediaRef
from divelog_server.store.proposals import load_merged
from divelog_server.store.sources import CommonsSource
from divelog_server.store.split import SplitError, SplitOptions, run_split
from divelog_server.store.store import Store
from divelog_server.store.validate import validate_commons
from tests.commons_repos import (
    COMMONS_SITE,
    SITE,
    Repos,
    build_repos,
    git,
    maintainer_change,
    merge_proposal,
    run,
)
from tests.logbuilder import build_log, drawn_map, photo, site

PUBLIC = "/api/v1/dive"
ADMIN = "/api/v1/admin"
PHOTO = "media/sites/fra-commons-only.jpg"
DRAWN = f"{COMMONS_SITE}-1"


def commons_site(root: Path, file: str, body: str = "", **meta: object) -> Path:
    path = root / "sites" / f"{file}.md"
    write_markdown(path, {"site_id": file, "name": "Added", "type": "cave", **meta}, body)
    return path


def change(path: Path, **meta: object) -> None:
    old, body = read_markdown(path)
    write_markdown(path, {**old, **meta}, body)


def commons_load(root: Path) -> tuple[CommonsSource, list[str]]:
    source = CommonsSource(root)
    return source, source.load()


# ── files that are served ─────────────────────────────────────────────────


@pytest.mark.parametrize("name", ["media/sites/x.html", "media/sites/x.svg", "maps/seed/x.html"])
async def test_only_the_used_file_types_are_served(
    commons_root: Path, commons_client: AsyncClient, name: str
) -> None:
    (commons_root / name).write_text("<p>x</p>")
    assert (await commons_client.get(f"/media/commons/{name}")).status_code == 404
    assert (await commons_client.get(f"/media/commons/{PHOTO}")).status_code == 200


async def test_links_in_the_commons_are_not_served(
    commons_root: Path, commons_client: AsyncClient, tmp_path: Path
) -> None:
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "photo.jpg").write_bytes(b"private")
    (commons_root / "media/sites/file.jpg").symlink_to(outside / "photo.jpg")
    (commons_root / "media/sites/folder").symlink_to(outside)
    for name in ("file.jpg", "folder/photo.jpg"):
        response = await commons_client.get(f"/media/commons/media/sites/{name}")
        assert response.status_code == 404, name


async def test_the_manifest_of_the_log_is_not_served(store: Store, client: AsyncClient) -> None:
    write_json(store.root / "media" / "manifest.json", {})
    assert (await client.get("/media/repo/media/manifest.json")).status_code == 404


# ── loading ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize("bad", ["../dives/00001", "/etc/x", "a/b", "..", ".hidden", "a b", "a\n"])
def test_an_id_that_is_a_path_is_skipped(commons_root: Path, bad: str) -> None:
    write_markdown(commons_root / "sites" / "fra-x.md", {"site_id": bad, "name": "X"}, "")
    write_markdown(commons_root / "regions" / "x.md", {"region": bad, "name": "X"}, "")
    drawn = drawn_map(bad, COMMONS_SITE)
    write_json(commons_root / "maps" / "drawn" / "x.json", drawn)
    write_json(commons_root / "maps" / "drawn" / "y.json", drawn_map("y", bad))
    source, errors = commons_load(commons_root)
    assert bad not in source.sites and bad not in source.regions
    assert set(source.maps) == {DRAWN}
    for name in ("sites/fra-x.md", "regions/x.md", "maps/drawn/x.json", "maps/drawn/y.json"):
        assert any(e.startswith(f"commons:{name}: ") for e in errors), name


@pytest.mark.parametrize("kind", ["site_path", "region_path", "map_path"])
def test_no_path_leaves_its_folder(store: Store, kind: str) -> None:
    with pytest.raises(ValueError, match="not a valid id"):
        getattr(store, kind)("../dives/00001")


def test_a_record_in_a_file_of_another_name_is_skipped(commons_root: Path) -> None:
    write_markdown(
        commons_root / "sites" / "zzz-other.md", {"site_id": COMMONS_SITE, "name": "Hijack"}, ""
    )
    source, errors = commons_load(commons_root)
    assert source.sites[COMMONS_SITE].name == "Commons Spring"
    assert any("zzz-other.md: file name does not match" in e for e in errors)


def test_yaml_aliases_are_refused(commons_root: Path) -> None:
    path = commons_root / "sites" / "fra-alias.md"
    path.write_text(
        "---\nsite_id: fra-alias\nname: A\naccess:\n  a: &a [x, x]\n  b: [*a, *a]\n---\n"
    )
    source, errors = commons_load(commons_root)
    assert "fra-alias" not in source.sites
    assert any("fra-alias.md" in e and "aliases" in e for e in errors)


def test_a_value_written_twice_reads_back(tmp_path: Path) -> None:
    shared = {"when": date(2026, 1, 1)}
    path = tmp_path / "x.md"
    write_markdown(path, {"a": shared, "b": shared}, "")
    assert "&" not in path.read_text()
    assert read_markdown(path)[0] == {"a": shared, "b": shared}


def test_a_linked_record_is_not_read(commons_root: Path, tmp_path: Path) -> None:
    outside = tmp_path / "outside"
    outside.mkdir()
    commons_site(outside, "fra-linked")
    write_json(outside / "linked.json", drawn_map("linked", COMMONS_SITE))
    (commons_root / "sites" / "fra-linked.md").symlink_to(outside / "sites" / "fra-linked.md")
    (commons_root / "maps" / "drawn" / "linked.json").symlink_to(outside / "linked.json")
    source, errors = commons_load(commons_root)
    assert "fra-linked" not in source.sites and "linked" not in source.maps
    assert sum("not a regular file" in e for e in errors) == 2


def test_an_oversized_record_is_not_read(commons_root: Path) -> None:
    commons_site(commons_root, "fra-big", "x" * 60_000)
    big = drawn_map("big", COMMONS_SITE)
    big["padding"] = "x" * 600_000
    write_json(commons_root / "maps" / "drawn" / "big.json", big)
    source, errors = commons_load(commons_root)
    assert "fra-big" not in source.sites and "big" not in source.maps
    for file, limit in (("fra-big.md", 50), ("big.json", 500)):
        message = f"{file}: larger than {limit} kB, skipped"
        assert any(e.endswith(message) for e in errors)
        assert any(str(p).endswith(message) for p in validate_commons(commons_root))


def test_a_record_with_too_many_values_is_not_read(commons_root: Path) -> None:
    path = commons_root / "sites" / "fra-many.md"
    path.write_text(f"---\nsite_id: fra-many\nname: A\nx: [{'[],' * 10_000}]\n---\n")
    many = drawn_map("many", COMMONS_SITE)
    many["x"] = [[]] * 60_000
    write_json(commons_root / "maps" / "drawn" / "many.json", many)
    source, errors = commons_load(commons_root)
    assert "fra-many" not in source.sites and "many" not in source.maps
    assert sum("too many values" in e for e in errors) == 2


def test_many_records_together_have_a_limit(commons_root: Path) -> None:
    for n in range(4000):
        path = commons_root / "sites" / f"nld-{n:04}.md"
        path.write_text(f"---\nsite_id: nld-{n:04}\nname: A\n---\n")
    source, errors = commons_load(commons_root)
    assert COMMONS_SITE in source.sites and 1000 < len(source.sites) < 4000
    assert sum("too large together" in e for e in errors) >= 1
    assert any("too large together" in p.message for p in validate_commons(commons_root))


def test_large_records_together_have_a_limit(commons_root: Path) -> None:
    for n in range(45):
        commons_site(commons_root, f"nld-{n:02}", "x" * 49_000)
    for n in range(25):
        drawn = drawn_map(f"m{n:02}", COMMONS_SITE)
        write_json(commons_root / f"maps/drawn/m{n:02}.json", {**drawn, "x": "x" * 480_000})
    source, errors = commons_load(commons_root)
    assert len(source.sites) < 45 and len(source.maps) < 25
    assert sum("too large together" in e for e in errors) >= 2


@pytest.mark.parametrize("x", [1e17, -1_000_001, 1_000_000.5])
def test_a_map_point_far_out_is_skipped(commons_root: Path, x: float) -> None:
    folder = commons_root / "maps" / "drawn"
    point = {"x": x, "y": 0}
    far: dict[str, dict[str, object]] = {
        "node": {"nodes": [{"id": "a", **point}]},
        "line": {"lines": [{"id": "a", "points": [point]}]},
        "area": {"areas": [{"id": "a", "points": [{"x": 0, "y": x}]}]},
        "leg": {"edges": [{"from": "a", "to": "b", "distance": x}]},
        "deep": {"nodes": [{"id": "a", "x": 0, "y": 0, "depth": x}]},
        "wide": {"nodes": [{"id": "a", "x": 0, "y": 0, "left": abs(x)}]},
        "under": {"underlay": {"ref": "osm", "dx": x}},
        "scale": {"underlay": {"ref": "osm", "scale": abs(x)}},
    }
    for name, part in far.items():
        write_json(folder / f"{name}.json", {**drawn_map(name, COMMONS_SITE), **part})
    edge = {"nodes": [{"id": "a", "x": 1_000_000, "y": -1_000_000}], "edges": []}
    write_json(folder / "edge.json", {**drawn_map("edge", COMMONS_SITE), **edge})
    source, errors = commons_load(commons_root)
    assert set(source.maps) == {DRAWN, "edge"} and len(errors) == len(far)


@pytest.mark.parametrize("position", [math.inf, math.nan, 91.0])
async def test_an_impossible_position_is_skipped(
    commons_root: Path, commons_client: AsyncClient, position: float
) -> None:
    commons_site(commons_root, "fra-far", lat=position, lon=1.0, geo_source="x")
    commons_site(commons_root, "fra-door", access={"lat": 1.0, "lon": position * 3})
    store = deps.get_store()
    assert "fra-far" not in store.sites and "fra-door" not in store.sites
    assert sum("fra-far" in e or "fra-door" in e for e in store.errors) == 2
    assert (await commons_client.get(f"{PUBLIC}/sites/{COMMONS_SITE}")).status_code == 200


@pytest.mark.parametrize(
    "extra", ["!!binary gICA", '"\\ud800"', "0x" + "f" * 40, "[" * 60 + "]" * 60, ".nan"]
)
def test_a_value_json_cannot_carry_is_skipped(commons_root: Path, extra: str) -> None:
    path = commons_root / "sites" / "fra-odd.md"
    path.write_text(f"---\nsite_id: fra-odd\nname: A\naccess:\n  extra: {extra}\n---\n")
    source, errors = commons_load(commons_root)
    assert "fra-odd" not in source.sites
    assert any("fra-odd.md" in e for e in errors)


def test_an_infinite_map_point_is_skipped(commons_root: Path) -> None:
    text = json.dumps(drawn_map("far", COMMONS_SITE)).replace('"x": 10', '"x": 1e999')
    (commons_root / "maps" / "drawn" / "far.json").write_text(text)
    source, errors = commons_load(commons_root)
    assert "far" not in source.maps and any("far.json" in e for e in errors)


@pytest.mark.parametrize(
    "text", [b"name: [", b"\xff\xfe", b"name: &a [x]\nx: *a\n", b"name: [1, 2]\n", b"x"]
)
def test_a_broken_commons_manifest_does_not_stop_the_start(commons_root: Path, text: bytes) -> None:
    (commons_root / "divelog.yaml").write_bytes(text)
    store = deps.get_store()
    assert store.commons is not None and store.commons.name == commons_root.name
    assert COMMONS_SITE in store.sites


def test_a_broken_gear_file_does_not_stop_the_start(store: Store) -> None:
    (store.root / "gear" / "items.json").write_text("[")
    store.load()
    assert store.dives and any(e.startswith("gear/items.json: ") for e in store.errors)


def test_a_photo_outside_the_commons_is_left_out(commons_root: Path) -> None:
    keys = ["/etc/hosts", "2026/09/abc.jpg", "repo:../x.jpg", "repo:sites/x.md"]
    path = commons_root / "sites" / f"{COMMONS_SITE}.md"
    media = [*read_markdown(path)[0]["media"], *({"id": k, "key": k} for k in keys)]
    change(path, media=media)
    source, errors = commons_load(commons_root)
    assert [m.key for m in source.sites[COMMONS_SITE].media] == [f"commons:{PHOTO}"]
    assert sum("is not a photo of the commons" in e for e in errors) == len(keys)


def test_commons_maps_stay_with_commons_sites(commons_root: Path, commons_store: Store) -> None:
    folder = commons_root / "maps" / "drawn"
    write_json(folder / "zeelandbrug-9.json", drawn_map("zeelandbrug-9", "zeelandbrug", sort=-1))
    write_json(
        folder / f"{COMMONS_SITE}-p1.json", drawn_map(f"{COMMONS_SITE}-p1", COMMONS_SITE, sort=-1)
    )
    commons_store.load()
    assert commons_store.maps_by_site["zeelandbrug"] == []
    assert commons_store.maps_by_site[COMMONS_SITE] == [DRAWN]
    assert any("zeelandbrug-9.json: site" in e for e in commons_store.errors)
    assert any("personal map id" in e for e in commons_store.errors)


async def test_a_personal_site_takes_no_maps_from_a_commons_site_with_its_id(
    commons_root: Path, commons_store: Store
) -> None:
    store = commons_store
    commons_site(commons_root, "zeelandbrug")
    write_json(
        commons_root / "maps/drawn/zeelandbrug-9.json", drawn_map("zeelandbrug-9", "zeelandbrug")
    )
    store.load()
    assert store.maps_by_site["zeelandbrug"] == [] and "zeelandbrug-9" not in store.maps
    await store.save_site(store.sites[COMMONS_SITE].model_copy(deep=True), "Fork", fork=True)
    assert store.maps_by_site[COMMONS_SITE] == [DRAWN]


# ── the owner's own photos and maps ───────────────────────────────────────


async def test_the_owners_photo_wins_from_a_commons_photo_with_its_id(
    commons_root: Path, commons_store: Store
) -> None:
    store = commons_store
    record = store.sites[COMMONS_SITE].model_copy(deep=True)
    record.media.append(MediaRef(id="mine", key="2026/09/mine.jpg"))
    await store.save_site(record, "Add photo")
    path = commons_root / "sites" / f"{COMMONS_SITE}.md"
    theirs = {"id": "mine", "key": f"repo:{PHOTO}"}
    change(path, media=[*read_markdown(path)[0]["media"], theirs])
    store.load()
    shown = {m.id: m.key for m in store.sites[COMMONS_SITE].media}
    assert shown["mine"] == "2026/09/mine.jpg" and len(shown) == 2
    assert any("photo mine has the id of a commons photo" in e for e in store.errors)
    assert store.media_public["2026/09/mine.jpg"]
    record = store.sites[COMMONS_SITE].model_copy(deep=True, update={"notes": "Cold."})
    await store.save_site(record, "Note")
    saved = read_markdown(store.site_path(COMMONS_SITE))[0]
    assert [m["key"] for m in saved["media"]] == ["2026/09/mine.jpg"]


async def test_deleting_a_site_deletes_its_maps(
    commons_root: Path, commons_store: Store, commons_owner_client: AsyncClient
) -> None:
    store = commons_store
    site(store.root, "fra-gone", name="Gone")
    write_json(store.root / "maps/drawn/fra-gone-1.json", drawn_map("fra-gone-1", "fra-gone"))
    store.load()
    response = await commons_owner_client.delete(f"{ADMIN}/sites/fra-gone")
    assert response.status_code == 204
    commons_site(commons_root, "fra-gone")
    store.load()
    assert store.site_origin["fra-gone"] == "commons"
    assert store.maps_by_site["fra-gone"] == []


async def test_a_map_with_a_route_on_it_is_not_deleted(
    store: Store, owner_client: AsyncClient
) -> None:
    site(store.root, "fra-old", name="Old")
    path = store.root / "maps/drawn/fra-old-1.json"
    write_json(path, drawn_map("fra-old-1", "fra-old"))
    for number in (1, 3):
        change(store.dive_path(number), map_annotation={"map_id": "fra-old-1"})
    store.load()
    for url in ("sites/fra-old", "maps/fra-old-1"):
        response = await owner_client.delete(f"{ADMIN}/{url}")
        assert response.status_code == 409, url
        assert "Dives 1, 3 still have a route" in response.json()["detail"]
    assert path.is_file() and store.site_path("fra-old").is_file()
    for number in (1, 3):
        change(store.dive_path(number), map_annotation=None)
    store.load()
    assert (await owner_client.delete(f"{ADMIN}/sites/fra-old")).status_code == 204
    assert not path.exists()


def test_a_map_without_its_site_is_reported(store: Store) -> None:
    write_json(store.root / "maps/drawn/fra-gone-1.json", drawn_map("fra-gone-1", "fra-gone"))
    store.load()
    assert "maps/drawn/fra-gone-1.json: site fra-gone does not exist" in store.errors


# ── texts ─────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "source",
    ["https://example.org/a.png", "//example.org/a.png", "/media/../go/x", "/media/%2e%2e/go/x"],
)
def test_an_image_from_elsewhere_is_not_loaded(source: str) -> None:
    html = render(f"![a]({source}) ![b](/media/b.jpg)") or ""
    assert html == '<p><img alt="a"> <img src="/media/b.jpg" alt="b"></p>'


# ── the validator ─────────────────────────────────────────────────────────


def test_the_validator_names_links_file_types_and_images(
    commons_root: Path, tmp_path: Path
) -> None:
    before = {str(p) for p in validate_commons(commons_root)}
    (commons_root / "docs").symlink_to(tmp_path)
    (commons_root / "maps/seed/x.html").write_text("x")
    (commons_root / "media/sites/x.svg").write_text("x")
    manifest = read_json(commons_root / "media" / "manifest.json")
    write_json(commons_root / "media" / "manifest.json", {**manifest, "samples": [1]})
    path = commons_root / "sites" / f"{COMMONS_SITE}.md"
    meta, body = read_markdown(path)
    write_markdown(path, meta, f"{body}\n![a](https://example.org/a.png)")
    found = {str(p) for p in validate_commons(commons_root)} - before
    assert "docs: a symbolic link may not enter" in found
    assert any(p.startswith("maps/seed/x.html: a file of this type") for p in found)
    assert any(p.startswith("media/sites/x.svg: a file of this type") for p in found)
    assert "media/manifest.json: not a mapping of photo path: entry" in found
    assert any("image 'https://example.org/a.png'" in p for p in found)


# ── propose ───────────────────────────────────────────────────────────────


@pytest.fixture
def repos(tmp_path: Path) -> Repos:
    return build_repos(tmp_path)


def propose(repos: Repos, site_id: str = SITE, *extra: str) -> tuple[int, str]:
    where = ("--log", str(repos.log), "--commons", str(repos.commons))
    return run("sites", "propose", site_id, *where, *extra)


def adopt(repos: Repos, *extra: str) -> tuple[int, str]:
    return run("sites", "adopt", *extra, "--log", str(repos.log))


def pull(repos: Repos) -> None:
    code, output = run("commons", "pull", "--log", str(repos.log))
    assert code == 0, output


def propose_and_merge(repos: Repos) -> None:
    code, output = propose(repos)
    assert code == 0, output
    merge_proposal(repos, f"propose/{SITE}")
    pull(repos)


def link(repos: Repos, relative: str, target: Path) -> None:
    def add(root: Path) -> None:
        path = root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.unlink(missing_ok=True)
        path.symlink_to(target)

    maintainer_change(repos, add, "link")
    pull(repos)


def test_propose_writes_through_no_link(repos: Repos) -> None:
    mine = repos.log / "dives" / "00002.md"
    before = mine.read_bytes()
    seeds = repos.log / "maps" / "seed"
    seeds.mkdir(parents=True)
    write_json(seeds / f"{SITE}.json", {})
    (seeds / f"{SITE}.svg").write_text("<svg/>")
    change(repos.log / "sites" / f"{SITE}.md", maps=[f"seed:{SITE}"])
    link(repos, f"maps/seed/{SITE}.svg", mine)
    code, output = propose(repos, SITE, "--no-validate")
    assert mine.read_bytes() == before
    assert code == 1 and "symbolic links" in output and f"maps/seed/{SITE}.svg" in output


def test_propose_reads_no_manifest_through_a_link(repos: Repos) -> None:
    private = repos.log / "profiles" / "p.json"
    write_json(private, {"samples": [{"d": 12.5}]})
    link(repos, "media/manifest.json", private)
    code, output = propose(repos, SITE, "--no-validate")
    shown = git(repos.commons, "log", "--all", "-p")
    assert "12.5" not in shown
    assert code == 1 and "symbolic links" in output


def test_propose_copies_only_photos_of_the_log_and_the_media_store(
    repos: Repos, tmp_path: Path
) -> None:
    key = tmp_path / "key.jpg"
    key.write_bytes(b"secret")
    outside = [str(key), "../key.jpg", "repo:../key.jpg", "sites/link.jpg"]
    os.symlink(key, repos.media_root / "sites" / "link.jpg")
    path = repos.log / "sites" / f"{SITE}.md"
    media = [
        {"id": f"x{n}", "key": k, "licence": "CC0-1.0", "author": "A"}
        for n, k in enumerate(outside)
    ]
    change(path, media=media)
    code, output = propose(repos, SITE, "--no-validate")
    assert code == 0, output
    assert output.count("skipped: file not found") == len(outside)
    files = git(repos.commons, "ls-tree", "-r", "--name-only", f"propose/{SITE}")
    assert "key" not in files and "link" not in files


HIDDEN = {
    "location_visibility": "region_only",
    "lat": 44.61234,
    "lon": 1.71987,
    "access": {"lat": 44.6155, "lon": 1.7222, "note": "Behind the mill"},
}


def test_propose_rounds_a_hidden_position(repos: Repos) -> None:
    change(repos.log / "sites" / f"{SITE}.md", **HIDDEN)
    path = repos.log / "maps" / "drawn" / f"{SITE}-p1.json"
    write_json(path, {**read_json(path), "origin": {"lat": 44.61234, "lon": 1.71987}})
    propose_and_merge(repos)
    history = git(repos.commons, "log", "--all", "-p")
    for text in ("44.612", "1.7198", "44.6155", "Behind the mill"):
        assert text not in history
    shared = load_merged(repos.log, repos.commons).commons
    assert shared is not None
    assert (shared.sites[SITE].lat, shared.sites[SITE].lon) == (44.61, 1.72)
    code, output = adopt(repos, "--all")
    assert code == 0 and f"adopt {SITE}:" in output, output
    notes = read_markdown(repos.log / "sites" / f"{SITE}.md")[0]["notes"]
    for text in ("Owner note.", "44.61234, 1.71987", "44.6155, 1.7222", "Behind the mill"):
        assert text in notes
    assert path.is_file()


SPELLINGS = [
    "https://www.openstreetmap.org/#map=17/44.61234/1.71987",
    "https://maps.example.org/?q=44.612%2C1.720",
    "Park at 44,6123",
    "44,612, 1,719",
    "N 44\u00b036.740' E 1\u00b043.192'",
    "44 36 44.4 N",
    "44\u00b036\u203244\u2033N",
]
HARMLESS = ["44.61, 1.72", "1,720 metres of line", "44\u00b036'N", "dived on 2026-01-44", "44.625"]


@pytest.mark.parametrize("text", SPELLINGS)
def test_a_text_with_the_hidden_position_stops_the_proposal(repos: Repos, text: str) -> None:
    change(repos.log / "sites" / f"{SITE}.md", **HIDDEN, sources=["A book", text])
    code, output = propose(repos)
    assert code == 1 and f"{SITE} hides its position, but sources[1] shows it" in output
    assert f"propose/{SITE}" not in git(repos.commons, "branch", "--list")


def test_a_text_without_the_hidden_position_is_proposed(repos: Repos) -> None:
    change(repos.log / "sites" / f"{SITE}.md", **HIDDEN, sources=HARMLESS)
    code, output = propose(repos)
    assert code == 0, output


def test_the_hidden_position_is_found_in_every_text(repos: Repos) -> None:
    path = repos.log / "sites" / f"{SITE}.md"
    media = read_markdown(path)[0]["media"]
    media[0]["caption"] = "At 44.6123"
    change(path, **HIDDEN, media=media, summary="A spring at 44.6123.")
    drawn = repos.log / "maps" / "drawn" / f"{SITE}-p1.json"
    write_json(drawn, {**read_json(drawn), "notes": "See 44.6123"})
    manifest = repos.log / "media" / "manifest.json"
    entries = read_json(manifest)
    entries["media/sites/fra-newsite.jpg"]["page"] = "https://example.org/44.6123"
    write_json(manifest, entries)
    code, output = propose(repos)
    assert code == 1
    for field in ("summary", "media[0].caption", f"map {SITE}-p1 notes", "photo ns-cc page"):
        assert field in output, field


def test_split_stops_at_a_text_with_a_hidden_position(tmp_path: Path) -> None:
    log, to = build_log(tmp_path / "log"), tmp_path / "divelog-sites"
    change(log / "sites" / "fra-ressel.md", **HIDDEN, sources=["geo:44.61234,1.71987"])
    with pytest.raises(SplitError, match=r"fra-ressel hides its position, but sources\[0\]"):
        run_split(SplitOptions(log_root=log, to=to, author="Tester", git=False))
    assert not to.exists() and "extends" not in read_markdown(log / "sites/fra-ressel.md")[0]


def test_a_hidden_site_keeps_its_source_and_sketch_at_home(repos: Repos) -> None:
    seeds = repos.log / "maps" / "seed"
    seeds.mkdir(parents=True)
    write_json(seeds / f"{SITE}.json", {"origin": {"lat": 44.61234, "lon": 1.71987}})
    path = repos.log / "sites" / f"{SITE}.md"
    change(path, **HIDDEN, geo_source="OSM node/123", maps=[f"seed:{SITE}"])
    propose_and_merge(repos)
    history = git(repos.commons, "log", "--all", "-p")
    assert "OSM node/123" not in history and f"maps/seed/{SITE}" not in history
    code, output = adopt(repos, "--all")
    assert code == 0, output
    assert "OSM node/123" in read_markdown(path)[0]["notes"]


def test_split_keeps_the_source_and_sketch_of_a_hidden_site(tmp_path: Path) -> None:
    log, to = build_log(tmp_path / "log"), tmp_path / "divelog-sites"
    path = log / "sites" / "nld-zeelandbrug.md"
    change(path, location_visibility="region_only", lat=51.61234, geo_source="OSM way/99")
    done = run_split(SplitOptions(log_root=log, to=to, author="Tester", git=False))
    assert done.problems == []
    assert "geo_source" not in read_markdown(to / "sites" / "nld-zeelandbrug.md")[0]
    assert not list((to / "maps" / "seed").glob("nld-zeelandbrug*"))
    meta = read_markdown(path)[0]
    assert "OSM way/99" in meta["notes"] and "seed:nld-zeelandbrug" in meta["maps"]


def photo_with_position(kind: str, turned: bool = False) -> bytes:
    exif = Image.Exif()
    exif[0x010E] = "TELLTALE"
    exif[0x0112] = 6 if turned else 1
    exif.get_ifd(0x8825)[2] = (44.0, 36.0, 44.4)
    text = PngInfo()
    text.add_text("Comment", "TELLTALE")
    out = io.BytesIO()
    image = Image.effect_noise((40, 20), 40).convert("RGB")
    image.save(out, format=kind, exif=exif, comment=b"TELLTALE", xmp=b"TELLTALE", pnginfo=text)
    return out.getvalue()


@pytest.mark.parametrize("kind", ["JPEG", "PNG", "WEBP"])
@pytest.mark.parametrize("command", ["propose", "split"])
def test_a_shared_photo_has_no_metadata(tmp_path: Path, command: str, kind: str) -> None:
    data = photo_with_position(kind)
    assert b"TELLTALE" in data
    if command == "propose":
        repos = build_repos(tmp_path)
        (repos.log / "media/sites/fra-newsite.jpg").write_bytes(data)
        propose_and_merge(repos)
        shared = repos.commons / "media/sites/fra-newsite.jpg"
        code, output = adopt(repos, SITE)
        assert code == 0 and "photo media/sites/fra-newsite.jpg removed" in output, output
    else:
        log, to = build_log(tmp_path / "log"), tmp_path / "divelog-sites"
        (log / "media/sites/nld-zeelandbrug.jpg").write_bytes(data)
        run_split(SplitOptions(log_root=log, to=to, author="Tester", git=False))
        shared = to / "media/sites/nld-zeelandbrug.jpg"
    assert b"TELLTALE" not in shared.read_bytes()
    with Image.open(shared) as image:
        assert image.format == kind and image.size == (40, 20) and not image.getexif()


def test_a_turned_photo_stays_the_right_way_up() -> None:
    with Image.open(io.BytesIO(without_metadata(photo_with_position("JPEG", True)))) as image:
        assert image.size == (20, 40) and not image.getexif()


def test_split_rounds_a_hidden_position(tmp_path: Path) -> None:
    log, to = build_log(tmp_path / "log"), tmp_path / "divelog-sites"
    change(log / "sites" / "fra-ressel.md", **HIDDEN)
    path = log / "maps" / "drawn" / "fra-ressel-2.json"
    write_json(path, {**read_json(path), "origin": {"lat": 44.61234, "lon": 1.71987}})
    done = run_split(SplitOptions(log_root=log, to=to, author="Tester", git=False))
    assert done.problems == []
    text = "".join(p.read_text() for p in to.rglob("*") if p.suffix in (".md", ".json"))
    for exact in ("44.612", "1.7198", "44.6155", "Behind the mill"):
        assert exact not in text
    assert read_markdown(to / "sites" / "fra-ressel.md")[0]["lat"] == 44.61
    notes = read_markdown(log / "sites" / "fra-ressel.md")[0]["notes"]
    assert "Owner note." in notes and "44.61234, 1.71987" in notes and "Behind the mill" in notes


def test_the_split_report_stays_in_the_log(tmp_path: Path) -> None:
    log, to = build_log(tmp_path / "log"), tmp_path / "divelog-sites"
    run_split(SplitOptions(log_root=log, to=to, author="Tester", git=False))
    assert "reference:zeelandbrug/map.png" in (log / "IMPORT-REPORT.md").read_text()
    texts = [p.read_text() for p in to.rglob("*") if p.suffix in (".md", ".json")]
    assert not any("reference:zeelandbrug" in text or "| secret |" in text for text in texts)


# ── adopt ─────────────────────────────────────────────────────────────────


def commons_map(repos: Repos, **changes: object) -> None:
    def edit(root: Path) -> None:
        path = root / "maps" / "drawn" / f"{SITE}-1.json"
        write_json(path, {**read_json(path), **changes})

    maintainer_change(repos, edit, "map")
    pull(repos)


@pytest.mark.parametrize(
    "changes",
    [
        {"nodes": [{"id": "z", "x": 1, "y": 1}], "edges": []},
        {"copied_from": f"{SITE}-p1@7"},
        {"title": "X"},
    ],
)
def test_adopt_keeps_a_map_the_commons_does_not_have(
    repos: Repos, changes: dict[str, object]
) -> None:
    propose_and_merge(repos)
    commons_map(repos, **changes)
    code, output = adopt(repos, SITE)
    assert code == 0, output
    assert (repos.log / "maps" / "drawn" / f"{SITE}-p1.json").is_file()
    annotation = read_markdown(repos.log / "dives" / "00001.md")[0]["map_annotation"]
    assert annotation["map_id"] == f"{SITE}-p1"
    assert f"map {SITE}-p1 stays personal" in output


def test_adopt_keeps_a_map_whose_notes_were_left_out(repos: Repos) -> None:
    path = repos.log / "maps" / "drawn" / f"{SITE}-p1.json"
    write_json(path, {**read_json(path), "notes": "I turned at the second jump."})
    propose_and_merge(repos)
    code, output = adopt(repos, SITE)
    assert code == 0, output
    assert read_json(path)["notes"] == "I turned at the second jump."
    assert f"map {SITE}-p1 stays personal" in output


def test_adopt_keeps_a_photo_the_commons_does_not_have(repos: Repos) -> None:
    propose_and_merge(repos)
    maintainer_change(
        repos,
        lambda root: (root / "media/sites/fra-newsite.jpg").write_bytes(photo("another")) and None,
        "photo",
    )
    pull(repos)
    code, output = adopt(repos, SITE)
    assert code == 0, output
    assert (repos.log / "media/sites/fra-newsite.jpg").read_bytes() == photo("cc")
    media = read_markdown(repos.log / "sites" / f"{SITE}.md")[0]["media"]
    assert [m["id"] for m in media] == ["ns-cc", "ns-private", "ns-unlicensed"]
    assert "photo ns-cc stays" in output


def test_adopt_all_leaves_a_site_the_commons_changed(repos: Repos) -> None:
    propose_and_merge(repos)
    maintainer_change(
        repos, lambda root: change(root / "sites" / f"{SITE}.md", name="Other", lat=1.0), "site"
    )
    pull(repos)
    code, output = adopt(repos, "--all")
    assert code == 0 and "not adopted" in output and "name, lat" in output
    assert read_markdown(repos.log / "sites" / f"{SITE}.md")[0]["name"] == "New Spring"
    assert (repos.log / "maps" / "drawn" / f"{SITE}-p1.json").is_file()
    code, output = adopt(repos, SITE)
    assert code == 0 and "taken from the commons record: name, lat" in output
