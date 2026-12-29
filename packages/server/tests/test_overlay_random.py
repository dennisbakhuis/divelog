"""Random changes of a map never draw a dive through a line it did not dive, and stay fast."""

import json
import math
import random
import time
from collections.abc import Sequence
from pathlib import Path

import pytest

from divelog_server.schemas.sitemap import DiveMapAnnotation
from divelog_server.services.overlay_place import Drawing, place_overlay

Spot = tuple[float, float]
Lines = dict[tuple[str, str], frozenset[tuple[str, str]]]

DRAWN = [
    path
    for repo in ("website-bakhuis-content", "divelog-sites")
    for path in sorted((Path.home() / "repos" / repo / "maps" / "drawn").glob("*.json"))
]


def line(a: str, b: str) -> tuple[str, str]:
    return (a, b) if a < b else (b, a)


def maze(across: int, metres: float) -> tuple[dict[str, Spot], Lines]:
    """A passage beside every passage, so that a wrong way is never far."""
    nodes = {f"m{x}_{y}": (x * metres, y * metres) for x in range(across) for y in range(across)}
    steps = ((1, 0), (0, 1), (1, 1))
    pairs = [
        line(f"m{x}_{y}", f"m{x + u}_{y + v}")
        for x in range(across)
        for y in range(across)
        for u, v in steps
        if x + u < across and y + v < across
    ]
    return nodes, {pair: frozenset([pair]) for pair in pairs}


def edit(
    nodes: dict[str, Spot], lines: Lines, roll: random.Random
) -> tuple[dict[str, Spot], Lines]:
    """One correction of a map; every line keeps which of the first lines it was made from."""
    nodes, lines = dict(nodes), dict(lines)
    node = roll.choice(sorted(nodes))
    x, y = nodes[node]
    fresh = f"new{roll.getrandbits(48)}"
    change = roll.random()
    if change < 0.25:
        nodes[node] = (x + roll.uniform(-5, 5), y + roll.uniform(-5, 5))
    elif change < 0.5 and lines:
        a, b = roll.choice(sorted(lines))
        made = lines.pop((a, b))
        share = roll.uniform(0.2, 0.8)
        nodes[fresh] = (
            nodes[a][0] + share * (nodes[b][0] - nodes[a][0]),
            nodes[a][1] + share * (nodes[b][1] - nodes[a][1]),
        )
        lines[line(a, fresh)] = lines[line(fresh, b)] = made
    elif change < 0.7 and len(nodes) > 2:
        on = [pair for pair in lines if node in pair]
        made = frozenset().union(*(lines.pop(pair) for pair in on))
        del nodes[node]
        if len(on) == 2:
            a, b = (p if q == node else q for p, q in on)
            if a != b and line(a, b) not in lines:
                lines[line(a, b)] = made
    elif change < 0.8 and lines:
        del lines[roll.choice(sorted(lines))]
    else:
        nodes[fresh] = (x + roll.uniform(-9, 9), y + roll.uniform(-9, 9))
        lines[line(node, fresh)] = frozenset()
        other = roll.choice(sorted(nodes))
        if other != fresh and roll.random() < 0.7:
            lines[line(fresh, other)] = frozenset()
    return nodes, lines


def swim(nodes: dict[str, Spot], lines: Lines, roll: random.Random, legs: int) -> list[str]:
    beside: dict[str, list[str]] = {}
    for a, b in sorted(lines):
        beside.setdefault(a, []).append(b)
        beside.setdefault(b, []).append(a)
    route = [roll.choice(sorted(beside))]
    for _ in range(legs):
        route.append(roll.choice(beside[route[-1]]))
    return route


def overlay(route: Sequence[str], nodes: dict[str, Spot]) -> DiveMapAnnotation:
    points = [{"x": nodes[n][0], "y": nodes[n][1], "node": n} for n in route]
    return DiveMapAnnotation.model_validate(
        {"map_id": "m", "revision": 1, "parts": [{"id": "1", "points": points}]}
    )


def shake(nodes: dict[str, Spot], lines: Lines, seed: int, dives: int) -> None:
    roll = random.Random(seed)
    was = Drawing(nodes=nodes, edges=list(lines))
    for _ in range(dives):
        route = swim(nodes, lines, roll, roll.randint(1, 30))
        dived = {line(a, b) for a, b in zip(route, route[1:], strict=False)}
        annotation = overlay(route, nodes)
        now, drawn = nodes, lines
        for _ in range(10):
            now, drawn = edit(now, drawn, roll)
            placed = place_overlay(
                Drawing(nodes=now, edges=list(drawn), revision=2), annotation, was
            )
            for part in placed.parts:
                assert len(part.legs) == len(part.points) - 1
                for leg, a, b in zip(part.legs, part.points, part.points[1:], strict=False):
                    if leg.how == "follows" and a.node and b.node:
                        made = drawn.get(line(a.node, b.node), frozenset())
                        assert not made or made & dived, f"seed {seed}: {a.node}-{b.node}"
        back = place_overlay(Drawing(nodes=nodes, edges=list(lines), revision=3), annotation, was)
        assert back.state == "as-drawn"


@pytest.mark.parametrize("seed", range(10))
def test_a_maze_is_never_entered(seed: int) -> None:
    shake(*maze(6, 3.0 + seed), seed, 8)


@pytest.mark.skipif(not DRAWN, reason="the repositories with drawn maps are not here")
def test_no_drawn_map_of_this_computer_is_either() -> None:
    for seed, path in enumerate(DRAWN):
        raw = json.loads(path.read_text(encoding="utf-8"))
        nodes = {n["id"]: (float(n["x"]), float(n["y"])) for n in raw["nodes"]}
        pairs = {line(e["from"], e["to"]) for e in raw["edges"] if e["from"] != e["to"]}
        if pairs:
            shake(nodes, {pair: frozenset([pair]) for pair in pairs}, seed, 2)


def test_a_long_dive_on_the_largest_map_is_placed_in_20_ms() -> None:
    count = 466
    nodes = {f"s{i}": (12 * i * math.cos(i / 40), 12 * i * math.sin(i / 40)) for i in range(count)}
    lines = [(f"s{i}", f"s{i + 1}") for i in range(count - 1)]
    halves = {
        f"t{i}": tuple((p + q) / 2 for p, q in zip(nodes[a], nodes[b], strict=True))
        for i, (a, b) in enumerate(lines)
    }
    cut = [pair for i, (a, b) in enumerate(lines) for pair in ((a, f"t{i}"), (f"t{i}", b))]
    now = Drawing(nodes={**nodes, **halves}, edges=cut, revision=2)  # type: ignore[dict-item]
    was = Drawing(nodes=nodes, edges=lines)
    annotation = overlay([f"s{i}" for i in range(60)], nodes)
    times = []
    for _ in range(9):
        start = time.perf_counter()
        placed = place_overlay(now, annotation, was)
        times.append(time.perf_counter() - start)
        assert placed.state in ("as-drawn", "follows")
    assert sorted(times)[4] < 0.020
