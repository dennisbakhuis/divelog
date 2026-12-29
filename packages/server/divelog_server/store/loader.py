"""Generic readers that turn a repository folder into validated records.

A file that fails to parse or validate is reported in ``errors`` and skipped, never fatal; the
same loader serves the personal log and the site commons. Only regular files are read, never
the target of a link.
"""

import subprocess
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ValidationError

from divelog_server.store.files import (
    MAX_VALUES,
    check_plain,
    read_json,
    read_markdown,
    regular_file,
)


@dataclass(frozen=True)
class Source:
    """What a file gave at a load: the record and the key that record had then."""

    key: Any
    record: BaseModel


RECORD_COST = 30
"""Values a record counts for on top of its own: the fields it does not fill in take room too."""


@dataclass
class Budget:
    """How much a loader reads of one kind of file, per file and in all.

    Memory follows the number of keys and values more than the size of a file, so both have a
    limit. A total of None is no limit.
    """

    record_bytes: int = 5_000_000
    record_values: int = MAX_VALUES
    total_bytes: int | None = None
    total_values: int | None = None
    read_bytes: int = 0
    read_values: int = 0

    def has_room(self, size: int) -> bool:
        """Whether a file of ``size`` bytes still fits in the totals."""
        fits = self.total_bytes is None or self.read_bytes + size <= self.total_bytes
        return fits and (self.total_values is None or self.read_values < self.total_values)

    def check(self, path: Path) -> None:
        """Count a file about to be read; raises ValueError when it is too large by itself."""
        size = path.stat().st_size
        self.read_values += RECORD_COST
        if size > self.record_bytes:
            raise ValueError(f"larger than {self.record_bytes // 1000} kB, skipped")
        self.read_bytes += size


class Loader:
    """Reads Markdown and JSON records under ``root`` and collects what went wrong.

    Parameters
    ----------
    root
        The repository checkout.
    label
        Prefix for error messages, so errors of a second repository can be told apart.
    markdown_budget, json_budget
        What may be read of either kind; the rest is reported and skipped.
    names_match
        Also skip a record whose id is not the name of its file.
    earlier, changed
        The :attr:`sources` of the load before, and the paths that changed since: the records
        of other files can be kept (see :meth:`unchanged`). None reads everything.

    Attributes
    ----------
    sources
        By path in the repository what each file gave.
    doubtful
        Two files have one key, or a file has another key than before: with ``changed`` it is
        safer to read everything again.
    """

    def __init__(
        self,
        root: Path,
        label: str = "",
        markdown_budget: Budget | None = None,
        json_budget: Budget | None = None,
        names_match: bool = False,
        earlier: Mapping[str, Source] | None = None,
        changed: frozenset[str] | None = None,
    ) -> None:
        self.root = root
        self.label = label
        self.markdown_budget = markdown_budget or Budget()
        self.json_budget = json_budget or Budget()
        self.names_match = names_match
        self.earlier = earlier or {}
        self.changed = changed
        self.errors: list[str] = []
        self.sources: dict[str, Source] = {}
        self.doubtful = False
        self._files: dict[tuple[str, Any], Path] = {}

    def where(self, path: Path) -> str:
        """The path as reported in errors: relative to the root, with the label in front."""
        return f"{self.label}{path.relative_to(self.root)}"

    def error(self, path: Path, message: str) -> None:
        """Record a problem with one file."""
        self.errors.append(f"{self.where(path)}: {message}")

    def files(self, folder: str, pattern: str, budget: Budget) -> Iterator[Path]:
        """The files of ``folder`` in order, as far as ``budget`` goes; the rest is reported."""
        paths = sorted((self.root / folder).glob(pattern))
        for index, path in enumerate(paths):
            if not budget.has_room(path.lstat().st_size):
                left = len(paths) - index
                self.error(
                    path, f"the files are too large together; this and {left - 1} more skipped"
                )
                return
            yield path

    def _check_file(self, path: Path, budget: Budget) -> None:
        if regular_file(self.root, path.relative_to(self.root).as_posix()) is None:
            raise ValueError("not a regular file, skipped")
        budget.check(path)

    def read_markdown(self, path: Path) -> tuple[dict[str, Any], str]:
        """Frontmatter and body of a regular file of a sane size with plain values."""
        budget = self.markdown_budget
        self._check_file(path, budget)
        meta, body = read_markdown(path, budget.record_values)
        budget.read_values += check_plain(meta, budget.record_values)
        return meta, body

    def read_json(self, path: Path) -> Any:
        """The content of a regular JSON file of a sane size with plain values."""
        budget = self.json_budget
        self._check_file(path, budget)
        payload = read_json(path)
        budget.read_values += check_plain(payload, budget.record_values)
        return payload

    def unchanged[T: BaseModel](
        self, folder: str, key: str, records: Mapping[Any, T]
    ) -> dict[str, T]:
        """The records of ``folder`` that need no reading, by file name.

        Those are the ones in ``records`` that still are what an unchanged file gave
        at the load before; one that was written since is read again.
        """
        kept: dict[str, T] = {}
        if self.changed is None:
            return kept
        for relative, source in self.earlier.items():
            parent, _, name = relative.rpartition("/")
            if parent != folder or relative in self.changed:
                continue
            record = records.get(source.key)
            if record is source.record and getattr(record, key) == source.key:
                kept[name] = record
        return kept

    def add[T: BaseModel](self, records: dict[Any, T], path: Path, key: Any, record: T) -> bool:
        """Put the record of ``path`` under ``key``; False when another file has that place.

        Of two files with one key the file named after the key counts, else the last one; the
        other is reported.
        """
        relative = path.relative_to(self.root)
        folder = relative.parent.as_posix()
        before = self.earlier.get(relative.as_posix())
        self.doubtful |= before is not None and before.key != key
        self.sources[relative.as_posix()] = Source(key, record)
        other = self._files.get((folder, key))
        if other is not None:
            self.doubtful = True
            named = f"{key:05d}" if isinstance(key, int) else str(key)
            loses, stays = (path, other) if other.stem == named else (other, path)
            self.error(loses, f"has the same id as {stays.name}, which counts; skipped")
            if loses is path:
                return False
        self._files[folder, key] = path
        records[key] = record
        return True

    def names_file(self, path: Path, record_id: Any) -> bool:
        """Whether ``path`` may hold the record ``record_id``; a mismatch is recorded."""
        if not self.names_match or path.stem == str(record_id):
            return True
        self.error(path, f"file name does not match id {record_id!r}")
        return False

    def markdown_files(
        self, folder: str, skip: Mapping[str, Any] | None = None
    ) -> Iterator[tuple[Path, dict[str, Any]]]:
        """Every ``*.md`` in ``folder`` (READMEs skipped) as ``(path, frontmatter + body_md)``.

        A file whose name is in ``skip`` is not read and comes with an empty payload.
        """
        for path in self.files(folder, "*.md", self.markdown_budget):
            if path.stem.upper() == "README":
                continue
            if skip and path.name in skip:
                yield path, {}
                continue
            try:
                meta, body = self.read_markdown(path)
            except Exception as exc:
                self.errors.append(f"{self.where(path)}: {exc}")
                continue
            yield path, {**meta, "body_md": body}

    def markdown[T: BaseModel](
        self, folder: str, model: type[T], *, key: str, kept: Mapping[str, T] | None = None
    ) -> dict[Any, T]:
        """Records from the Markdown files of ``folder``, keyed by the field ``key``.

        ``kept`` holds records by file name whose files did not change; those are not read.
        """
        records: dict[Any, T] = {}
        kept = kept or {}
        for path, payload in self.markdown_files(folder, kept):
            record = kept.get(path.name) or self.validate(path, model, payload)
            if record is not None and self.names_file(path, getattr(record, key)):
                self.add(records, path, getattr(record, key), record)
        return records

    def json_dir[T: BaseModel](
        self, folder: str, model: type[T], *, key: str, kept: Mapping[str, T] | None = None
    ) -> dict[Any, T]:
        """Records from the ``*.json`` files of ``folder``, one per file; ``kept`` as above."""
        records: dict[Any, T] = {}
        kept = kept or {}
        for path in self.files(folder, "*.json", self.json_budget):
            if path.name in kept:
                self.add(records, path, getattr(kept[path.name], key), kept[path.name])
                continue
            try:
                payload = self.read_json(path)
            except Exception as exc:
                self.errors.append(f"{self.where(path)}: {exc}")
                continue
            parsed = self.validate(path, model, payload)
            if parsed is not None and self.names_file(path, getattr(parsed, key)):
                self.add(records, path, getattr(parsed, key), parsed)
        return records

    def json_list[T: BaseModel](self, relative: str, model: type[T]) -> list[T]:
        """Records from one JSON file holding a list; a missing file is an empty list."""
        path = self.root / relative
        if not path.exists():
            return []
        try:
            items = self.read_json(path)
        except Exception as exc:
            self.error(path, str(exc))
            return []
        if not isinstance(items, list):
            self.error(path, "not a list")
            return []
        result: list[T] = []
        for item in items:
            record = self.validate(path, model, item)
            if record is not None:
                result.append(record)
        return result

    def validate[T: BaseModel](self, path: Path, model: type[T], payload: Any) -> T | None:
        """``payload`` as a ``model``, or None with the first validation error recorded."""
        try:
            return model.model_validate(payload)
        except ValidationError as exc:
            first = exc.errors(include_url=False, include_context=False, include_input=False)[0]
            where = ".".join(str(p) for p in first["loc"])
            self.errors.append(f"{self.where(path)}: {where}: {first['msg']}")
            return None


def git_head(root: Path) -> str | None:
    """The short commit hash checked out at ``root`` when it is a git repository of its own."""
    if not (root / ".git").exists():
        return None
    try:
        done = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "--short", "HEAD"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    head = done.stdout.strip()
    return head if done.returncode == 0 and head else None
