"""The shared cases of placing an overlay, as the server's own shapes."""

import json
from pathlib import Path
from typing import Any

from divelog_server.schemas.sitemap import DiveMapAnnotation
from divelog_server.services.overlay_place import Drawing

FILE = Path(__file__).resolve().parents[3] / "schema" / "cases" / "overlay-placement.json"


def cases() -> list[dict[str, Any]]:
    if not FILE.is_file():
        return []
    found: list[dict[str, Any]] = json.loads(FILE.read_text(encoding="utf-8"))["cases"]
    return found


def drawing(raw: dict[str, Any], revision: int = 1) -> Drawing:
    if raw.get("known") is False:
        return Drawing(known=False)
    return Drawing(
        nodes={k: (float(x), float(y)) for k, (x, y) in raw["nodes"].items()},
        edges=[(a, b) for a, _, b in (e.partition("-") for e in raw["edges"])],
        lines={k: [(x, y) for x, y in points] for k, points in raw.get("lines", {}).items()},
        areas={k: [(x, y) for x, y in points] for k, points in raw.get("areas", {}).items()},
        objects=frozenset(raw.get("objects", ())),
        renamed=raw.get("renamed", {}),
        revision=revision,
    )


def overlay(raw: dict[str, Any]) -> DiveMapAnnotation:
    return DiveMapAnnotation.model_validate({"map_id": "m", "revision": 1, **raw})
