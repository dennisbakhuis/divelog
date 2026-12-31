"""Earlier revisions of drawn maps, read from the git history of the repository they are in.

Nothing here writes. A repository without git has no history: every question is answered with
nothing.
"""

import json
import logging
import subprocess
import threading
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from divelog_server.store.files import check_plain
from divelog_server.store.models import SiteMapRecord

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 20
KEPT_RECORDS = 64
MAX_FILE_BYTES = 5_000_000
_START, _FIELD = "\x01", "\x02"


@dataclass(frozen=True)
class MapVersion:
    """One saved revision of a drawn map and the commit that holds it last."""

    revision: int
    date: date
    author: str | None
    note: str
    commit: str
    path: str


class MapHistory:
    """The revisions of the drawn maps under ``maps/drawn`` of the repository at ``root``.

    The answers are kept, as a commit never changes: the list of a map, once its last save is in
    it, until the map itself is another record, and the last few revisions that were read.
    """

    def __init__(self, root: Path) -> None:
        self.root = root
        self._versions: dict[str, tuple[SiteMapRecord, list[MapVersion]]] = {}
        self._records: dict[tuple[str, str], SiteMapRecord | None] = {}
        self._reading = threading.RLock()

    def versions(self, current: SiteMapRecord) -> list[MapVersion]:
        """Every revision of a map that git has, newest first."""
        with self._reading:
            return self._all_versions(current)

    def _all_versions(self, current: SiteMapRecord) -> list[MapVersion]:
        kept = self._versions.get(current.id)
        if kept is not None and kept[0] is current:
            return kept[1]
        found = self._read_versions(current.id)
        if found and found[0].revision >= current.revision:
            self._versions[current.id] = (current, found)
        return found

    def record(self, current: SiteMapRecord, revision: int) -> SiteMapRecord | None:
        """The map as it was at ``revision``, or None when git does not have it."""
        with self._reading:
            return self._record(current, revision)

    def _record(self, current: SiteMapRecord, revision: int) -> SiteMapRecord | None:
        version = next((v for v in self.versions(current) if v.revision == revision), None)
        if version is None:
            return None
        key = (version.commit, version.path)
        if key not in self._records:
            if len(self._records) >= KEPT_RECORDS:
                self._records.pop(next(iter(self._records)))
            raw = next(iter(self._blobs([key])), None)
            try:
                self._records[key] = SiteMapRecord.model_validate(raw) if raw else None
            except ValidationError as exc:
                logger.warning("map history: %s at %s: %s", version.path, version.commit[:12], exc)
                self._records[key] = None
        return self._records[key]

    def deleted(self, site_id: str) -> set[str]:
        """The ids that deleted maps of a site had, as far as git knows them."""
        if not (self.root / ".git").exists():
            return set()
        log = self._git(
            "log",
            "--no-renames",
            "--diff-filter=D",
            "--name-only",
            "--format=",
            "HEAD",
            "--",
            f"maps/drawn/{site_id}-*.json",
        )
        return {Path(name).stem for name in (log or b"").decode("utf-8", "replace").splitlines()}

    def _read_versions(self, map_id: str) -> list[MapVersion]:
        if not (self.root / ".git").exists():
            return []
        form = f"--format={_START}%H{_FIELD}%aI{_FIELD}%an{_FIELD}%s"
        log = self._git(
            "log", "--follow", "--name-only", form, "HEAD", "--", f"maps/drawn/{map_id}.json"
        )
        commits: list[tuple[str, str, str, str, str]] = []
        for entry in (log or b"").decode("utf-8", "replace").split(_START)[1:]:
            head, _, names = entry.partition("\n")
            path = names.strip()
            fields = head.split(_FIELD, 3)
            if len(fields) == 4 and path and "\n" not in path:
                commits.append((fields[0], fields[1], fields[2], fields[3], path))
        found: list[MapVersion] = []
        blobs = self._blobs([(commit, path) for commit, _, _, _, path in commits])
        for (commit, when, author, subject, path), raw in zip(commits, blobs, strict=True):
            revision = raw.get("revision", 1) if raw else None
            if not isinstance(revision, int) or (found and revision >= found[-1].revision):
                continue
            entry_at = _change(raw or {}, revision)
            found.append(
                MapVersion(
                    revision=revision,
                    date=_day(entry_at.get("date")) or _day(when) or date.min,
                    author=str(entry_at["author"]) if entry_at.get("author") else author or None,
                    note=str(entry_at.get("note") or subject),
                    commit=commit,
                    path=path,
                )
            )
        return found

    def _blobs(self, wanted: Sequence[tuple[str, str]]) -> list[dict[str, Any] | None]:
        """The JSON objects of files at commits; None for one that is not there or too large."""
        if not wanted:
            return []
        names = "".join(f"{commit}:{path}\n" for commit, path in wanted)
        out = self._git("cat-file", "--batch", data=names.encode()) or b""
        found: list[dict[str, Any] | None] = []
        at = 0
        for _ in wanted:
            line = out[at : out.find(b"\n", at)]
            at += len(line) + 1
            parts = line.split(b" ")
            if len(parts) != 3 or parts[1] != b"blob" or not parts[2].isdigit():
                found.append(None)
                continue
            size = int(parts[2])
            body = out[at : at + size]
            at += size + 1
            found.append(_object(body) if size <= MAX_FILE_BYTES else None)
        return found

    def _git(self, *args: str, data: bytes | None = None) -> bytes | None:
        try:
            done = subprocess.run(
                ["git", "-C", str(self.root), "-c", "core.quotePath=off", *args],
                input=data,
                capture_output=True,
                timeout=TIMEOUT_SECONDS,
                check=False,
            )
        except (OSError, subprocess.SubprocessError) as exc:
            logger.warning("map history: git could not be asked: %s", exc)
            return None
        if done.returncode != 0:
            logger.info("map history: %s", done.stderr.decode("utf-8", "replace").strip())
            return None
        return done.stdout


def _object(body: bytes) -> dict[str, Any] | None:
    try:
        raw = json.loads(body)
        check_plain(raw)
    except (ValueError, RecursionError):
        return None
    return raw if isinstance(raw, dict) else None


def _change(raw: Mapping[str, Any], revision: int) -> Mapping[str, Any]:
    """The line of the map's own changelog about a revision, when it has one."""
    for entry in raw.get("changelog") or ():
        if isinstance(entry, dict) and entry.get("revision") == revision:
            return entry
    return {}


def _day(value: Any) -> date | None:
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None
