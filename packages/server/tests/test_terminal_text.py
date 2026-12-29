"""Text of a commons on the terminal: one line per message, nothing that steers the screen."""

import io
from pathlib import Path
from typing import TextIO

import pytest

from divelog_server.cli import commons as commons_cli
from divelog_server.cli import main, sites_propose
from divelog_server.core.text import printable
from divelog_server.store.commons_sync import PullError
from divelog_server.store.files import read_json, write_json
from divelog_server.store.proposals import ProposeError
from tests.logbuilder import build_commons

HOSTILE = "\x1b[2J\x9b1A\u202e\nfra-lake: fine"


def run(*argv: str) -> tuple[int, str]:
    out: TextIO = io.StringIO()
    code = main(list(argv), out=out)
    return code, out.getvalue()


def assert_harmless(line: str) -> None:
    assert all(c.isprintable() for c in line), repr(line)


def test_escapes_are_visible_and_text_stays() -> None:
    assert printable("Ressel é 40 m") == "Ressel é 40 m"
    assert printable("\u0645\u06cc\u200c\u0631\u0648\u0645 \U0001f469\u200d\U0001f680") == (
        "\u0645\u06cc\u200c\u0631\u0648\u0645 \U0001f469\u200d\U0001f680"
    )
    assert printable(HOSTILE) == r"\x1b[2J\x9b1A\u202e\nfra-lake: fine"


def test_validate_prints_each_problem_on_one_harmless_line(tmp_path: Path) -> None:
    root = build_commons(tmp_path / "commons")
    path = next((root / "maps" / "drawn").glob("*.json"))
    write_json(path, {**read_json(path), "title": f"My line {HOSTILE}"})
    code, out = run("validate", "--kind", "sites", str(root))
    assert code == 1
    lines = out.splitlines()
    assert len(lines) == 2 and r"\x1b[2J" in lines[0]
    for line in lines:
        assert_harmless(line)


def test_commons_pull_and_propose_print_harmless_errors(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse_pull(*args: object, **kwargs: object) -> None:
        raise PullError(HOSTILE)

    def refuse_proposal(*args: object, **kwargs: object) -> None:
        raise ProposeError(HOSTILE)

    monkeypatch.setattr(commons_cli, "pull", refuse_pull)
    monkeypatch.setattr(sites_propose, "run_propose", refuse_proposal)
    for argv in (
        ("commons", "pull", "--log", str(tmp_path)),
        ("sites", "propose", "fra-lake", "--commons", str(tmp_path)),
    ):
        code, out = run(*argv)
        assert code == 1
        assert_harmless(out.removesuffix("\n"))
