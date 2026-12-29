"""Read and write the Markdown-with-frontmatter and JSON files of the data repository."""

import json
import math
import os
import re
from datetime import date
from pathlib import Path, PurePosixPath
from typing import Any

import yaml

_FRONTMATTER = re.compile(r"^---\n(.*?)\n---\n?(.*)$", re.S)
MAX_DEPTH = 40
MAX_INTEGER = 2**63


class _PlainLoader(yaml.SafeLoader):
    """Reads YAML without aliases, so a file is never larger in memory than on disk."""

    def compose_node(self, parent: Any, index: Any) -> Any:
        if self.check_event(yaml.AliasEvent):
            mark = self.peek_event().start_mark  # type: ignore[no-untyped-call]
            raise yaml.composer.ComposerError(None, None, "aliases are not supported", mark)
        return super().compose_node(parent, index)


class _PlainDumper(yaml.SafeDumper):
    """Writes a value that occurs twice in full both times, as :class:`_PlainLoader` needs."""

    def ignore_aliases(self, data: Any) -> bool:
        return True


def parse_yaml(text: str) -> Any:
    """The value of a YAML document without aliases.

    Raises
    ------
    yaml.YAMLError
        The text is not YAML, or uses an alias.
    """
    return yaml.load(text, Loader=_PlainLoader)


def check_plain(value: Any) -> None:
    """Refuse a parsed record that the API could not send on as JSON.

    Raises
    ------
    ValueError
        A number that is infinite, not a number or beyond 64 bits, broken Unicode, a type JSON
        does not have, or nesting deeper than ``MAX_DEPTH``.
    """
    pending: list[tuple[Any, int]] = [(value, 0)]
    while pending:
        item, depth = pending.pop()
        if depth > MAX_DEPTH:
            raise ValueError(f"nested deeper than {MAX_DEPTH} levels")
        if isinstance(item, dict):
            pending.extend((part, depth + 1) for pair in item.items() for part in pair)
        elif isinstance(item, list):
            pending.extend((part, depth + 1) for part in item)
        elif isinstance(item, str):
            item.encode()
        elif isinstance(item, int):
            if abs(item) >= MAX_INTEGER:
                raise ValueError("a number is too large")
        elif isinstance(item, float):
            if not math.isfinite(item):
                raise ValueError(f"{item} is not a finite number")
        elif item is not None and not isinstance(item, date):
            raise ValueError(f"a value of type {type(item).__name__} is not supported")


def regular_file(root: Path, relative: str) -> Path | None:
    """The regular file at ``relative`` under ``root``, or None; links are never followed.

    ``root`` itself may be a link, since the owner chose it.
    """
    parts = PurePosixPath(relative).parts
    if not parts or relative.startswith("/") or ".." in parts:
        return None
    path = root
    try:
        for part in parts:
            path = path / part
            if path.is_symlink():
                return None
        return path if path.is_file() else None
    except (OSError, ValueError):
        return None


def read_markdown(path: Path) -> tuple[dict[str, Any], str]:
    """Return (frontmatter, body) for a Markdown file; a file without frontmatter is all body."""
    text = path.read_text(encoding="utf-8")
    match = _FRONTMATTER.match(text)
    if match is None:
        return {}, text
    meta = parse_yaml(match.group(1)) or {}
    if not isinstance(meta, dict):
        raise ValueError(f"{path}: frontmatter is not a mapping")
    return meta, match.group(2).lstrip("\n")


def render_markdown(meta: dict[str, Any], body: str) -> str:
    """Serialise frontmatter and body; key order is preserved so diffs stay readable."""
    front = yaml.dump(meta, Dumper=_PlainDumper, sort_keys=False, allow_unicode=True, width=100)
    text = body.rstrip()
    return f"---\n{front}---\n\n{text}\n" if text else f"---\n{front}---\n"


def write_markdown(path: Path, meta: dict[str, Any], body: str) -> None:
    write_text(path, render_markdown(meta, body))


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, payload: Any) -> None:
    write_text(path, json.dumps(payload, indent=1, ensure_ascii=False) + "\n")


def write_text(path: Path, text: str) -> None:
    """Atomic write: a hidden temp file in the same directory, then rename over the target."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.parent / f".{path.name}.tmp"
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def remove(path: Path) -> None:
    if path.exists():
        path.unlink()
