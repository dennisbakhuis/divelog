"""Commit and push the data repository after admin writes.

Every write becomes one commit authored by the owner. Pushing happens in the background: fetch
and rebase after the local commit (so a dirty tree never blocks it), then push, with a short
retry ladder. A rebase conflict is aborted and reported; the store keeps serving local data.

One repository lock (:attr:`GitRepo.lock`, which the store writes under) covers the file writes,
the commit, the rebase and the fast-forward of a pull, so a background rebase never runs while a
writer changes files or commits; fetching and pushing need no lock. A commit made while a push
is running is pushed by that same background task before it ends.

When a rebase or a pull brings in commits made elsewhere, :attr:`GitRepo.on_incoming` runs
before the lock is released, so that no writer works on records from before them.

A server that is stopped halfway can leave a rebase or a fast-forward unfinished, with files cut
off. A marker in the git folder tells, and :meth:`GitRepo.settle` repairs it at the next start,
before the files are read.
"""

import asyncio
import json
import logging
import os
import re
import shlex
import shutil
import subprocess
import time
from collections.abc import Awaitable, Callable
from contextlib import suppress
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from pathlib import Path

from divelog_server.store.files import write_text

logger = logging.getLogger(__name__)

_REBASE_DIRS = ("rebase-merge", "rebase-apply")
BACKOFF_SECONDS = (2, 8, 30)
LOCK_SECONDS = 5
SAVED_REFS = "refs/divelog/saved"
SYSTEM_KNOWN_HOSTS = Path("/etc/ssh/ssh_known_hosts")

MARKER = "divelog-update"

Incoming = Callable[[frozenset[str] | None], Awaitable[None]]
"""Called with the paths that commits from elsewhere changed; None when git cannot tell."""


@dataclass(frozen=True)
class _Update:
    """An update of the files: the branch, its commit before, and the commit to go to."""

    branch: str
    before: str
    target: str


def _read_marker(path: Path) -> _Update | None:
    try:
        return _Update(**json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError):
        return None


class GitRepo:
    """A git working tree the store writes to, or with ``readonly`` only pulls into.

    A read-only repository (the site commons checkout) never commits or pushes; it can pull
    and report its head and state.

    Over SSH the server's key has to be in ``known_hosts`` when that is given, or else in the
    system's list when it has any. With neither, the first key seen is kept in ``state_dir``
    and has to stay the same.
    """

    def __init__(
        self,
        root: Path,
        *,
        author_name: str,
        author_email: str,
        enabled: bool = True,
        ssh_key_path: str = "",
        readonly: bool = False,
        known_hosts: str = "",
        state_dir: Path | None = None,
    ) -> None:
        self.root = root
        self.author_name = author_name
        self.author_email = author_email
        self.author = f"{author_name} <{author_email}>"
        self.enabled = enabled
        self.readonly = readonly
        self.ssh_key_path = ssh_key_path
        self.known_hosts = known_hosts
        self.state_dir = state_dir
        self.on_incoming: Incoming | None = None
        self.state = "clean" if enabled else "disabled"
        self.last_error: str | None = None
        self.last_push_at: datetime | None = None
        self._push_lock = asyncio.Lock()
        self.lock = asyncio.Lock()
        self._fetch_lock = asyncio.Lock()
        self._pending: asyncio.Task[bool] | None = None
        self._unpushed = False

    def _env(self) -> dict[str, str]:
        """Environment for git: the owner as author and committer, and the deploy key for SSH.

        A container has no ``user.name`` or ``user.email`` configured, and git refuses to
        commit or rebase without a committer identity.
        """
        env = dict(os.environ)
        env["GIT_OPTIONAL_LOCKS"] = "0"
        env["GIT_AUTHOR_NAME"] = self.author_name
        env["GIT_AUTHOR_EMAIL"] = self.author_email
        env["GIT_COMMITTER_NAME"] = self.author_name
        env["GIT_COMMITTER_EMAIL"] = self.author_email
        has_key = bool(self.ssh_key_path) and Path(self.ssh_key_path).exists()
        if has_key or self.known_hosts:
            command = ["ssh"]
            if has_key:
                command += ["-i", self.ssh_key_path, "-o", "IdentitiesOnly=yes"]
            env["GIT_SSH_COMMAND"] = shlex.join([*command, *self._host_key_options()])
        return env

    def _host_key_options(self) -> list[str]:
        """The ssh options that decide which server key is accepted."""
        known: str | Path | None = self.known_hosts
        if not known and _has_content(SYSTEM_KNOWN_HOSTS):
            known = SYSTEM_KNOWN_HOSTS
        if known:
            return ["-o", f'UserKnownHostsFile="{known}"', "-o", "StrictHostKeyChecking=yes"]
        first_seen = []
        if self.state_dir is not None:
            self.state_dir.mkdir(parents=True, exist_ok=True)
            first_seen = ["-o", f'UserKnownHostsFile="{self.state_dir / "known_hosts"}"']
        return [*first_seen, "-o", "StrictHostKeyChecking=accept-new"]

    async def _run(self, *args: str) -> tuple[int, str]:
        proc = await asyncio.create_subprocess_exec(
            "git",
            "-C",
            str(self.root),
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            env=self._env(),
        )
        out, _ = await proc.communicate()
        return proc.returncode or 0, out.decode(errors="replace").strip()

    def _run_now(self, *args: str, env: dict[str, str] | None = None) -> tuple[int, str]:
        done = subprocess.run(
            ["git", "-C", str(self.root), *args],
            capture_output=True,
            text=True,
            errors="replace",
            env=self._env() | (env or {}),
            check=False,
        )
        return done.returncode, (done.stdout or done.stderr).strip()

    def _git_dir(self) -> Path | None:
        code, out = self._run_now("rev-parse", "--absolute-git-dir")
        return Path(out) if code == 0 else None

    def settle(self) -> None:
        """Repair what a command that was cut off left halfway; call it before a load.

        A rebase or merge is undone, commits made on top of the rebase are put back on the
        branch, and a fast-forward (see :meth:`_move`) is finished. What was checked out stays
        under ``refs/divelog/saved``; without that nothing is changed. Lock files of git that
        stay for some seconds belong to no running command and go too.
        """
        git_dir = self._git_dir() if self.enabled else None
        if git_dir is None:
            return
        self._clear_locks(git_dir)
        marker = git_dir / MARKER
        update = _read_marker(marker)
        rebase = next((git_dir / d for d in _REBASE_DIRS if (git_dir / d).is_dir()), None)
        merging = (git_dir / "MERGE_HEAD").exists()
        if rebase or merging or (update and not self._finished(update)):
            branch = self._rebased_branch(rebase) if rebase else (update or self._here()).branch
            self._repair(marker, branch, update, rebase, merging)
        elif update:
            self._unmark(marker)
        code, _ = self._run_now("symbolic-ref", "--quiet", "HEAD")
        if code != 0 and not self.readonly:
            self._fail("git has no branch checked out", "no branch is checked out")

    def _repair(
        self,
        marker: Path,
        branch: str | None,
        update: _Update | None,
        rebase: Path | None,
        merging: bool,
    ) -> None:
        if not branch:
            self._fail("git: a command that was cut off stays halfway", "its branch is unknown")
            return
        ref = self._save(marker.parent)
        if ref is None:
            self._fail("git: a command that was cut off stays halfway", "nothing could be saved")
            return
        _, tip = self._run_now("rev-parse", f"refs/heads/{branch}")
        target = tip
        if update and self._run_now("merge-base", "--is-ancestor", tip, update.target)[0] == 0:
            target = update.target
        if not self._mark(marker, _Update(branch, tip, target)):
            return
        if rebase is not None:
            self._undo_rebase(rebase, branch)
        elif merging:
            self._run_now("merge", "--abort")
        if rebase is None:
            self._run_now("symbolic-ref", "HEAD", f"refs/heads/{branch}")
            code, out = self._run_now("reset", "--hard", "--quiet", target)
        else:
            code, out = int(self._here().branch != branch), "the branch cannot be checked out"
        self._drop_leftovers(update.target if update else self._here().target)
        if code != 0:
            self._fail("git: a command that was cut off could not be repaired", out)
            return
        logger.warning("git: %s is whole again; what was checked out is kept as %s", branch, ref)
        self._unmark(marker)

    def _drop_leftovers(self, upstream: str) -> None:
        """Remove new files that came out of ``upstream`` before the command was cut off."""
        _, new = self._run_now("ls-files", "--others", "--exclude-standard", "-z")
        added = ("diff", "--name-only", "--no-renames", "--diff-filter=A", "-z")
        _, theirs = self._run_now(*added, "HEAD", upstream)
        for name in {*new.split("\0")} & {*theirs.split("\0")} - {""}:
            with suppress(OSError):
                (self.root / name).unlink()

    def _here(self) -> _Update:
        _, branch = self._run_now("symbolic-ref", "--quiet", "--short", "HEAD")
        _, head = self._run_now("rev-parse", "HEAD")
        code, target = self._run_now("rev-parse", "--verify", "--quiet", "@{upstream}")
        return _Update(branch, head, target if code == 0 else head)

    def _finished(self, update: _Update) -> bool:
        """Whether the update got to its end: git moves the branch last, after the files."""
        now = self._here()
        return now.branch == update.branch and now.before != update.before

    def _mark(self, marker: Path, update: _Update) -> bool:
        try:
            write_text(marker, json.dumps(asdict(update)))
        except OSError as exc:
            self._fail("git: the checkout cannot be written", str(exc))
            return False
        return True

    def _unmark(self, marker: Path) -> None:
        try:
            marker.unlink(missing_ok=True)
        except OSError as exc:
            self._fail("git: the checkout cannot be written", str(exc))

    def _start_move(self) -> Path | None:
        """Note the update that comes, after repairing one that was cut off before."""
        git_dir = self._git_dir()
        if git_dir is None:
            return None
        marker = git_dir / MARKER
        if marker.exists():
            self.settle()
        here = self._here()
        ready = not marker.exists() and here.branch and self._mark(marker, here)
        return marker if ready else None

    async def _move(self, *args: str) -> tuple[int, str]:
        """Run a git command that updates many files, so that it can be finished when cut off.

        A marker in the git folder says what is going on until the command has ended. When git
        itself was killed or left files behind, that is repaired here and tried once more.
        """
        for _ in range(2):
            marker = await asyncio.to_thread(self._start_move)
            if marker is None:
                return 1, self.last_error or "no branch is checked out"
            _, before = await self._run("status", "--porcelain")
            code, out = await self._run(*args)
            if code > 0 and args[0] == "rebase":
                await self._run("rebase", "--abort")
            if code == 0 or (code > 0 and before == (await self._run("status", "--porcelain"))[1]):
                self._unmark(marker)
                return code, out
            await asyncio.to_thread(self.settle)
        return code, out

    def _clear_locks(self, git_dir: Path) -> None:
        for lock in (*git_dir.glob("*.lock"), *(git_dir / "refs").rglob("*.lock")):
            try:
                age = time.time() - lock.stat().st_mtime
                time.sleep(min(max(LOCK_SECONDS - age, 0), LOCK_SECONDS))
                lock.unlink()
            except FileNotFoundError:
                continue
            except OSError as exc:
                self._fail(f"git: {lock.name} could not be removed", str(exc))
                continue
            logger.warning("git: removed %s, left by a command that was stopped", lock.name)

    def _save(self, git_dir: Path) -> str | None:
        """Keep all files as they are now, also changed, new and unmerged ones, under a ref."""
        name = self.author_name or "divelog"
        email = self.author_email or "divelog@localhost"
        index = git_dir / "divelog-index"
        env = {"GIT_INDEX_FILE": str(index)} | {
            f"GIT_{who}_{what}": value
            for who in ("AUTHOR", "COMMITTER")
            for what, value in (("NAME", name), ("EMAIL", email))
        }
        try:
            for step in (("read-tree", "HEAD"), ("add", "-A")):
                if self._run_now(*step, env=env)[0] != 0:
                    return None
            code, tree = self._run_now("write-tree", env=env)
            _, plain = self._run_now("rev-parse", "HEAD^{tree}")
            commit = self._run_now("rev-parse", "HEAD")[1]
            if code == 0 and tree != plain:
                message = "What was checked out before a repair"
                code, commit = self._run_now(
                    "commit-tree", tree, "-p", commit, "-m", message, env=env
                )
        finally:
            for path in (index, index.with_name(f"{index.name}.lock")):
                with suppress(OSError):
                    path.unlink(missing_ok=True)
        ref = f"{SAVED_REFS}/{commit[:12]}"
        if code != 0 or self._run_now("update-ref", ref, commit)[0] != 0:
            return None
        return ref

    def _undo_rebase(self, folder: Path, branch: str) -> None:
        later = self._later_commits(branch)
        self._run_now("rebase", "--abort")
        if folder.is_dir():
            self._run_now("rebase", "--quit")
            shutil.rmtree(folder, ignore_errors=True)
        _, now = self._run_now("symbolic-ref", "--quiet", "--short", "HEAD")
        if now != branch:
            self._run_now("checkout", "--quiet", "--force", branch)
        for commit in later:
            code, out = self._run_now("cherry-pick", "--allow-empty", commit)
            if code != 0:
                self._run_now("cherry-pick", "--abort")
                self._fail(f"git: commit {commit[:12]} could not be put back on {branch}", out)
                return
            logger.warning("git: put commit %s back on %s", commit[:12], branch)

    def _rebased_branch(self, folder: Path) -> str | None:
        """The branch an unfinished rebase is of, or the only one there is."""
        try:
            name = (folder / "head-name").read_text(encoding="utf-8").strip()
        except OSError:
            name = ""
        code, _ = self._run_now("rev-parse", "--verify", "--quiet", name or "-")
        if code == 0 and name.startswith("refs/heads/"):
            return name.removeprefix("refs/heads/")
        _, heads = self._run_now("for-each-ref", "--format=%(refname:short)", "refs/heads")
        return heads if heads and "\n" not in heads else None

    def _later_commits(self, branch: str) -> list[str]:
        """The commits made on top of an unfinished rebase, oldest first.

        Those of ``branch`` that it replayed already have the author, time and subject of the
        original.
        """
        form = "--format=%H %at %ae %s"
        code, _ = self._run_now("rev-parse", "--verify", "--quiet", f"{branch}@{{upstream}}")
        known = [f"^{branch}", *([f"^{branch}@{{upstream}}"] if code == 0 else [])]
        code, new = self._run_now("log", "--reverse", "--no-merges", form, "HEAD", *known)
        _, old = self._run_now("log", form, branch, *known[1:])
        if code != 0:
            return []
        replayed = {line.partition(" ")[2] for line in old.splitlines()}
        lines = (line.partition(" ") for line in new.splitlines())
        return [commit for commit, _, about in lines if about not in replayed]

    async def is_repo(self) -> bool:
        if not self.enabled:
            return False
        code, _ = await self._run("rev-parse", "--is-inside-work-tree")
        return code == 0

    async def commit(self, message: str) -> bool:
        """Stage everything and commit; returns False when there was nothing to commit.

        The caller holds :attr:`lock` around its file writes and this call. A failed ``add`` or
        ``commit`` puts the repository in the ``error`` state; a reported rebase conflict stays
        the state until a push gets through.
        """
        if not self.enabled or self.readonly:
            return False
        if (self.root / ".git" / MARKER).exists():
            self._fail(
                "git commit refused", "an update of the files was cut off; restart the server"
            )
            return False
        code, out = await self._run("add", "-A")
        if code != 0:
            self._fail("git add failed", out)
            return False
        code, out = await self._run("diff", "--cached", "--quiet")
        if code == 0:
            return False
        code, out = await self._run("commit", "-q", "--author", self.author, "-m", message)
        if code != 0:
            self._fail("git commit failed", out)
            return False
        if self.state != "conflict":
            self.state = "unpushed"
        self._unpushed = True
        self.schedule_push()
        return True

    def _fail(self, what: str, out: str) -> None:
        self.state = "error"
        self.last_error = out
        logger.error("%s: %s", what, out)

    def schedule_push(self) -> None:
        """Start a background push unless one is already running."""
        if not self.enabled or self.readonly:
            return
        if self._pending is None or self._pending.done():
            self._pending = asyncio.create_task(self.push())

    async def has_remote(self) -> bool:
        code, out = await self._run("remote")
        return code == 0 and bool(out.strip())

    async def push(self) -> bool:
        """Rebase on the remote and push, retrying transient failures.

        Commits that land while an attempt runs are pushed by another round before returning.
        """
        if not self.enabled or self.readonly or not await self.has_remote():
            return False
        async with self._push_lock:
            pushed = False
            self._unpushed = True
            while self._unpushed:
                self._unpushed = False
                pushed = await self._push_once()
                if not pushed:
                    return False
            return pushed

    async def _push_once(self) -> bool:
        self.state = "pushing"
        for attempt, delay in enumerate((*BACKOFF_SECONDS, None)):
            async with self._fetch_lock:
                code, out = await self._run("fetch", "--quiet")
            if code == 0:
                code, out = await self._rebase()
                if code != 0 and "conflict" in out.lower():
                    self.state = "conflict"
                    self.last_error = out
                    logger.error("git rebase conflict: %s", out)
                    return False
            if code == 0:
                code, out = await self._run("push", "--quiet")
                if code == 0:
                    self.state = "unpushed" if self._unpushed else "clean"
                    self.last_error = None
                    self.last_push_at = datetime.now(UTC)
                    return True
            self.last_error = out
            logger.warning("git push attempt %d failed: %s", attempt + 1, out)
            if delay is None:
                break
            await asyncio.sleep(delay)
        self.state = "unpushed"
        return False

    async def _rebase(self) -> tuple[int, str]:
        """Replay local commits on the fetched upstream; a failed rebase is aborted."""
        async with self.lock:
            before = await self._head()
            code, out = await self._move("rebase", "--quiet")
            await self._hand_over(before)
        return code, out

    async def _head(self) -> str:
        code, out = await self._run("rev-parse", "HEAD")
        return out if code == 0 else ""

    async def _hand_over(self, before: str) -> None:
        """Call :attr:`on_incoming` when the files differ from those of commit ``before``."""
        after = await self._head()
        if self.on_incoming is None or after == before:
            return
        code, out = await self._run("diff", "--name-only", "--no-renames", "-z", before, after)
        changed = frozenset(filter(None, re.split(r"[\0\n]", out))) if code == 0 else None
        if changed or changed is None:
            await self.on_incoming(changed)

    async def pull(self) -> tuple[bool, str]:
        """Fast-forward to the remote so edits made elsewhere reach the running store."""
        ok, out = await self.fetch()
        return await self.fast_forward() if ok else (ok, out)

    async def fetch(self) -> tuple[bool, str]:
        """Get the commits of the remote, without touching the files; needs no lock."""
        if not self.enabled:
            return False, "git disabled"
        if not await self.has_remote():
            return False, "no remote configured"
        async with self._fetch_lock:
            code, out = await self._run("fetch", "--quiet")
        return code == 0, out

    async def fast_forward(self) -> tuple[bool, str]:
        """Move the files to the commits fetched last, under :attr:`lock`."""
        async with self.lock:
            before = await self._head()
            code, out = await self._move("merge", "--ff-only", "--quiet", "@{upstream}")
            await self._hand_over(before)
        return code == 0, out

    async def status(self) -> dict[str, object]:
        if not self.enabled:
            return {"state": "disabled", "ahead": 0, "behind": 0, "head": None}
        _, head = await self._run("rev-parse", "--short", "HEAD")
        ahead = behind = 0
        code, counts = await self._run("rev-list", "--left-right", "--count", "HEAD...@{u}")
        if code == 0 and counts:
            left, right = counts.split()
            ahead, behind = int(left), int(right)
        _, dirty = await self._run("status", "--porcelain")
        state = self.state
        if self.readonly:
            state = "dirty" if dirty else "behind" if behind else "clean"
        elif state in ("clean", "unpushed"):
            state = "unpushed" if ahead or dirty else "clean"
        return {
            "state": state,
            "ahead": ahead,
            "behind": behind,
            "head": head or None,
            "dirty": bool(dirty),
            "last_push_at": self.last_push_at.isoformat() if self.last_push_at else None,
            "last_error": self.last_error,
        }


def _has_content(path: Path) -> bool:
    try:
        return path.is_file() and path.stat().st_size > 0
    except OSError:
        return False
