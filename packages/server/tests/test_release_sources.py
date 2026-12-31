"""What CI runs and what the guides install: fixed versions from the project's own source."""

import re
import tomllib
from pathlib import Path
from typing import Any

import pytest
import yaml

REPOSITORY = Path(__file__).resolve().parents[3]
WORKFLOWS = sorted((REPOSITORY / ".github" / "workflows").glob("*.yml"))
TAG_ONLY = "${{ startsWith(github.ref, 'refs/tags/server-v') }}"


def jobs(path: Path) -> dict[str, Any]:
    found: dict[str, Any] = yaml.safe_load(path.read_text())["jobs"]
    return found


@pytest.mark.parametrize("path", WORKFLOWS, ids=lambda p: p.name)
def test_actions_are_pinned_and_checkouts_keep_no_token(path: Path) -> None:
    for job in jobs(path).values():
        for step in job["steps"]:
            action = step.get("uses")
            if action is None:
                continue
            assert re.search(r"@[0-9a-f]{40}$", action), action
            if action.startswith("actions/checkout@"):
                assert step["with"]["persist-credentials"] is False


def test_only_a_release_tag_may_publish_packages() -> None:
    for path in WORKFLOWS:
        assert yaml.safe_load(path.read_text())["permissions"] == {"contents": "read"}
        for name, job in jobs(path).items():
            if "write" in job.get("permissions", {}).values():
                assert (path.name, name, job["if"]) == ("server.yml", "publish", TAG_ONLY)


@pytest.mark.parametrize("guide", ["README.md", "docs/KIT.md"])
def test_install_lines_name_this_repository_at_the_release_tag(guide: str) -> None:
    project = tomllib.loads((REPOSITORY / "packages/server/pyproject.toml").read_text())
    tag = f"v{project['project']['version']}"
    text = (REPOSITORY / guide).read_text()
    lines = [line for line in text.splitlines() if re.match(r"(pnpm add|uvx) ", line)]
    assert lines
    for line in lines:
        assert re.search(rf"github(\.com/|:)dennisbakhuis/divelog[#@]{tag}\b", line), line
