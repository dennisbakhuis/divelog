import argparse
import errno
import io
import json
import os
import shutil
import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest

from divelog_server.core.config import get_settings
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
    args = parse("--media", str(tmp_path), "--build", "20260926", "--remove-many")
    assert tiles.run(args, out) == 0
    assert f"removed {leftover}" in out.getvalue()
    assert leftover not in names(folder)
    assert {"holiday.pmtiles", "notes.txt", "world.pmtiles"} <= names(folder)


class FakeBucket:
    """The parts of S3Storage the upload uses."""

    bucket = "b"

    def __init__(self, objects: dict[str, bytes], fails: str = "") -> None:
        self.objects = objects
        self.client = self
        self.fails = fails
        self.done: list[str] = []

    def get_paginator(self, operation: str) -> "FakeBucket":
        return self

    def paginate(self, Bucket: str, Prefix: str) -> list[dict[str, list[dict[str, str]]]]:
        return [{"Contents": [{"Key": k} for k in self.objects if k.startswith(Prefix)]}]

    def act(self, action: str) -> None:
        if self.fails and action.startswith(self.fails):
            raise OSError(action)
        self.done.append(action)

    async def put(self, key: str, data: bytes, content_type: str) -> None:
        self.act(f"put {key}")
        self.objects[key] = data

    async def get(self, key: str) -> bytes | None:
        return self.objects.get(key)

    async def delete(self, key: str) -> None:
        self.act(f"delete {key}")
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
    args = ["--media", str(tmp_path), "--build", "20260926", "--upload", "--remove-many"]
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


def built(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, bucket: FakeBucket) -> list[str]:
    """A media directory and bucket after one upload; returns the arguments of that run."""
    fake_pmtiles(monkeypatch)
    monkeypatch.setattr(storage, "S3Storage", lambda: bucket)
    args = ["--media", str(tmp_path / "media"), "--build", "20260926", "--upload"]
    assert tiles.run(parse(*args), io.StringIO()) == 0
    bucket.done.clear()
    return args


def snapshot(tmp_path: Path, bucket: FakeBucket) -> tuple[dict[str, bytes], dict[str, bytes]]:
    folder = tmp_path / "media" / "tiles"
    return {p.name: p.read_bytes() for p in folder.iterdir()}, dict(bucket.objects)


def break_a_site(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    log = tmp_path / "log"
    shutil.copytree(get_settings().DATA_ROOT, log)
    (log / "sites" / "zeelandbrug.md").write_text("---\n: [\n---\n")
    return ["--log", str(log)]


def missing_log(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    return ["--log", str(tmp_path / "nowhere")]


def no_placed_site(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    monkeypatch.setattr(tiles, "placed_sites", lambda store: [])
    return []


def empty_commons(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    (tmp_path / "empty").mkdir()
    return ["--commons", str(tmp_path / "empty")]


@pytest.mark.parametrize(
    ("spoil", "reason"),
    [
        (break_a_site, "does not load cleanly"),
        (missing_log, "no site is placed"),
        (no_placed_site, "no site is placed"),
        (empty_commons, "holds no sites"),
    ],
)
def test_a_log_that_is_not_whole_changes_nothing(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    spoil: Callable[[Path, pytest.MonkeyPatch], list[str]],
    reason: str,
) -> None:
    bucket = FakeBucket({})
    args = built(tmp_path, monkeypatch, bucket)
    before = snapshot(tmp_path, bucket)
    out = io.StringIO()
    extra = spoil(tmp_path, monkeypatch)
    assert tiles.run(parse(*args, *extra, "--force", "--remove-many"), out) == 1
    assert reason in out.getvalue()
    assert snapshot(tmp_path, bucket) == before and bucket.done == []


@pytest.mark.parametrize("where", ["local", "bucket"])
def test_removing_most_archives_needs_a_word(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, where: str
) -> None:
    bucket = FakeBucket({})
    args = built(tmp_path, monkeypatch, bucket)
    folder = tmp_path / "media" / "tiles"
    archives = len(list(folder.glob("*.pmtiles")))
    gone = [f"gone-{i}" for i in range(archives + 1)]
    index = json.dumps({"archives": [{"file": f"{n}.pmtiles"} for n in gone]})
    for name in gone:
        if where == "local":
            (folder / f"{name}.pmtiles").write_bytes(b"pm")
        else:
            bucket.objects[f"tiles/{name}.pmtiles"] = b"pm"
    if where == "local":
        (folder / "index.json").write_text(index)
    else:
        bucket.objects["tiles/index.json"] = index.encode()
    before = snapshot(tmp_path, bucket)
    out = io.StringIO()
    assert tiles.run(parse(*args), out) == 1
    assert "--remove-many" in out.getvalue() and "gone-0.pmtiles" in out.getvalue()
    assert snapshot(tmp_path, bucket) == before and bucket.done == []
    assert tiles.run(parse(*args, "--remove-many"), io.StringIO()) == 0
    assert not any("gone" in key for key in bucket.objects)
    assert where == "bucket" or not list(folder.glob("gone*"))


def with_an_old_archive(tmp_path: Path, bucket: FakeBucket) -> None:
    """An archive of a site since deleted: only the index in the bucket still knows it."""
    index = json.loads(bucket.objects["tiles/index.json"])
    index["archives"].append({"file": "gone-gone.pmtiles"})
    bucket.objects["tiles/index.json"] = json.dumps(index).encode()
    bucket.objects["tiles/gone-gone.pmtiles"] = b"pm"


def test_the_index_goes_up_last_and_old_archives_leave_after_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bucket = FakeBucket({})
    args = built(tmp_path, monkeypatch, bucket)
    with_an_old_archive(tmp_path, bucket)
    old_index = bucket.objects["tiles/index.json"]
    bucket.fails = "put tiles/world"
    with pytest.raises(OSError):
        tiles.run(parse(*args), io.StringIO())
    assert bucket.objects["tiles/index.json"] == old_index
    assert "tiles/gone-gone.pmtiles" in bucket.objects
    bucket.fails = "delete"
    bucket.done.clear()
    with pytest.raises(OSError):
        tiles.run(parse(*args), io.StringIO())
    assert bucket.done[-1] == "put tiles/index.json"
    assert json.loads(bucket.objects["tiles/index.json"])["removing"] == ["gone-gone.pmtiles"]
    bucket.fails = ""
    bucket.done.clear()
    assert tiles.run(parse(*args), io.StringIO()) == 0
    assert bucket.done[-3:] == [
        "put tiles/index.json",
        "delete tiles/gone-gone.pmtiles",
        "put tiles/index.json",
    ]
    assert "removing" not in json.loads(bucket.objects["tiles/index.json"])
    assert "tiles/gone-gone.pmtiles" not in bucket.objects


def test_local_archives_leave_only_after_the_new_index(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bucket = FakeBucket({})
    args = built(tmp_path, monkeypatch, bucket)
    old = tmp_path / "media" / "tiles" / "secret-secret.pmtiles"
    old.write_bytes(b"pm")

    def full_disk(path: Path, data: object) -> None:
        raise OSError("disk full")

    monkeypatch.setattr(tiles, "write_json", full_disk)
    with pytest.raises(OSError):
        tiles.run(parse(*args), io.StringIO())
    assert old.exists()


def test_archives_are_moved_in_from_another_disk(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def cross_device(real: Callable[..., None]) -> Callable[..., None]:
        def move(source: str, target: str, **kwargs: object) -> None:
            if ".tiles-" in str(source):
                raise OSError(errno.EXDEV, "cross-device link")
            real(source, target, **kwargs)

        return move

    fake_pmtiles(monkeypatch)
    monkeypatch.setattr(os, "rename", cross_device(os.rename))
    monkeypatch.setattr(os, "replace", cross_device(os.replace))
    assert tiles.run(parse("--media", str(tmp_path), "--build", "20260926"), io.StringIO()) == 0
    index = json.loads((tmp_path / "tiles" / "index.json").read_text())
    assert all((tmp_path / "tiles" / a["file"]).exists() for a in index["archives"])


@pytest.mark.parametrize("index", [b"<html>", b"[1]", b'{"archives": [1]}', b"\xff"])
def test_an_unreadable_index_in_the_bucket_is_repaired(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, index: bytes
) -> None:
    bucket = FakeBucket({})
    args = built(tmp_path, monkeypatch, bucket)
    bucket.objects["tiles/index.json"] = index
    out = io.StringIO()
    assert tiles.run(parse(*args), out) == 0
    assert "unreadable" in out.getvalue()
    assert json.loads(bucket.objects["tiles/index.json"])["archives"]
