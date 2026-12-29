"""A server that was stopped halfway a git command starts on its branch and loses no commit."""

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
