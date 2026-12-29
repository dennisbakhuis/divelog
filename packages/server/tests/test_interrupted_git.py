"""A server that was stopped halfway a git command starts on its branch and loses no commit."""

import json
import os
import signal
import subprocess
from pathlib import Path

import pytest

from divelog_server.core import deps
from divelog_server.store import git as git_module
from divelog_server.store.files import read_markdown, write_markdown
from divelog_server.store.store import Store
from tests.commons_repos import git
from tests.test_incoming_commits import Log, until
from tests.test_incoming_commits import log as log


def edit(root: Path, number: int, title: str) -> None:
    path = root / "dives" / f"{number:05d}.md"
    meta, body = read_markdown(path)
    write_markdown(path, meta | {"title": title}, body)


async def killed_rebase(log: Log, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Kill the rebase of an unpushed write while it checks files out; the checkout."""
    root = log.store.root
    log.elsewhere("dives/00003.md", title="theirs")
    with monkeypatch.context() as patch:
        patch.setattr(log.store.git, "schedule_push", lambda: None)
        await log.write(1, "mine")
    hook, busy = root / ".git" / "hooks" / "post-checkout", root / ".git" / "busy"
    hook.parent.mkdir(exist_ok=True)
    hook.write_text(f"#!/bin/sh\ntouch '{busy}'\nsleep 30\n")
    hook.chmod(0o755)
    git(root, "fetch", "-q")
    rebase = subprocess.Popen(
        ["git", "-C", str(root), "rebase", "--quiet"],
        start_new_session=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    await until(busy.exists)
    os.killpg(rebase.pid, signal.SIGKILL)
    rebase.wait()
    hook.unlink()
    assert (root / ".git" / "rebase-merge").is_dir()
    return root


def restarted() -> Store:
    deps.reset_store()
    return deps.get_store()


async def test_writes_after_a_killed_rebase_are_kept(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = await killed_rebase(log, monkeypatch)
    store = restarted()
    assert git(root, "symbolic-ref", "--short", "HEAD") == "main"
    assert not (root / ".git" / "rebase-merge").exists()
    assert store.dives[1].title == "mine"
    later = Log(store, log.other)
    await later.write(2, "later")
    await later.pushed()
    assert [store.dives[n].title for n in (1, 2, 3)] == ["mine", "later", "theirs"]
    assert [later.stored(n).get("title") for n in (1, 2, 3)] == ["mine", "later", "theirs"]


@pytest.mark.parametrize("damaged", [False, True])
async def test_commits_made_on_an_unfinished_rebase_come_back(
    log: Log, monkeypatch: pytest.MonkeyPatch, damaged: bool
) -> None:
    root = await killed_rebase(log, monkeypatch)
    edit(root, 2, "later")
    git(root, "commit", "-qam", "Later")
    if damaged:
        for path in (root / ".git" / "rebase-merge").iterdir():
            path.unlink()
    store = restarted()
    assert git(root, "symbolic-ref", "--short", "HEAD") == "main"
    assert [store.dives[n].title for n in (1, 2)] == ["mine", "later"]
    assert await store.git.push()
    assert git(root, "status", "--porcelain") == ""
    assert [Log(store, log.other).stored(n)["title"] for n in (1, 2, 3)] == [
        "mine",
        "later",
        "theirs",
    ]


async def test_a_commit_that_does_not_fit_any_more_stays_under_a_ref(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = await killed_rebase(log, monkeypatch)
    path = root / "dives" / "00001.md"
    path.write_text(path.read_text().replace("site: ", "title: also dive 1\nsite: "))
    git(root, "commit", "-qam", "Later")
    commit = git(root, "rev-parse", "HEAD")
    store = restarted()
    assert store.dives[1].title == "mine" and git(root, "status", "--porcelain") == ""
    assert store.git.last_error
    assert git(root, "for-each-ref", "--format=%(objectname)", git_module.SAVED_REFS) == commit


async def test_a_replayed_commit_is_not_put_back_twice(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = await killed_rebase(log, monkeypatch)
    git(root, "cherry-pick", "main")
    store = restarted()
    subjects = git(root, "log", "--format=%s", "origin/main..main").splitlines()
    assert subjects == ["Title mine"] and store.git.last_error is None


async def test_an_unfinished_merge_is_undone(log: Log) -> None:
    root = log.store.root
    git(root, "checkout", "-q", "-b", "side")
    edit(root, 1, "side")
    git(root, "commit", "-qam", "Side")
    git(root, "checkout", "-q", "main")
    git(root, "merge", "-q", "--no-commit", "--no-ff", "side")
    store = restarted()
    assert not (root / ".git" / "MERGE_HEAD").exists()
    assert store.dives[1].title != "side" and git(root, "status", "--porcelain") == ""


async def test_a_lock_left_behind_does_not_stop_later_writes(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(git_module, "LOCK_SECONDS", 0)
    lock = log.store.root / ".git" / "index.lock"
    lock.touch()
    later = Log(restarted(), log.other)
    await later.write(1, "later")
    await later.pushed()
    assert not lock.exists() and later.stored(1)["title"] == "later"


async def test_a_checkout_without_a_branch_is_reported(log: Log) -> None:
    git(log.store.root, "checkout", "-q", "--detach")
    store = restarted()
    assert store.git.state == "error" and store.git.last_error == "no branch is checked out"


async def test_a_healthy_checkout_is_left_as_it_is(log: Log) -> None:
    root = log.store.root
    edit(root, 1, "by hand")
    head = git(root, "rev-parse", "HEAD")
    assert restarted().dives[1].title == "by hand"
    assert git(root, "rev-parse", "HEAD") == head
    assert git(root, "for-each-ref", git_module.SAVED_REFS) == ""


def cut_off(root: Path, how: str) -> None:
    """Let git die or fail when it checks out dive 3, after the files before it."""
    (root / ".git" / "info").mkdir(exist_ok=True)
    (root / ".git" / "info" / "attributes").write_text("dives/00003.md filter=stop\n")
    git(root, "config", "filter.stop.smudge", how)
    git(root, "config", "filter.stop.required", "true")


def no_longer_cut_off(root: Path) -> None:
    (root / ".git" / "info" / "attributes").unlink()


def upstream_changes(log: Log) -> None:
    """Change dives 1 to 3 and add one, elsewhere."""
    for number in (1, 2, 3):
        edit(log.other, number, "theirs")
    path = log.other / "dives" / "00001.md"
    meta, body = read_markdown(path)
    write_markdown(log.other / "dives" / "00002-new.md", meta | {"number": 9}, body)
    log.push("Many files")


@pytest.mark.parametrize("command", ["pull", "push"])
async def test_an_update_cut_off_with_the_server_is_finished_at_the_next_start(
    log: Log, monkeypatch: pytest.MonkeyPatch, command: str
) -> None:
    upstream_changes(log)
    root = log.store.root
    if command == "push":
        (root / "imports").mkdir(exist_ok=True)
        (root / "imports" / "note.txt").write_text("mine")
        git(root, "add", "-A")
        git(root, "commit", "-qm", "Mine")
    (root / "by-hand.txt").write_text("by hand")
    cut_off(root, "kill -9 $PPID; cat")
    with monkeypatch.context() as stopped:
        stopped.setattr(log.store.git, "settle", lambda: None)
        run = log.store.git.pull if command == "pull" else log.store.git.push
        assert not (await run() if command == "push" else (await run())[0])
    no_longer_cut_off(root)
    assert git(root, "status", "--porcelain") != "?? by-hand.txt"
    monkeypatch.setattr(git_module, "LOCK_SECONDS", 0)
    store = restarted()
    assert git(root, "status", "--porcelain") == "?? by-hand.txt"
    assert not (root / ".git" / git_module.MARKER).exists()
    later = Log(store, log.other)
    await later.write(4, "later")
    await later.pushed()
    assert [store.dives[n].title for n in (1, 2, 3, 4)] == ["theirs"] * 3 + ["later"]
    assert 9 in store.dives and later.stored(3)["title"] == "theirs"


@pytest.mark.parametrize("how", ["kill -9 $PPID; cat", "false"])
async def test_a_pull_that_git_breaks_off_is_repaired_at_once(
    log: Log, monkeypatch: pytest.MonkeyPatch, how: str
) -> None:
    upstream_changes(log)
    root = log.store.root
    monkeypatch.setattr(git_module, "LOCK_SECONDS", 0)
    cut_off(root, how)
    real = log.store.git.settle

    def settle() -> None:
        no_longer_cut_off(root)
        real()

    monkeypatch.setattr(log.store.git, "settle", settle)
    assert (await log.store.git.pull())[0]
    assert {log.store.dives[n].title for n in (1, 2, 3)} == {"theirs"}
    assert git(root, "status", "--porcelain") == ""


async def test_nothing_is_repaired_or_committed_when_it_cannot_be_saved(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    root, repo = log.store.root, log.store.git
    head = git(root, "rev-parse", "HEAD")
    marker = root / ".git" / git_module.MARKER
    marker.write_text(json.dumps({"branch": "main", "before": head, "target": head}))
    edit(root, 1, "by hand")
    monkeypatch.setattr(repo, "_save", lambda git_dir: None)
    repo.settle()
    assert repo.state == "error" and marker.exists()
    assert read_markdown(root / "dives" / "00001.md")[0]["title"] == "by hand"
    assert not await repo.commit("Half")
    assert git(root, "rev-parse", "HEAD") == head


@pytest.mark.parametrize("operation", ["merge", "rebase"])
@pytest.mark.parametrize("added", [False, True])
async def test_a_resolution_by_hand_is_kept(log: Log, operation: str, added: bool) -> None:
    root = log.store.root
    meta, _ = read_markdown(root / "dives" / "00001.md")
    log.elsewhere("dives/00001.md", "Theirs")
    write_markdown(root / "dives" / "00001.md", meta, "Mine")
    git(root, "commit", "-qam", "Mine")
    git(root, "fetch", "-q")
    with pytest.raises(subprocess.CalledProcessError):
        git(root, operation, "origin/main")
    write_markdown(root / "dives" / "00001.md", meta, "Resolved by hand")
    (root / "new.txt").write_text("New by hand")
    if added:
        git(root, "add", "dives/00001.md")
    restarted()
    ref = git(root, "for-each-ref", "--format=%(refname)", git_module.SAVED_REFS)
    assert "Resolved by hand" in git(root, "show", f"{ref}:dives/00001.md")
    assert git(root, "show", f"{ref}:new.txt") == "New by hand"
    assert "Mine" in (root / "dives" / "00001.md").read_text()


async def test_a_lock_that_cannot_be_removed_does_not_stop_the_start(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(git_module, "LOCK_SECONDS", 0)
    folder = log.store.root / ".git"
    (folder / "index.lock").touch()
    folder.chmod(0o555)
    try:
        store = restarted()
    finally:
        folder.chmod(0o755)
    assert store.dives and store.git.state == "error"
    assert store.git.last_error and "index.lock" in store.git.last_error


async def test_a_lock_of_a_stopped_fetch_goes_too(
    log: Log, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(git_module, "LOCK_SECONDS", 0)
    (log.store.root / ".git" / "refs" / "remotes" / "origin" / "main.lock").touch()
    log.elsewhere("dives/00001.md", title="theirs")
    store = restarted()
    assert (await store.git.pull())[0] and store.dives[1].title == "theirs"
