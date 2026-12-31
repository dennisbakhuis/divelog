"""Read and write the Markdown-with-frontmatter and JSON files of the data repository."""

import json
import math
import os
import re
from collections.abc import Iterable
from datetime import date
from pathlib import Path, PurePosixPath
from typing import Any

import yaml

_FRONTMATTER = re.compile(r"^---\n(.*?)\n---\n?(.*)$", re.S)
MAX_DEPTH = 40
TOO_DEEP = f"nested deeper than {MAX_DEPTH} levels"
MAX_VALUES = 1_000_000
MAX_INTEGER = 2**63


class _PlainLoader(yaml.SafeLoader):
    """Reads YAML without aliases, up to ``max_values`` values."""

    def __init__(self, text: str, max_values: int) -> None:
        super().__init__(text)
        self.left = max_values
        self.depth = 0

    def compose_node(self, parent: Any, index: Any) -> Any:
        self.left -= 1
        if self.left < 0:
            raise ValueError("too many values")
        if self.depth > MAX_DEPTH:
            raise ValueError(TOO_DEEP)
        if self.check_event(yaml.AliasEvent):
            mark = self.peek_event().start_mark  # type: ignore[no-untyped-call]
            raise yaml.composer.ComposerError(None, None, "aliases are not supported", mark)
        self.depth += 1
        node = super().compose_node(parent, index)
        self.depth -= 1
        return node


class _PlainDumper(yaml.SafeDumper):
    """Writes a value that occurs twice in full both times, as :class:`_PlainLoader` needs."""

    def ignore_aliases(self, data: Any) -> bool:
        return True


def parse_yaml(text: str, max_values: int = MAX_VALUES) -> Any:
    """The value of a YAML document without aliases.

    Raises
    ------
    yaml.YAMLError
        The text is not YAML, or uses an alias.
    ValueError
        It has more than ``max_values`` keys and values, or is nested too deep.
    """
    loader = _PlainLoader(text, max_values)
    try:
        return loader.get_single_data()
    finally:
        loader.dispose()


def check_plain(value: Any, max_values: int = MAX_VALUES) -> int:
    """Refuse a parsed record that the API could not send on as JSON; the number of its values.

    Raises
    ------
    ValueError
        More than ``max_values`` keys and values, a number that is infinite, not a number or
        beyond 64 bits, broken Unicode, a type JSON does not have, or nesting deeper than
        ``MAX_DEPTH``.
    """
    pending: list[tuple[Any, int]] = [(value, 0)]
    count = 0
    while pending:
        item, depth = pending.pop()
        count += 1
        if count > max_values:
            raise ValueError("too many values")
        if depth > MAX_DEPTH:
            raise ValueError(TOO_DEEP)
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
    return count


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


def read_markdown(path: Path, max_values: int = MAX_VALUES) -> tuple[dict[str, Any], str]:
    """Return (frontmatter, body) for a Markdown file; a file without frontmatter is all body."""
    text = path.read_text(encoding="utf-8")
    match = _FRONTMATTER.match(text)
    if match is None:
        return {}, text
    meta = parse_yaml(match.group(1), max_values) or {}
    if not isinstance(meta, dict):
        raise ValueError(f"{path}: frontmatter is not a mapping")
    return meta, match.group(2).lstrip("\n")


def render_markdown(meta: dict[str, Any], body: str) -> str:
    """Serialise frontmatter and body; key order is preserved so diffs stay readable."""
    front = yaml.dump(meta, Dumper=_PlainDumper, sort_keys=False, allow_unicode=True, width=100)
    text = body.rstrip()
    return f"---\n{front}---\n\n{text}\n" if text else f"---\n{front}---\n"


_TOP_LEVEL = re.compile(r"^(?![\s#-]).*", re.M)


def replace_key(text: str, key: str, value: Any, before: Iterable[str]) -> str | None:
    """The text of a Markdown file with one frontmatter key set, or removed with None.

    Every other byte stays. A new key goes in front of the first key of ``before`` that the file
    has, else at the end. None when this cannot be done, as with a key spelled in another way.
    """
    match = _FRONTMATTER.match(text)
    if match is None:
        return None
    front = match.group(1) + "\n"
    starts = [m.start() for m in _TOP_LEVEL.finditer(front) if m.group()]
    ends = [*starts[1:], len(front)]
    names = [front[start:].partition(":")[0].strip("'\" ") for start in starts]
    block = ""
    if value is not None:
        block = yaml.dump(
            {key: value}, Dumper=_PlainDumper, sort_keys=False, allow_unicode=True, width=100
        )
    if key in names:
        start, end = starts[names.index(key)], ends[names.index(key)]
        lines = front[start:end].splitlines(keepends=True)
        while len(lines) > 1 and (lines[-1].startswith("#") or not lines[-1].strip()):
            end -= len(lines.pop())
    else:
        later = [starts[names.index(name)] for name in before if name in names]
        start = min(later, default=len(front))
        end = start
    changed = front[:start] + block + front[end:]
    result = text[: match.start(1)] + changed[:-1] + text[match.end(1) :]
    old, new = parse_yaml(front), _frontmatter_of(result)
    if not isinstance(old, dict) or not isinstance(new, dict):
        return None
    old.pop(key, None)
    return result if new.pop(key, None) == value and new == old else None


def _frontmatter_of(text: str) -> Any:
    match = _FRONTMATTER.match(text)
    try:
        return parse_yaml(match.group(1)) if match else None
    except (yaml.YAMLError, ValueError):
        return None


def write_markdown(path: Path, meta: dict[str, Any], body: str) -> None:
    write_text(path, render_markdown(meta, body))


def read_text(path: Path) -> str:
    """The text of a file with its line endings as they are."""
    return path.read_bytes().decode("utf-8")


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
