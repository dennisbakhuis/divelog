"""Placing an overlay on a map that changed: the cases the kit runs too."""

from typing import Any

import pytest

from divelog_server.schemas.overlay import PlacedOverlay, PlacedPoint
from divelog_server.services.overlay_place import place_overlay
from tests.overlay_cases import cases, drawing, overlay

pytestmark = pytest.mark.skipif(not cases(), reason="outside the monorepo checkout")


def spot(point: PlacedPoint) -> list[Any]:
    out: list[Any] = [round(point.x, 2) + 0.0, round(point.y, 2) + 0.0]
    return [*out, point.node] if point.node else out


def check(placed: PlacedOverlay, expect: dict[str, Any]) -> None:
    assert (placed.state, placed.code) == (expect["state"], expect.get("code"))
    assert bool(placed.reason) == (placed.state == "look")
    assert len(placed.parts) == len(expect["parts"])
    for part, wanted in zip(placed.parts, expect["parts"], strict=True):
        spots = [spot(p) for p in part.points]
        if "points" in wanted:
            assert spots == wanted["points"]
        else:
            assert [spots[0], spots[-1]] == wanted["ends"]
        assert [leg.how for leg in part.legs] == wanted["legs"]
        if "kinds" in wanted:
            assert [leg.kind for leg in part.legs] == wanted["kinds"]
    passed = {p.node for part in placed.parts for p in part.points}
    assert passed >= set(expect.get("through", ()))
    assert not passed & set(expect.get("not", ()))
    if "pins" in expect:
        assert [[round(p.x, 2), round(p.y, 2)] for p in placed.pins] == expect["pins"]
    if "turn" in expect:
        assert placed.turn is not None
        turn = placed.turn
        assert spot(PlacedPoint(x=turn.x, y=turn.y, node=turn.node)) == expect["turn"]


@pytest.mark.parametrize("case", cases(), ids=lambda case: case["name"])
def test_the_shared_cases(case: dict[str, Any]) -> None:
    was = drawing(case["was"]) if case["was"] else None
    now = drawing(case["map"], revision=2 if was else 1)
    check(place_overlay(now, overlay(case["overlay"]), was), case["expect"])
