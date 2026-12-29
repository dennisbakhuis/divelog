"""Random changes of a map never draw a dive through a line it did not dive, and stay fast."""

import json
import math
import random
import time
import warnings
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path

import pytest

from divelog_server.schemas.overlay import PlacedOverlay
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


@dataclass(frozen=True)
class Cave:
    """A map that knows where its lines and stations come from, through every change.

    ``lines`` names the first lines each line was made from, none for a new passage; ``first``
    the station of the first map a station is.
    """

    nodes: dict[str, Spot]
    lines: Lines
    first: dict[str, str]
    renamed: dict[str, str] = field(default_factory=dict)

    def drawing(self, revision: int) -> Drawing:
        return Drawing(
            nodes=self.nodes, edges=list(self.lines), renamed=self.renamed, revision=revision
        )


def edit(cave: Cave, roll: random.Random) -> Cave:
    """One correction of a map."""
    nodes, lines = dict(cave.nodes), dict(cave.lines)
    first, renamed = dict(cave.first), dict(cave.renamed)
    node = roll.choice(sorted(nodes))
    x, y = nodes[node]
    fresh = f"new{roll.getrandbits(48)}"
    change = roll.random()
    if change < 0.25:
        nodes[node] = (x + roll.uniform(-5, 5), y + roll.uniform(-5, 5))
    elif change < 0.45 and lines:
        a, b = roll.choice(sorted(lines))
        made = lines.pop((a, b))
        share = roll.uniform(0.2, 0.8)
        nodes[fresh] = (
            nodes[a][0] + share * (nodes[b][0] - nodes[a][0]),
            nodes[a][1] + share * (nodes[b][1] - nodes[a][1]),
        )
        lines[line(a, fresh)] = lines[line(fresh, b)] = made
    elif change < 0.6 and len(nodes) > 2:
        on = [pair for pair in lines if node in pair]
        made = frozenset().union(*(lines.pop(pair) for pair in on))
        del nodes[node]
        if len(on) == 2:
            a, b = (p if q == node else q for p, q in on)
            if a != b and line(a, b) not in lines:
                lines[line(a, b)] = made
    elif change < 0.7 and lines:
        del lines[roll.choice(sorted(lines))]
    elif change < 0.8 and first.get(node) == node:
        nodes = {fresh if n == node else n: at for n, at in nodes.items()}
        lines = {
            line(*(fresh if n == node else n for n in pair)): made for pair, made in lines.items()
        }
        first[fresh] = first.pop(node)
        renamed[node] = fresh
        if roll.random() < 0.5:
            nodes[node] = (x + roll.uniform(-15, 15), y + roll.uniform(-15, 15))
            lines[line(fresh, node)] = frozenset()
    else:
        nodes[fresh] = (x + roll.uniform(-9, 9), y + roll.uniform(-9, 9))
        lines[line(node, fresh)] = frozenset()
        other = roll.choice(sorted(nodes))
        if other != fresh and line(fresh, other) not in lines and roll.random() < 0.7:
            lines[line(fresh, other)] = frozenset()
    return Cave(nodes, lines, first, renamed)


def strays(placed: PlacedOverlay, points: Sequence[Spot], slack: float) -> int:
    """Placed legs much longer or shorter than the leg that was drawn.

    The only proof about a line that the first map did not have.
    """
    count = 0
    for part in placed.parts:
        metres: dict[int, float] = {}
        for leg, a, b in zip(part.legs, part.points, part.points[1:], strict=False):
            if leg.how == "follows":
                metres[leg.source] = metres.get(leg.source, 0.0) + math.dist((a.x, a.y), (b.x, b.y))
        for source, now in metres.items():
            then = math.dist(points[source], points[source + 1])
            count += abs(now - then) > max(5.0, 0.15 * (then + slack)) + slack
    return count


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
    start = Cave(nodes, lines, {node: node for node in nodes})
    was = replace(start.drawing(1), renamed=None)
    for _ in range(dives):
        route = swim(nodes, lines, roll, roll.randint(1, 30))
        dived = {line(a, b) for a, b in zip(route, route[1:], strict=False)}
        annotation = overlay(route, nodes)
        cave = start
        for change in range(1, 11):
            cave = edit(cave, roll)
            placed = place_overlay(cave.drawing(2), annotation, was)
            mark = f"seed {seed}, change {change}"
            for part in placed.parts:
                assert len(part.legs) == len(part.points) - 1
                for leg, a, b in zip(part.legs, part.points, part.points[1:], strict=False):
                    if leg.how == "follows" and a.node and b.node:
                        made = cave.lines.get(line(a.node, b.node), frozenset())
                        assert not made or made & dived, f"{mark}: {a.node}-{b.node}"
                for p in part.points:
                    if p.node and p.source is not None:
                        drawn = route[p.source]
                        in_place = math.dist((p.x, p.y), nodes[drawn]) <= 0.5
                        assert in_place or cave.first.get(p.node) == drawn, f"{mark}: {p.node}"
            assert strays(placed, [nodes[n] for n in route], 15.0 * change) == 0, mark
        back = place_overlay(replace(start.drawing(3), renamed=cave.renamed), annotation, was)
        assert back.state == "as-drawn"


@pytest.mark.parametrize("seed", range(10))
def test_a_maze_is_never_entered(seed: int) -> None:
    shake(*maze(6, 3.0 + seed), seed, 8)


def test_no_drawn_map_of_this_computer_is_either() -> None:
    if not DRAWN:
        warnings.warn("NOT CHECKED on real maps: ~/repos has none with drawn maps", stacklevel=1)
        pytest.skip("the repositories with drawn maps are not here")
    for seed, path in enumerate(DRAWN):
        raw = json.loads(path.read_text(encoding="utf-8"))
        nodes = {n["id"]: (float(n["x"]), float(n["y"])) for n in raw["nodes"]}
        pairs = {line(e["from"], e["to"]) for e in raw["edges"] if e["from"] != e["to"]}
        if pairs:
            shake(nodes, {pair: frozenset([pair]) for pair in pairs}, seed, 2)


def loose(*points: Spot, on: Sequence[str] = ()) -> DiveMapAnnotation:
    spots = [{"x": x, "y": y, **({"on": list(on)} if on else {})} for x, y in points]
    return DiveMapAnnotation.model_validate(
        {"map_id": "m", "revision": 1, "parts": [{"id": "1", "points": spots}]}
    )


def test_a_side_of_a_map_that_moved_takes_along_what_was_drawn_there() -> None:
    sure = look = 0
    for seed in range(300):
        roll = random.Random(seed)
        count = roll.randint(8, 48)
        nodes = {f"s{i}": (roll.uniform(0, 300), roll.uniform(0, 200)) for i in range(count)}
        border = sorted(x for x, _ in nodes.values())[int(count * roll.uniform(0.2, 0.8))]
        shift = (roll.choice((-1, 1)) * roll.uniform(3, 28), roll.uniform(0, 25))
        moved = {
            n: (x + shift[0], y + shift[1]) if x > border else (x, y) for n, (x, y) in nodes.items()
        }
        points = [
            (x + roll.uniform(-4, 4), y + roll.uniform(-4, 4))
            for x, y in roll.choices(list(nodes.values()), k=2)
        ]
        placed = place_overlay(Drawing(nodes=moved, revision=2), loose(*points), Drawing(nodes))
        if placed.state == "look":
            look += 1
            continue
        sure += 1
        for drawn, p in zip(points, placed.parts[0].points, strict=True):
            near = min(nodes, key=lambda n: math.dist(nodes[n], drawn))
            wanted = [drawn[k] + moved[near][k] - nodes[near][k] for k in (0, 1)]
            assert math.dist((p.x, p.y), wanted) < 1, f"seed {seed}"
    assert min(sure, look) > 20


def test_a_corner_of_an_area_never_takes_along_what_was_drawn_inside() -> None:
    for seed in range(200):
        roll = random.Random(seed)
        count = roll.randint(5, 25)
        turn = [2 * math.pi * i / count for i in range(count)]
        ring = [(100 * math.cos(a), 100 * math.sin(a)) for a in turn]
        corner = roll.randrange(count)
        other = list(ring)
        other[corner] = (
            ring[corner][0] + roll.uniform(5, 95),
            ring[corner][1] - roll.uniform(0, 90),
        )
        far, way = roll.uniform(0, 60), roll.uniform(0, 2 * math.pi)
        point = (far * math.cos(way), far * math.sin(way))
        placed = place_overlay(
            Drawing(areas={"lake": other}, revision=2),
            loose(point, ring[corner], on=["lake"]),
            Drawing(areas={"lake": ring}),
        )
        inside, edge = placed.parts[0].points
        assert (inside.x, inside.y) == point, f"seed {seed}"
        assert (edge.x, edge.y) == pytest.approx(other[corner])


def test_a_map_that_was_numbered_again_never_takes_a_dive_to_another_station() -> None:
    roll = random.Random(4)
    for size in range(3, 9):
        nodes, lines = maze(size, 12.0)
        for _ in range(10):
            ids = [f"n{i}" for i in range(len(nodes))]
            then = dict(zip(sorted(nodes), roll.sample(ids, len(ids)), strict=True))
            now = dict(then)
            for a, b in (roll.sample(sorted(nodes), 2) for _ in range(roll.randint(1, 4))):
                now[a], now[b] = now[b], now[a]
            maps = [
                Drawing(
                    nodes={names[n]: at for n, at in nodes.items()},
                    edges=[(names[a], names[b]) for a, b in lines],
                    revision=revision,
                )
                for revision, names in ((1, then), (2, now))
            ]
            route = [then[n] for n in swim(nodes, lines, roll, 6)]
            placed = place_overlay(maps[1], overlay(route, dict(maps[0].nodes)), maps[0])
            for part in placed.parts:
                for p in part.points:
                    if p.node and p.source is not None:
                        assert (p.x, p.y) == maps[0].nodes[route[p.source]]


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
