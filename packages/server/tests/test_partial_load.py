"""Reading only the changed files gives the same log as reading everything."""

import json
import random
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from divelog_server.store.files import write_markdown
from divelog_server.store.log_repo import ConflictError
from divelog_server.store.models import DiveRecord, SiteRecord
from divelog_server.store.sources import CommonsSource
from divelog_server.store.store import CommonsEditError, MapInUseError, Store

IDS = ("aa", "bb", "cc", "dd")
SITES = tuple(f"fra-{name}" for name in IDS)
FOLDERS = ("dives", "people", "trips", "regions", "sites", "maps/drawn", "imports")
STEPS = 70


def names(folder: str) -> tuple[Any, ...]:
    """The keys the records of a folder choose from."""
    return {"dives": (1, 2, 3, 4, 5, 6), "sites": SITES}.get(folder, IDS)


def fields(folder: str, key: Any, rng: random.Random) -> dict[str, Any]:
    """The frontmatter or JSON of a valid record with ``key``."""
    if folder == "dives":
        return {
            "number": key,
            "date": f"2024-01-0{rng.randint(1, 9)}",
            "duration_min": rng.randint(10, 60),
            "visibility": rng.choice(["public", "private", "draft"]),
            "site": rng.choice(SITES),
            "people": rng.sample(IDS, 2),
            "media": [{"id": f"m{key}", "key": "repo:media/a.jpg", "kind": "photo"}],
        }
    if folder == "people":
        return {"id": key, "slug": rng.choice(IDS), "first_name": rng.choice(IDS)}
    if folder == "trips":
        return {"slug": key, "name": rng.choice(IDS)}
    if folder == "regions":
        return {"region": key, "name": rng.choice(IDS)}
    if folder == "sites" and rng.random() < 0.4:
        return {"site_id": key, "extends": "commons", "aliases": [rng.choice(IDS)]}
    if folder == "sites":
        fork = {"forked_from": "commons@1"} if rng.random() < 0.3 else {}
        return {"site_id": key, "name": rng.choice(IDS), **fork}
    if folder == "maps/drawn":
        return {
            "id": key,
            "site_id": rng.choice(SITES),
            "kind": "sitemap",
            "sort": rng.randint(0, 3),
        }
    created = f"2024-01-0{rng.randint(1, 9)}T10:00:00Z"
    return {
        "id": key,
        "format": "x",
        "original_name": "",
        "storage_key": "k",
        "created_at": created,
    }


def file_of(root: Path, folder: str, key: Any) -> Path:
    name = f"{key:05d}" if isinstance(key, int) else key
    return root / folder / (name + (".json" if folder in ("maps/drawn", "imports") else ".md"))


def edit(root: Path, rng: random.Random, folder: str) -> set[str]:
    """One change of a file as somebody makes it elsewhere; the paths that changed."""
    path = file_of(root, folder, rng.choice(names(folder)))
    what = rng.random()
    if what < 0.15:
        path.unlink(missing_ok=True)
    elif what < 0.3 and path.exists():
        path.write_text(path.read_text().replace(":", ": [", 1))
    elif what < 0.4 and path.exists():
        to = file_of(root, folder, rng.choice(names(folder)))
        path.replace(to)
        return {str(p.relative_to(root)) for p in (path, to)}
    else:
        stem = int(path.stem) if folder == "dives" else path.stem
        key = stem if rng.random() < 0.7 else rng.choice(names(folder))
        meta = fields(folder, key, rng)
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.suffix == ".json":
            path.write_text(json.dumps(meta))
        else:
            write_markdown(path, meta, f"Text {rng.random()}")
    return {str(path.relative_to(root))}


def edit_other(root: Path, rng: random.Random) -> set[str]:
    """A change of a file that holds no single record."""
    relative, texts = rng.choice(
        [
            ("gear/items.json", ['[{"id": "reel", "name": "Reel"}]', "[]", "{", '[{"id": 1}]']),
            ("maps/seed/aa.json", ["{}", None]),
            ("divelog.yaml", ["format: 1\n", "format: 7\n", None]),
            ("media/manifest.json", ['{"a.jpg": {"public": false}}', "{}", None]),
        ]
    )
    text, path = rng.choice(texts), root / relative
    if text is None:
        path.unlink(missing_ok=True)
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    return {relative}


async def write(store: Store, rng: random.Random) -> None:
    """A write on the server; one that is refused changes nothing."""

    def retitle(record: Any) -> Any:
        record.body_md = f"Written {rng.random()}"
        return record

    def renumber(dive: DiveRecord) -> DiveRecord:
        dive.number = rng.choice(names("dives"))
        return dive

    new = DiveRecord(number=store.next_dive_number(), date=date(2024, 2, 1), duration_min=9)
    number, name, site = rng.choice(names("dives")), rng.choice(IDS), rng.choice(SITES)
    writes: list[Callable[[], Any]] = [
        lambda: store.update_dive(number, retitle, "x"),
        lambda: store.update_dive(number, renumber, "x"),
        lambda: store.delete_dive(number, "x"),
        lambda: store.add_dive(lambda: new, lambda dive: "x"),
        lambda: store.update_person(name, retitle, "x"),
        lambda: store.delete_person(name, "x"),
        lambda: store.update_trip(name, retitle, "x"),
        lambda: store.update_region(name, retitle, "x"),
        lambda: store.update_site(site, retitle, "x"),
        lambda: store.create_site(SiteRecord(site_id=site, name="New"), "x"),
        lambda: store.delete_site(site, "x"),
        lambda: store.order_maps(site, list(IDS), "x"),
        lambda: store.delete_map(name, "x"),
    ]
    try:
        await rng.choice(writes)()
    except (KeyError, ConflictError, CommonsEditError, MapInUseError, ValueError):
        return


def texts(root: Path) -> dict[str, str]:
    return {str(p.relative_to(root)): p.read_text() for p in root.rglob("*") if p.is_file()}


def view(store: Store) -> dict[str, Any]:
    """Everything a load fills in."""
    kinds = "dives people trips gear_items imports sites regions maps site_origin map_origin"
    more = "seed_maps manifest errors status media_public media_hidden person_by_slug maps_by_site"
    view = {name: getattr(store, name) for name in f"{kinds} {more} sorted_numbers".split()}
    return view | {"overlays": store.log_sites.overlays, "trips_owner": store.trips_owner.trips}


@pytest.mark.parametrize("seed", range(5))
async def test_a_load_of_changed_files_equals_a_load_of_everything(
    tmp_path: Path, seed: int
) -> None:
    rng = random.Random(seed)
    root, shared = tmp_path / "log", tmp_path / "commons"
    for site in SITES[:3]:
        write_markdown(shared / "sites" / f"{site}.md", {"site_id": site, "name": site}, "")
    for number in names("dives")[:4]:
        write_markdown(file_of(root, "dives", number), fields("dives", number, rng), "")
    write_markdown(root / "dives" / "00099.md", fields("dives", 99, rng), "")
    store = Store(root, commons=CommonsSource(shared))
    store.load()
    for _ in range(STEPS):
        before = texts(root)
        unread = {e.split(":")[0] for e in store.errors if "does not exist" not in e}
        for _ in range(rng.randint(0, 2)):
            await write(store, rng)
        after = texts(root)
        broken = {f for f in unread & before.keys() if f.startswith(FOLDERS)}
        assert {f: before[f] for f in broken} == {f: after.get(f) for f in broken}
        changed: set[str] = set()
        for _ in range(rng.randint(1, 3)):
            changed |= (
                edit_other(root, rng)
                if rng.random() < 0.2
                else edit(root, rng, rng.choice(FOLDERS))
            )
        commons = rng.random() < 0.3
        if commons:
            edit(shared, rng, rng.choice(("sites", "regions", "maps/drawn")))
        await store.read_again(frozenset(changed), commons=commons)
        everything = Store(root, commons=CommonsSource(shared))
        everything.load()
        assert view(store) == view(everything)
