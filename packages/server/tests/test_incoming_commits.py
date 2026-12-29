"""Commits made in another checkout count as soon as a push or a pull brings them in."""

import asyncio
import subprocess
import threading
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest
import pytest_asyncio
from httpx import AsyncClient

from divelog_server.core import deps
from divelog_server.core.config import get_settings
from divelog_server.store import git as git_module
from divelog_server.store.files import read_markdown, write_markdown
from divelog_server.store.log_repo import BehindError, ChangedError, LogRepo
from divelog_server.store.models import DiveRecord, PersonRecord
from divelog_server.store.store import Store
from tests.commons_repos import git

ADMIN = "/api/v1/admin"
DIVES = "/api/v1/dive/dives"


async def until(condition: Callable[[], bool]) -> None:
    """Let other tasks run until ``condition`` holds."""
    async with asyncio.timeout(10):
        while not condition():
            await asyncio.sleep(0.005)


@dataclass
class Log:
    """The server's checkout with its store, and another checkout of the same remote."""

    store: Store
    other: Path

    def elsewhere(self, relative: str, body: str | None = None, **fields: Any) -> None:
        """Change a Markdown record in the other checkout and push it."""
        meta, text = read_markdown(self.other / relative)
        write_markdown(self.other / relative, meta | fields, text if body is None else body)
        self.push(f"Change {relative}")

    def push(self, message: str) -> None:
        """Commit everything in the other checkout and push it."""
        git(self.other, "add", "-A")
        git(self.other, "commit", "-q", "-m", message)
        git(self.other, "pull", "-q", "--rebase")
        git(self.other, "push", "-q")

    async def write(self, number: int, title: str) -> None:
        """Change a dive on the server, as any route does."""

        def change(dive: DiveRecord) -> DiveRecord:
            dive.title = title
            return dive

        await self.store.update_dive(number, change, f"Title {title}")

    async def pushed(self) -> None:
        """Wait for the background push of the last write."""
        pending = self.store.git._pending
        assert pending is not None and await pending is True

    def stored(self, number: int) -> dict[str, Any]:
        """The frontmatter of a dive as the remote has it."""
        git(self.other, "pull", "-q", "--rebase")
        return read_markdown(self.other / "dives" / f"{number:05d}.md")[0]


def _clone(remote: Path, to: Path) -> Path:
    subprocess.run(["git", "clone", "-q", str(remote), str(to)], check=True, capture_output=True)
    return to


@pytest_asyncio.fixture
async def log(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[Log]:
    """The fixture log on a bare remote with two checkouts, the server's with git on."""
    monkeypatch.setattr(git_module, "BACKOFF_SECONDS", ())
    monkeypatch.setenv("GIT_ENABLED", "true")
    monkeypatch.setenv("GIT_SSH_KEY_PATH", "")
    get_settings.cache_clear()
    root = tmp_path / "data"
    git(root, "init", "-q", "-b", "main")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "log")
    remote = tmp_path / "remote.git"
    git(root, "clone", "-q", "--bare", str(root), str(remote))
    git(root, "remote", "add", "origin", str(remote))
    git(root, "fetch", "-q")
    git(root, "branch", "-q", "--set-upstream-to=origin/main")
    store = deps.get_store()
    yield Log(store, _clone(remote, tmp_path / "other"))
    if store.git._pending is not None:
        await asyncio.wait([store.git._pending])


async def test_a_push_that_brings_in_a_privacy_change_applies_it(
    log: Log, client: AsyncClient
) -> None:
    assert (await client.get(f"{DIVES}/1")).status_code == 200
    log.elsewhere("dives/00001.md", visibility="private")
    await log.write(2, "other dive")
    await log.pushed()
    assert (await client.get(f"{DIVES}/1")).status_code == 404
    await log.write(1, "written later")
    await log.pushed()
    assert log.stored(1)["visibility"] == "private"
    assert log.stored(1)["title"] == "written later"


async def test_a_push_brings_in_changes_of_every_kind(log: Log) -> None:
    store = log.store
    (log.other / "dives" / "00002.md").unlink()
    write_markdown(
        log.other / "dives" / "00009.md",
        {"number": 9, "date": "2024-02-01", "duration_min": 30, "visibility": "public"},
        "New.",
    )
    write_markdown(log.other / "trips" / "zeeland.md", {"slug": "zeeland", "name": "Trip"}, "")
    log.elsewhere("people/kim_de_boer.md", display="hidden")
    log.elsewhere("sites/ressel.md", location_visibility="region_only")
    log.elsewhere("regions/lot-karst.md", name="Lot")
    (log.other / "gear" / "items.json").write_text('[{"id": "reel", "name": "Reel"}]')
    log.push("Gear")
    await log.write(1, "mine")
    await log.pushed()
    assert store.sorted_numbers == [1, 3, 4, 9] and store.dives[1].title == "mine"
    assert store.people["kim_de_boer"].display == "hidden"
    assert store.sites["ressel"].location_visibility == "region_only"
    assert store.regions["lot-karst"].name == "Lot"
    assert set(store.trips) == {"zeeland"} and set(store.gear_items) == {"reel"}
    assert store.errors == []


async def test_only_changed_files_are_read_and_only_when_commits_came_in(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = log.store
    loads: list[frozenset[str] | None] = []
    real = Store.load

    def counted(self: Store, changed: frozenset[str] | None = None, **kwargs: Any) -> None:
        loads.append(changed)
        real(self, changed, **kwargs)

    monkeypatch.setattr(Store, "load", counted)
    await log.write(1, "nothing new upstream")
    await log.pushed()
    assert loads == []
    log.elsewhere("dives/00001.md", title="theirs")
    untouched = store.dives[2], store.sites["ressel"], store.people["ghost"]
    await log.write(3, "again")
    await log.pushed()
    assert loads == [frozenset({"dives/00001.md"})]
    assert store.dives[1].title == "theirs"
    after = store.dives[2], store.sites["ressel"], store.people["ghost"]
    assert all(a is b for a, b in zip(untouched, after, strict=True))


async def test_visitors_get_answers_during_a_load_but_not_a_dive_made_private(
    log: Log, client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = log.store
    loading, go_on = threading.Event(), threading.Event()
    real = LogRepo.load_personal

    def held(self: LogRepo, *args: Any) -> None:
        loading.set()
        assert go_on.wait(10)
        real(self, *args)

    monkeypatch.setattr(LogRepo, "load_personal", held)
    log.elsewhere("dives/00001.md", visibility="private")
    log.elsewhere("dives/00002.md", title="still public")
    await log.write(4, "push")
    try:
        await until(loading.is_set)
        assert (await client.get(f"{DIVES}/1")).status_code == 404
        assert (await client.get(f"{DIVES}/2")).status_code == 200
        numbers = [d["number"] for d in (await client.get(DIVES)).json()["dives"]]
        assert numbers == [2]
        writing = asyncio.create_task(log.write(1, "during the load"))
        await until(lambda: bool(store.lock._waiters))
        assert not writing.done()
    finally:
        go_on.set()
    await writing
    assert store.dives[1].visibility == "private"
    assert store.dives[2].title == "still public"


@pytest.mark.parametrize(
    "line", ["'visibility': 'private'", "visibility:   draft", "visibility: !!str private"]
)
async def test_every_way_to_write_the_visibility_counts(log: Log, line: str) -> None:
    path = log.store.dive_path(1)
    path.write_text(path.read_text().replace("visibility: public", line))
    assert log.store._no_longer_public(frozenset({"dives/00001.md"})) == {1}
    path.write_text("{number: 1, visibility: private}")
    assert log.store._no_longer_public(None) == {1}
    log.store.dive_path(2).write_text("---\nnumber: 2\ntitle: bad visibility\n---\n")
    assert log.store._no_longer_public(frozenset({"dives/00002.md"})) == set()


@pytest_asyncio.fixture
async def with_commons(log: Log, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Log:
    """The same log, served with a commons that can be pulled."""
    root = _clone(tmp_path / "remote.git", tmp_path / "commons")
    monkeypatch.setenv("COMMONS_ROOT", str(root))
    monkeypatch.setenv("COMMONS_GIT_ENABLED", "true")
    get_settings.cache_clear()
    deps.reset_store()
    return Log(deps.get_store(), log.other)


async def test_a_pull_reads_the_log_although_the_commons_cannot_be_pulled(
    with_commons: Log, client: AsyncClient, owner_client: AsyncClient, tmp_path: Path
) -> None:
    git(tmp_path / "commons", "checkout", "-q", "--detach")
    with_commons.elsewhere("dives/00001.md", visibility="private")
    response = await owner_client.post(f"{ADMIN}/repo/pull")
    assert response.status_code == 409
    assert response.json()["detail"].startswith("commons: ")
    assert (await client.get(f"{DIVES}/1")).status_code == 404


async def test_a_write_that_waits_for_a_pull_keeps_what_came_in(
    log: Log, owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = log.store
    pulled, go_on = asyncio.Event(), asyncio.Event()
    real_run = store.git._run

    async def held_run(*args: str) -> tuple[int, str]:
        result = await real_run(*args)
        if args[0] == "merge":
            pulled.set()
            await go_on.wait()
        return result

    monkeypatch.setattr(store.git, "_run", held_run)
    log.elsewhere("dives/00001.md", visibility="private")
    pulling = asyncio.create_task(owner_client.post(f"{ADMIN}/repo/pull"))
    await pulled.wait()
    writing = asyncio.create_task(log.write(1, "meanwhile"))
    await until(lambda: bool(store.lock._waiters))
    go_on.set()
    assert (await pulling).status_code == 200
    await writing
    assert store.dives[1].visibility == "private" and store.dives[1].title == "meanwhile"
    await log.pushed()
    assert log.stored(1)["visibility"] == "private"


async def test_a_pull_of_the_commons_reads_it_in(
    with_commons: Log, owner_client: AsyncClient, tmp_path: Path
) -> None:
    store = with_commons.store
    write_markdown(
        with_commons.other / "sites" / "bel-new.md", {"site_id": "bel-new", "name": "New"}, ""
    )
    with_commons.push("A new site")
    response = await owner_client.post(f"{ADMIN}/commons/pull")
    assert response.status_code == 200, response.text
    assert store.site_origin["bel-new"] == "commons"
    assert store.commons_head() == git(tmp_path / "commons", "rev-parse", "--short", "HEAD")


async def test_a_pull_also_reads_files_changed_by_hand(log: Log, owner_client: AsyncClient) -> None:
    path = log.store.dive_path(1)
    path.write_text(path.read_text().replace("depth_m: 20", "depth_m: 21"))
    assert (await owner_client.post(f"{ADMIN}/repo/pull")).status_code == 200
    assert log.store.dives[1].max_depth_m == 21


async def test_a_broken_file_loses_only_its_own_dive(log: Log) -> None:
    (log.other / "dives" / "00001.md").write_text("---\nnumber: [\n---\n")
    log.push("Broken")
    await log.write(3, "push")
    await log.pushed()
    assert log.store.sorted_numbers == [2, 3, 4]
    assert any(e.startswith("dives/00001.md") for e in log.store.errors)
    path = log.other / "dives" / "00001.md"
    path.write_text(log.store.dive_path(2).read_text().replace("number: 2", "number: 1"))
    log.push("Mended")
    await log.write(3, "push again")
    await log.pushed()
    assert log.store.sorted_numbers == [1, 2, 3, 4] and log.store.errors == []


@pytest.mark.parametrize("how", ["broken", "away"])
async def test_a_load_that_finds_no_dive_keeps_those_there_were(store: Store, how: str) -> None:
    if how == "broken":
        for path in (store.root / "dives").glob("*.md"):
            path.write_text("---\nnumber: 0\nvisibility: public\n---\n")
    else:
        (store.root / "dives").rename(store.root / "elsewhere")
    await store.reload()
    assert set(store.dives) == {1, 2, 3, 4}
    assert store.errors[0] == "dives: none could be read; kept those of before"


async def test_a_load_that_stops_halfway_changes_nothing_and_is_made_up_for(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = log.store
    with monkeypatch.context() as broken:
        broken.setattr(Store, "_load_manifest", lambda *args: 1 / 0)
        with pytest.raises(ZeroDivisionError):
            await store.reload()
        assert set(store.dives) == {1, 2, 3, 4} and store.sites and store.dives_by_site
        with pytest.raises(BehindError):
            await log.write(3, "over files nobody has read")
        log.elsewhere("dives/00001.md", title="theirs")
        assert await store.git.push()
        assert 1 not in store.dives and set(store.dives) == {2, 3, 4}
        assert any("not read again" in e for e in store.errors)
    log.elsewhere("dives/00002.md", title="later")
    await log.write(3, "push again")
    await log.pushed()
    assert store.dives[1].title == "theirs" and store.dives[2].title == "later"
    assert store.errors == []


def test_a_broken_index_of_reference_maps_is_reported(store: Store) -> None:
    (store.root / "maps" / "reference" / "index.json").write_text("{")
    store.load()
    assert set(store.dives) == {1, 2, 3, 4}
    assert any(e.startswith("maps/reference/index.json: ") for e in store.errors)


async def test_a_number_corrected_after_a_mix_up_gives_every_dive_its_own_text(log: Log) -> None:
    store = log.store
    meta, body = read_markdown(log.other / "dives" / "00002.md")
    write_markdown(log.other / "dives" / "00004.md", meta, "Text of four")
    log.push("Wrong number")
    assert (await store.git.pull())[0]
    assert store.dives[2].body_md == body
    assert [e for e in store.errors if e.startswith("dives/00004.md")]
    log.elsewhere("dives/00004.md", number=4)
    assert (await store.git.pull())[0]
    assert store.dives[2].body_md == body and store.dives[4].body_md == "Text of four\n"
    await log.write(2, "later")
    assert read_markdown(store.dive_path(2))[1] == body and store.errors == []


async def test_a_dive_is_not_deleted_for_another_that_got_its_number(
    log: Log, owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    store, dives = log.store, log.other / "dives"
    (one, first), (two, second) = (read_markdown(dives / f"0000{n}.md") for n in (1, 2))
    write_markdown(dives / "00001.md", two | {"number": 1}, second)
    write_markdown(dives / "00002.md", one | {"number": 2}, first)
    log.push("Swap")
    loading, go_on = asyncio.Event(), asyncio.Event()
    real = store._take_in

    async def held(changed: frozenset[str] | None) -> None:
        loading.set()
        await go_on.wait()
        await real(changed)

    monkeypatch.setattr(store.git, "on_incoming", held)
    pull = asyncio.create_task(store.git.pull())
    await loading.wait()
    waiting = [
        asyncio.create_task(owner_client.delete(f"{ADMIN}/dives/1")),
        asyncio.create_task(owner_client.delete(f"{ADMIN}/dives/3")),
    ]
    writing = asyncio.create_task(log.write(2, "meant for the second dive"))
    await until(lambda: len(store.lock._waiters or ()) == 3)
    go_on.set()
    assert (await pull)[0]
    assert (await waiting[0]).status_code == 409 and (await waiting[1]).status_code == 204
    with pytest.raises(ChangedError):
        await writing
    assert store.dives[1].body_md == second and store.dives[2].body_md == first
    assert 3 not in store.dives and not store.dives[2].title


async def test_every_write_catches_up_after_a_load_that_failed(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = log.store
    log.elsewhere("people/kim_de_boer.md", display="hidden")
    log.elsewhere("sites/ressel.md", location_visibility="region_only")
    with monkeypatch.context() as broken:
        broken.setattr(Store, "_load_manifest", lambda *args: 1 / 0)
        assert (await store.git.pull())[0]
    assert store.behind and store.people["kim_de_boer"].display != "hidden"

    def bio(person: PersonRecord) -> PersonRecord:
        person.body_md = "Bio"
        return person

    await store.update_person("kim_de_boer", bio, "Bio")
    assert read_markdown(store.person_path("kim_de_boer"))[0]["display"] == "hidden"
    assert store.sites["ressel"].location_visibility == "region_only" and not store.behind


@pytest.mark.parametrize("route", ["commons/pull", "repo/pull"])
async def test_writes_go_on_while_the_commons_is_fetched(
    with_commons: Log, owner_client: AsyncClient, monkeypatch: pytest.MonkeyPatch, route: str
) -> None:
    store = with_commons.store
    assert store.commons is not None
    fetching, go_on = asyncio.Event(), asyncio.Event()
    real = store.commons.git._run

    async def held(*args: str) -> tuple[int, str]:
        if args[0] == "fetch":
            fetching.set()
            await go_on.wait()
        return await real(*args)

    monkeypatch.setattr(store.commons.git, "_run", held)
    pull = asyncio.create_task(owner_client.post(f"{ADMIN}/{route}"))
    await fetching.wait()
    try:
        async with asyncio.timeout(10):
            await with_commons.write(1, "meanwhile")
    finally:
        go_on.set()
    assert (await pull).status_code == 200 and store.dives[1].title == "meanwhile"


async def test_writes_go_on_while_the_log_is_fetched(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    fetching, go_on = asyncio.Event(), asyncio.Event()
    real = log.store.git._run

    async def held(*args: str) -> tuple[int, str]:
        if args[0] in ("fetch", "pull"):
            fetching.set()
            await go_on.wait()
        return await real(*args)

    monkeypatch.setattr(log.store.git, "_run", held)
    pull = asyncio.create_task(log.store.git.pull())
    await fetching.wait()
    try:
        async with asyncio.timeout(10):
            await log.write(1, "meanwhile")
    finally:
        go_on.set()
    assert (await pull)[0] and log.store.dives[1].title == "meanwhile"
