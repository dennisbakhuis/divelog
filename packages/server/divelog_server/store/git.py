"""Commit and push the data repository after admin writes.

Every write becomes one commit authored by the owner. Pushing happens in the background: fetch
and rebase after the local commit (so a dirty tree never blocks it), then push, with a short
retry ladder. A rebase conflict is aborted and reported; the store keeps serving local data.

One repository lock (:attr:`GitRepo.lock`, which the store writes under) covers the file writes,
the commit, the rebase and the fast-forward pull, so a background rebase never runs while a
writer changes files or commits; fetching and pushing need no lock. A commit made while a push
is running is pushed by that same background task before it ends.

When a rebase or a pull brings in commits made elsewhere, :attr:`GitRepo.on_incoming` runs
before the lock is released, so that no writer works on records from before them.
"""

import asyncio
import logging
import os
import re
import shlex
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path

logger = logging.getLogger(__name__)

BACKOFF_SECONDS = (2, 8, 30)
SYSTEM_KNOWN_HOSTS = Path("/etc/ssh/ssh_known_hosts")

Incoming = Callable[[frozenset[str] | None], Awaitable[None]]
"""Called with the paths that commits from elsewhere changed; None when git cannot tell."""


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
            code, out = await self._run("rebase", "--quiet")
            if code != 0:
                await self._run("rebase", "--abort")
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
        if not self.enabled:
            return False, "git disabled"
        if not await self.has_remote():
            return False, "no remote configured"
        async with self.lock:
            before = await self._head()
            code, out = await self._run("pull", "--ff-only", "--quiet")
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
