import argparse
import io
import json
import subprocess
from pathlib import Path

import pytest

from divelog_server.services import storage
from divelog_server.store.store import Store
from divelog_server.tools import tiles


def parse(*argv: str) -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    tiles.register(parser.add_subparsers(dest="command"))
    return parser.parse_args(["tiles", *argv])


def test_arguments() -> None:
    args = parse("--log", "/repo", "--media", "/media", "--build", "20260926", "--force")
    assert args.log == Path("/repo")
    assert args.media == Path("/media")
    assert args.build == "20260926"
    assert args.force and not args.dry_run and not args.upload
    assert args.run is tiles.run


def test_cluster_links_close_sites_only() -> None:
    sites = [
        ("nld-a", 51.0, 4.0),
        ("nld-b", 51.2, 4.1),
        ("mex-c", 20.5, -87.3),
    ]
    groups = tiles.cluster(sites)
    assert [sorted(s[0] for s in g) for g in groups] == [["nld-a", "nld-b"], ["mex-c"]]
    assert tiles.slug_for(groups[0]) == "nld-a"
    assert tiles.slug_for([("mex-c", 0, 0), ("bes-z", 0, 0)]) == "bes-mex-z"


def test_bbox_and_tile_count() -> None:
    bbox = tiles.bbox_of([("nld-a", 51.0, 4.0)])
    assert bbox[1] == pytest.approx(50.88) and bbox[3] == pytest.approx(51.12)
    assert bbox[0] < 4.0 < bbox[2]
    assert tiles.tile_count(bbox, 0) == 1
    assert tiles.tile_count(bbox, 15) > tiles.tile_count(bbox, 10)
    assert round(tiles.haversine_km(0, 0, 0, 1)) == 111


def test_placed_sites_of_the_log(store: Store) -> None:
    placed = tiles.placed_sites(store)
    ids = [s[0] for s in placed]
    assert ids == sorted(ids)
    assert "secret" not in ids
    for site_id, lat, lon in placed:
        site = store.sites[site_id]
        assert (site.lat, site.lon) == (lat, lon)


def test_commons_sites_without_dives_are_left_out(commons_store: Store) -> None:
    placed = {s[0] for s in tiles.placed_sites(commons_store)}
    for site_id in placed:
        origin = commons_store.site_origin.get(site_id, "log")
        assert origin != "commons" or commons_store.dives_by_site.get(site_id)
    unused = [
        site_id
        for site_id, origin in commons_store.site_origin.items()
        if origin == "commons" and not commons_store.dives_by_site.get(site_id)
    ]
    assert unused and not placed & set(unused)


def test_dry_run_reports_clusters_without_network(tmp_path: Path) -> None:
    out = io.StringIO()
    code = tiles.run(parse("--media", str(tmp_path), "--dry-run"), out)
    assert code == 0
    assert "world.pmtiles" in out.getvalue()
    assert ".pmtiles" in out.getvalue().splitlines()[-1]
    assert not (tmp_path / "tiles" / "index.json").exists()


def test_missing_pmtiles_binary_is_reported(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tiles.shutil, "which", lambda name: None)
    out = io.StringIO()
    assert tiles.run(parse("--media", str(tmp_path), "--build", "20260926"), out) == 1
    assert "pmtiles" in out.getvalue()


def fake_pmtiles(monkeypatch: pytest.MonkeyPatch, fail_after: int = 99) -> list[Path]:
    """Replace the pmtiles CLI; the returned list holds the targets it was asked for."""
    cut: list[Path] = []
    monkeypatch.setattr(tiles.shutil, "which", lambda name: "/bin/pmtiles")

    def extract(build: str, target: Path, bbox: object, zoom: int) -> None:
        if len(cut) >= fail_after:
            raise subprocess.CalledProcessError(1, "pmtiles")
        cut.append(target)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b"pm")

    monkeypatch.setattr(tiles, "extract", extract)
    return cut


def names(folder: Path) -> set[str]:
    return {p.name for p in folder.iterdir()}


def test_named_for_knows_only_its_own_names() -> None:
    ids = ["nld-a", "bel-b", "mex-c-d", "plain"]
    for own in ("nld-a", "bel-nld-a", "mex-c-d", "plain-plain"):
        assert tiles.named_for(f"{own}.pmtiles", ids), own
    for other in ("world", "a", "nld-x", "nld-bel-a", "my-nld-a", "bel-a"):
        assert not tiles.named_for(f"{other}.pmtiles", ids), other
    assert not tiles.named_for("nld-a.txt", ids)


def test_an_id_that_is_no_plain_name_gets_no_archive(
    tmp_path: Path, store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    site = next(s for s in store.sites.values() if s.lat and s.location_visibility == "exact")
    store.sites["fra-x/../../../y"] = site
    monkeypatch.setattr(tiles, "open_store", lambda *args: store)
    cut = fake_pmtiles(monkeypatch)
    out = io.StringIO()
    assert tiles.run(parse("--media", str(tmp_path), "--build", "20260926"), out) == 0
    assert "skipped site 'fra-x/../../../y'" in out.getvalue()
    assert all(target.name != "y.pmtiles" and ".." not in target.parts for target in cut)


def test_an_interrupted_run_leaves_no_new_archive(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_pmtiles(monkeypatch, fail_after=2)
    with pytest.raises(subprocess.CalledProcessError):
        tiles.run(parse("--media", str(tmp_path), "--build", "20260926"), io.StringIO())
    assert names(tmp_path / "tiles") == {"world.pmtiles"}
    assert not list(tmp_path.glob(".tiles-*"))


def test_unindexed_archives_of_the_tool_are_removed_and_others_stay(
    tmp_path: Path, store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_pmtiles(monkeypatch)
    folder = tmp_path / "tiles"
    folder.mkdir()
    leftover = "secret-secret.pmtiles"
    assert "secret" in store.sites
    for name in (leftover, "holiday.pmtiles", "notes.txt"):
        (folder / name).write_bytes(b"pm")
    out = io.StringIO()
    assert tiles.run(parse("--media", str(tmp_path), "--dry-run"), out) == 0
    assert f"would remove {leftover}" in out.getvalue()
    assert "holiday" not in out.getvalue()
    assert (folder / leftover).exists()
    out = io.StringIO()
    assert tiles.run(parse("--media", str(tmp_path), "--build", "20260926"), out) == 0
    assert f"removed {leftover}" in out.getvalue()
    assert leftover not in names(folder)
    assert {"holiday.pmtiles", "notes.txt", "world.pmtiles"} <= names(folder)


class FakeBucket:
    """The parts of S3Storage the upload uses."""

    bucket = "b"

    def __init__(self, objects: dict[str, bytes]) -> None:
        self.objects = objects
        self.client = self

    def get_paginator(self, operation: str) -> "FakeBucket":
        return self

    def paginate(self, Bucket: str, Prefix: str) -> list[dict[str, list[dict[str, str]]]]:
        return [{"Contents": [{"Key": k} for k in self.objects if k.startswith(Prefix)]}]

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        self.objects[key] = data

    async def get(self, key: str) -> bytes | None:
        return self.objects.get(key)

    async def delete(self, key: str) -> None:
        del self.objects[key]


def test_upload_removes_its_stale_archives_from_the_bucket(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake_pmtiles(monkeypatch)
    index = json.dumps({"archives": [{"file": "gone-gone.pmtiles"}]}).encode()
    stale = {"tiles/secret-secret.pmtiles", "tiles/gone-gone.pmtiles"}
    foreign = {
        "tiles/holiday.pmtiles",
        "tiles/assets/secret-secret.pmtiles",
        "2026/secret-secret.pmtiles",
    }
    bucket = FakeBucket({"tiles/index.json": index} | {k: b"old" for k in stale | foreign})
    monkeypatch.setattr(storage, "S3Storage", lambda: bucket)
    out = io.StringIO()
    args = ["--media", str(tmp_path), "--build", "20260926", "--upload"]
    assert tiles.run(parse(*args, "--dry-run"), out) == 0
    assert stale <= set(bucket.objects)
    for key in stale:
        assert f"would remove {key} from the bucket" in out.getvalue()
    assert tiles.run(parse(*args), io.StringIO()) == 0
    assert not stale & set(bucket.objects)
    assert foreign | {"tiles/world.pmtiles", "tiles/index.json"} <= set(bucket.objects)


def test_unchanged_archives_are_kept(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cut: list[str] = []
    monkeypatch.setattr(tiles.shutil, "which", lambda name: "/bin/pmtiles")

    def fake_extract(build: str, target: Path, bbox: object, zoom: int) -> None:
        cut.append(target.name)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b"pm")

    monkeypatch.setattr(tiles, "extract", fake_extract)
    args = parse("--media", str(tmp_path), "--build", "20260926")
    assert tiles.run(args, io.StringIO()) == 0
    first = list(cut)
    assert "world.pmtiles" in first and len(first) >= 2
    index = json.loads((tmp_path / "tiles" / "index.json").read_text())
    assert index["world"]["build"] == "20260926"
    assert {a["file"] for a in index["archives"]} == set(first) - {"world.pmtiles"}
    cut.clear()
    assert tiles.run(parse("--media", str(tmp_path), "--build", "20261001"), io.StringIO()) == 0
    assert cut == []
