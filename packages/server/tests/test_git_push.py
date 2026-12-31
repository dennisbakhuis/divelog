"""GitRepo's background push: commits during a push, the repository lock and error states."""

import asyncio
import os
import shlex
import subprocess
from pathlib import Path

import pytest

from divelog_server.store import git as git_module
from divelog_server.store.git import GitRepo

IDENTITY = {
    "GIT_AUTHOR_NAME": "Sam",
    "GIT_AUTHOR_EMAIL": "sam@example.org",
    "GIT_COMMITTER_NAME": "Sam",
    "GIT_COMMITTER_EMAIL": "sam@example.org",
}


def _git(root: Path, *args: str) -> str:
    return subprocess.run(
        ["git", "-C", str(root), *args],
        check=True,
        capture_output=True,
        text=True,
        env={**os.environ, **IDENTITY},
    ).stdout.strip()


@pytest.fixture(autouse=True)
def no_backoff(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(git_module, "BACKOFF_SECONDS", ())


@pytest.fixture
def remote(tmp_path: Path) -> Path:
    """A bare remote with one commit on ``main``."""
    bare = tmp_path / "remote.git"
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(bare)], check=True)
    seed = tmp_path / "seed"
    subprocess.run(["git", "clone", "-q", str(bare), str(seed)], check=True, capture_output=True)
    (seed / "a.md").write_text("a\n")
    _git(seed, "add", "-A")
    _git(seed, "commit", "-q", "-m", "init")
    _git(seed, "push", "-q", "origin", "HEAD:main")
    return bare


def _clone(remote: Path, to: Path) -> GitRepo:
    subprocess.run(["git", "clone", "-q", str(remote), str(to)], check=True, capture_output=True)
    return GitRepo(to, author_name="Sam", author_email="sam@example.org")


def _remote_log(remote: Path) -> list[str]:
    return _git(remote, "log", "--format=%s", "main").splitlines()


async def test_a_commit_during_a_push_is_pushed_by_the_same_task(
    remote: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repo = _clone(remote, tmp_path / "work")
    real_run = repo._run
    pushing = asyncio.Event()
    release = asyncio.Event()

    async def slow_run(*args: str) -> tuple[int, str]:
        if args[0] == "push" and not pushing.is_set():
            pushing.set()
            await release.wait()
        return await real_run(*args)

    monkeypatch.setattr(repo, "_run", slow_run)
    (repo.root / "b.md").write_text("b\n")
    async with repo.lock:
        assert await repo.commit("B")
    await pushing.wait()
    (repo.root / "c.md").write_text("c\n")
    async with repo.lock:
        assert await repo.commit("C")
    release.set()
    assert repo._pending is not None
    assert await repo._pending is True
    assert _remote_log(remote)[:2] == ["C", "B"]
    assert repo.state == "clean"


async def test_the_rebase_waits_for_a_writer_holding_the_lock(
    remote: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    repo = _clone(remote, tmp_path / "work")
    real_run = repo._run
    calls: list[str] = []

    async def recording_run(*args: str) -> tuple[int, str]:
        calls.append(args[0])
        return await real_run(*args)

    monkeypatch.setattr(repo, "_run", recording_run)
    async with repo.lock:
        (repo.root / "b.md").write_text("b\n")
        assert await repo.commit("B")
        for _ in range(50):
            await asyncio.sleep(0.01)
            if "fetch" in calls:
                break
        await asyncio.sleep(0.1)
        assert "rebase" not in calls
    assert repo._pending is not None
    assert await repo._pending is True
    assert "rebase" in calls
    assert _remote_log(remote)[0] == "B"


async def test_a_failed_add_is_an_error(tmp_path: Path) -> None:
    root = tmp_path / "work"
    root.mkdir()
    _git(root, "init", "-q")
    (root / "a.md").write_text("a\n")
    (root / ".git" / "index.lock").write_text("")
    repo = GitRepo(root, author_name="Sam", author_email="sam@example.org")
    assert await repo.commit("A") is False
    assert repo.state == "error"
    assert repo.last_error and "index.lock" in repo.last_error


async def test_a_conflict_is_not_masked_by_the_next_commit(remote: Path, tmp_path: Path) -> None:
    other = tmp_path / "other"
    subprocess.run(["git", "clone", "-q", str(remote), str(other)], check=True)
    (other / "a.md").write_text("theirs\n")
    _git(other, "commit", "-q", "-am", "theirs")
    _git(other, "push", "-q")
    repo = _clone(remote, tmp_path / "work")
    _git(repo.root, "reset", "-q", "--hard", "origin/main~1")
    (repo.root / "a.md").write_text("mine\n")
    async with repo.lock:
        assert await repo.commit("mine")
    assert repo._pending is not None
    assert await repo._pending is False
    assert repo.state == "conflict"

    (repo.root / "b.md").write_text("b\n")
    async with repo.lock:
        assert await repo.commit("B")
    assert repo.state == "conflict"
    assert await repo._pending is False
    assert repo.state == "conflict"
    assert (await repo.status())["state"] == "conflict"


async def test_asking_for_the_status_leaves_the_index_alone(remote: Path, tmp_path: Path) -> None:
    """A refresh of the index takes its lock, and a commit at that moment would fail."""
    repo = _clone(remote, tmp_path / "log")
    os.utime(repo.root / "a.md", (1, 1))
    index = repo.root / ".git" / "index"
    before = index.stat().st_mtime_ns, index.read_bytes()
    assert (await repo.status())["state"] == "clean"
    assert (index.stat().st_mtime_ns, index.read_bytes()) == before


def _ssh_options(repo: GitRepo) -> list[str]:
    return shlex.split(repo._env().get("GIT_SSH_COMMAND", ""))


@pytest.fixture
def key(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A deploy key, on a machine whose own list of servers is ``tmp_path/system``."""
    monkeypatch.setattr(git_module, "SYSTEM_KNOWN_HOSTS", tmp_path / "system")
    path = tmp_path / "key"
    path.write_text("not a key")
    return path


def _with_key(tmp_path: Path, key: Path, **options: str) -> GitRepo:
    return GitRepo(
        tmp_path,
        author_name="Sam",
        author_email="sam@example.org",
        ssh_key_path=str(key),
        state_dir=tmp_path / "my state",
        **options,  # type: ignore[arg-type]
    )


def test_only_the_named_servers_are_accepted_when_there_is_a_list(
    tmp_path: Path, key: Path
) -> None:
    given = _with_key(tmp_path, key, known_hosts="/etc/git hosts")
    assert 'UserKnownHostsFile="/etc/git hosts"' in _ssh_options(given)
    assert "StrictHostKeyChecking=yes" in _ssh_options(given)

    (tmp_path / "system").write_text("git.example.org ssh-ed25519 AAAA\n")
    options = _ssh_options(_with_key(tmp_path, key))
    assert f'UserKnownHostsFile="{tmp_path / "system"}"' in options
    assert "StrictHostKeyChecking=yes" in options
    assert not (tmp_path / "my state").exists()


def test_without_a_list_the_first_key_is_kept_with_the_state(tmp_path: Path, key: Path) -> None:
    (tmp_path / "system").write_text("")
    options = _ssh_options(_with_key(tmp_path, key))
    assert f'UserKnownHostsFile="{tmp_path / "my state" / "known_hosts"}"' in options
    assert "StrictHostKeyChecking=accept-new" in options
    assert (tmp_path / "my state").is_dir()


async def test_git_runs_ssh_with_those_options(
    tmp_path: Path, key: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A stand-in for ssh writes down how git calls it; nothing is connected."""
    commands = tmp_path / "bin"
    commands.mkdir()
    seen = tmp_path / "seen"
    (commands / "ssh").write_text(f'#!/bin/sh\nprintf "%s\\n" "$@" > "{seen}"\nexit 1\n')
    (commands / "ssh").chmod(0o755)
    monkeypatch.setenv("PATH", f"{commands}{os.pathsep}{os.environ['PATH']}")
    repo = _with_key(tmp_path, key, known_hosts="/etc/git hosts")
    _git(tmp_path, "init", "-q")
    _git(tmp_path, "remote", "add", "origin", "git@git.example.org:log.git")
    assert (await repo._run("fetch"))[0] != 0
    arguments = seen.read_text().splitlines()
    assert 'UserKnownHostsFile="/etc/git hosts"' in arguments
    assert "StrictHostKeyChecking=yes" in arguments and str(key) in arguments
