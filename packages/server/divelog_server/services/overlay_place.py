"""Where an overlay lies on its map as the map is now.

An overlay (what one dive did) keeps for every point the place where it was drawn and what it
hangs on: a station, a spot on the line between two stations, or nothing. :func:`place_overlay`
works out the picture from that and the map of now; the dive is not rewritten. The kit has the
same rules in ``core/dive/overlay.ts``, and both run the cases of
``schema/cases/overlay-placement.json``: a change here is a change there.

The rule under all rules: a line that is not surely the one that was dived keeps the shape as
drawn. A wrong route is worse than an old one.
"""

import heapq
import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field

from divelog_server.schemas.overlay import (
    LookReason,
    PlacedLeg,
    PlacedOverlay,
    PlacedPart,
    PlacedPoint,
    PlacedTurn,
    Similarity,
)
from divelog_server.schemas.sitemap import DiveMapAnnotation, OverlayAnchor, SiteMap

Spot = tuple[float, float]
Key = tuple[str, str]

LOOK_REASON: dict[LookReason, str] = {
    "anew": "The map was drawn anew. The dive is shown as it was drawn on the old one.",
    "gone": (
        "A part of the line of this dive is not on the map any more. "
        "That part is shown as it was drawn."
    ),
    "differs": "The line runs differently now. That part is shown as it was drawn.",
    "moved": (
        "Things on the map moved, and not all the same way. "
        "Check where this dive goes through open water."
    ),
    "unknown": (
        "A part of this dive was drawn on an older version of the map, and that version is "
        "not there any more."
    ),
}

NEAR_SHARE = 0.15
NEAR_METRES = 5.0
"""A way follows the drawn leg when its length is within this share of it, or these metres."""
BLIND_SHARE = 0.05
BLIND_METRES = 1.0
"""How far such a way may lie from the drawn leg when the old map is not known."""
STILL = 0.05
SAME = 0.01
SAMPLES = 16
FIT_PICKS = 12
FIT_METRES = 2.0
"""On a wide map 2 % would hide that a part of it moved and the rest did not."""
MAX_STEPS = 5000
WHOLE_SHARE = 0.85
"""The share of the shared stations that has to have moved as one for a move of the whole map."""
TOGETHER = 0.5
"""Things that moved the same way, within these metres, moved together."""
NEAREST = 3
SHAPE_PICKS = 60
OBJECTS = frozenset({"object", "platform", "wreck"})


@dataclass(frozen=True)
class Drawing:
    """The geometry of a map, or of as much of an old one as placing needs.

    ``known`` is False for an old map that could not be found; ``size`` counts what the whole
    map had when this is only a part of it. ``renamed`` of an old map holds the stations that got
    another id since, in place of what the map of now says.
    """

    nodes: Mapping[str, Spot] = field(default_factory=dict)
    edges: Sequence[Key] = ()
    lines: Mapping[str, Sequence[Spot]] = field(default_factory=dict)
    areas: Mapping[str, Sequence[Spot]] = field(default_factory=dict)
    objects: frozenset[str] = frozenset()
    renamed: Mapping[str, str] | None = None
    revision: int = 1
    known: bool = True
    size: int | None = None

    @classmethod
    def of(
        cls, drawn: SiteMap, revision: int = 1, renamed: Mapping[str, str] | None = None
    ) -> "Drawing":
        """The geometry of a map as stored."""
        return cls(
            nodes={n.id: (n.x, n.y) for n in drawn.nodes},
            edges=[(e.from_, e.to) for e in drawn.edges],
            lines={s.id: [(p.x, p.y) for p in s.points] for s in drawn.lines},
            areas={s.id: [(p.x, p.y) for p in s.points] for s in drawn.areas},
            objects=frozenset(n.id for n in drawn.nodes if n.type in OBJECTS),
            renamed=renamed,
            revision=revision,
        )

    @property
    def count(self) -> int:
        """How many stations, objects, lines and areas the whole map has."""
        if self.size is not None:
            return self.size
        return len(self.nodes) + len(self.lines) + len(self.areas)


UNKNOWN = Drawing(known=False)


@dataclass(frozen=True)
class _Point:
    """A drawn point; ``at`` is None for a station of an old overlay on a map that is gone."""

    at: Spot | None
    node: str | None = None
    edge: tuple[str, str, float] | None = None
    on: Sequence[str] = ()


@dataclass
class _Part:
    """``line`` marks a piece of an old ``route``: every leg of it runs along the line."""

    id: str
    points: list[_Point]
    kinds: dict[int, str] = field(default_factory=dict)
    closed: bool = False
    line: bool = False


@dataclass
class _Way:
    """A piece of line on the map of now, or why there is none."""

    spots: list[PlacedPoint] | None
    code: LookReason
    free: bool = False


def _gap(p: Spot, q: Spot) -> float:
    return math.hypot(p[0] - q[0], p[1] - q[1])


def _key(a: str, b: str) -> Key:
    return (a, b) if a < b else (b, a)


def _between(p: Spot, q: Spot, share: float) -> Spot:
    return (p[0] + (q[0] - p[0]) * share, p[1] + (q[1] - p[1]) * share)


def _metres_along(points: Sequence[Spot]) -> list[float]:
    out = [0.0]
    for before, after in zip(points, points[1:], strict=False):
        out.append(out[-1] + _gap(before, after))
    return out


def _spot_along(points: Sequence[Spot], share: float) -> Spot:
    at = _metres_along(points)
    goal = at[-1] * share
    for i in range(1, len(points)):
        leg = at[i] - at[i - 1]
        if goal <= at[i] and leg > 0:
            return _between(points[i - 1], points[i], (goal - at[i - 1]) / leg)
    return points[-1]


def _distance_to(points: Sequence[Spot], p: Spot) -> float:
    best = _gap(points[0], p)
    for a, b in zip(points, points[1:], strict=False):
        dx, dy = b[0] - a[0], b[1] - a[1]
        square = dx * dx + dy * dy
        share = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / square if square else 0.0
        best = min(best, _gap(_between(a, b, min(1.0, max(0.0, share))), p))
    return best


def _move(move: Similarity, p: Spot) -> Spot:
    return (move.a * p[0] - move.b * p[1] + move.dx, move.b * p[0] + move.a * p[1] + move.dy)


Pair = tuple[Spot, Spot]


def _square(p: Spot, q: Spot) -> float:
    return (p[0] - q[0]) * (p[0] - q[0]) + (p[1] - q[1]) * (p[1] - q[1])


def _similarity(pairs: Sequence[Pair]) -> Similarity | None:
    n = len(pairs)
    sx = sum(s[0] for s, _ in pairs) / n
    sy = sum(s[1] for s, _ in pairs) / n
    tx = sum(t[0] for _, t in pairs) / n
    ty = sum(t[1] for _, t in pairs) / n
    square = real = imaginary = 0.0
    for s, t in pairs:
        x, y, u, v = s[0] - sx, s[1] - sy, t[0] - tx, t[1] - ty
        square += x * x + y * y
        real += x * u + y * v
        imaginary += x * v - y * u
    if square < 1e-9:
        return None
    a, b = real / square, imaginary / square
    return Similarity(a=a, b=b, dx=tx - a * sx + b * sy, dy=ty - b * sx - a * sy)


def _spread(points: Sequence[Spot]) -> float:
    if not points:
        return 0.0
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    return math.hypot(max(xs) - min(xs), max(ys) - min(ys))


@dataclass(frozen=True)
class _Fit:
    """The move most stations made, whether it is one of the whole map, and if it holds for half."""

    move: Similarity | None = None
    whole: bool = False
    half: bool = False


def _best_move(pairs: Sequence[Pair]) -> _Fit:
    n = len(pairs)
    single = max(1 if n > 2 else 0, math.floor((1 - WHOLE_SHARE) * n + 1e-9))
    still = sum(_gap(s, t) <= STILL for s, t in pairs)
    if n - still <= single:
        return _Fit(Similarity(), whole=True, half=True)
    if still * 2 >= n:
        return _Fit(Similarity(), half=True)
    if n == 1:
        return _Fit()
    if n == 2:
        before, after = _gap(pairs[0][0], pairs[1][0]), _gap(pairs[0][1], pairs[1][1])
        both = _similarity(pairs) if abs(after - before) <= 0.01 * before else None
        return _Fit(both, whole=both is not None, half=both is not None)
    near = min(FIT_METRES, max(0.5, 0.02 * _spread([t for _, t in pairs])))

    def agree(move: Similarity) -> list[Pair]:
        return [(s, t) for s, t in pairs if _gap(_move(move, s), t) <= near]

    picks = min(n, FIT_PICKS)
    chosen = [pairs[i * n // picks] for i in range(picks)]
    best: list[Pair] = []
    for i in range(picks):
        for j in range(i + 1, picks):
            two = _similarity([chosen[i], chosen[j]])
            found = agree(two) if two else []
            if len(found) > len(best):
                best = found
    if len(best) < 3 or len(best) * 2 <= n:
        return _Fit()
    move = _similarity(best)
    for _ in range(2):
        if move is None:
            break
        again = agree(move)
        if len(again) < 3:
            break
        move = _similarity(again)
    if move is None or math.hypot(move.a, move.b) <= 0.01:
        return _Fit()
    return _Fit(move, whole=n - len(agree(move)) <= single, half=True)


def fit_move(pairs: Sequence[Pair]) -> Similarity | None:
    """How the whole map moved, from the same stations then and now.

    None when no single move, turn and scale explains at least 85 % of them (or all but one). A
    few stations that were corrected do not pull it along.
    """
    fit = _best_move(pairs)
    return fit.move if fit.whole else None


def _shape_pairs(then: Sequence[Spot], now: Sequence[Spot]) -> list[Pair]:
    """The points of a line or area then and now; with another number of them the nearest ones."""
    if not now:
        return []
    if len(then) == len(now):
        return list(zip(then, now, strict=True))
    step = max(1, math.ceil(len(then) / SHAPE_PICKS))
    return [(p, min(now, key=lambda q: _square(q, p))) for p in then[::step]]


def _astray(p: Spot) -> bool:
    return math.hypot(p[0], p[1]) > TOGETHER


def _alike(moves: Sequence[Spot]) -> bool:
    """Whether things moved together."""
    return all(_gap(p, q) <= TOGETHER for p in moves for q in moves)


def _anchored_point(point: OverlayAnchor, at: Spot) -> _Point:
    edge = point.edge
    return _Point(
        at=at,
        node=point.node,
        edge=(edge.from_, edge.to, edge.at) if edge else None,
        on=point.on or (),
    )


def _drawn_parts(
    annotation: DiveMapAnnotation, stations: Mapping[str, Spot]
) -> tuple[list[_Part], tuple[str, int] | str | None]:
    """The parts of an overlay as drawn, and its turn: a part with a point, or a station.

    An old overlay gets a part per unbroken run of its ``route`` and one for its ``path``.
    """
    if annotation.parts is not None:
        parts = [
            _Part(
                id=part.id,
                points=[_anchored_point(p, (p.x, p.y)) for p in part.points],
                kinds={leg.at: leg.kind for leg in part.legs or ()},
                closed=bool(part.closed) and len(part.points) > 2,
            )
            for part in annotation.parts
        ]
        turned = annotation.turned
        return parts, (turned.part, turned.point) if turned else None
    parts = []
    turn: tuple[str, int] | str | None = annotation.turn or None
    end: str | None = None
    for leg in annotation.route:
        if leg.from_ != end:
            first = _Point(at=stations.get(leg.from_), node=leg.from_)
            parts.append(_Part(id=f"r{len(parts) + 1}", points=[first], line=True))
        part = parts[-1]
        part.points.append(_Point(at=stations.get(leg.to), node=leg.to))
        end = leg.to
        if isinstance(turn, str) and leg.to == turn:
            turn = (part.id, len(part.points) - 1)
    if annotation.path:
        points = [_Point(at=(p.x, p.y)) for p in annotation.path]
        parts.append(_Part(id="path", points=points))
        at = annotation.turn_at
        if turn is None and at is not None and at < len(points):
            turn = ("path", at)
    return parts, turn


def place_overlay(
    now: Drawing, annotation: DiveMapAnnotation, was: Drawing | None = None
) -> PlacedOverlay:
    """An overlay on the map as it is now.

    ``was`` is the map at the overlay's revision; leave it out when nothing changed since.
    Without it on a map that did change, only what is beyond doubt follows.
    """
    return _Placer(now, annotation, was).place()


def lost_stations(now: Drawing, annotation: DiveMapAnnotation, was: Drawing) -> set[str]:
    """The stations of the old map, or of the overlay, that the map of now does not have.

    Also those whose id is about another station now.
    """
    placer = _Placer(now, annotation, was)
    return {node for node in placer.old_at if placer.now(node) is None}


class _Placer:
    """One overlay on one map: the lookups the rules share."""

    def __init__(self, now: Drawing, annotation: DiveMapAnnotation, was: Drawing | None) -> None:
        self.map = now
        self.annotation = annotation
        self.unchanged = was is None and annotation.revision >= now.revision
        self.old = was if was is not None else now if self.unchanged else UNKNOWN
        self.known = self.old.known
        names = self.old.renamed if self.old.renamed is not None else now.renamed
        self.renamed = names or {}
        self.strangers: set[str] = set()
        self.same: list[Pair] = []
        self.next: dict[str, list[str]] = {}
        self.edges: set[Key] = set()
        for a, b in now.edges:
            if a != b and a in now.nodes and b in now.nodes:
                _link(self.next, self.edges, a, b)
        self.old_at = dict(self.old.nodes) if self.known else {}
        self.parts, self.turn = _drawn_parts(annotation, self.old_at)
        self.old_next: dict[str, list[str]] = {}
        self.old_edges: set[Key] = set()
        self.old_now: set[Key] = set()
        self._recall()
        self.searched: dict[tuple[str, ...], tuple[_Way, dict[str, float]]] = {}
        move, self.anew = (Similarity(), False) if self.unchanged else self._compare()
        self.settled = move is not None
        self.whole = move if move and not self.anew else Similarity()
        self.astray = [_minus(t, _move(self.whole, s)) for s, t in self.same]
        self.strays = sum(map(_astray, self.astray))
        self.companies: dict[int, bool] = {}
        self.shape_moves: dict[str, tuple[list[Pair], Similarity | None]] = {}
        self.shapes_now = {**self.map.lines, **self.map.areas}
        self.shapes_then = {**self.old.lines, **self.old.areas}
        self.codes: set[LookReason] = set()
        self.changed = False
        self.placed: list[PlacedPart] = []
        self.placed_at: dict[tuple[str, int], tuple[int, int]] = {}

    # ── the two maps ───────────────────────────────────────────────────────

    def now(self, node: str) -> str | None:
        """The id a station has now, or None when it is gone.

        A new name goes before a station that has the old one now; without the renamed one that is
        the same station only when it is still in its place.
        """
        if node in self.strangers:
            return None
        here = node if node in self.map.nodes else None
        if here is not None and self.unchanged:
            return here
        then = self.old_at.get(node)
        seen = {node}
        last: str | None = None
        while node in self.renamed and self.renamed[node] not in seen:
            node = self.renamed[node]
            seen.add(node)
            if node in self.map.nodes:
                last = node
        if last is not None:
            return last if here is None or self.known else None
        if here is None or len(seen) == 1:
            return here
        return here if then and _gap(then, self.map.nodes[here]) <= TOGETHER else None

    def _station(self, node: str) -> PlacedPoint:
        x, y = self.map.nodes[node]
        return PlacedPoint(x=x, y=y, node=node)

    def _joined(self, a: str | None, b: str | None) -> bool:
        return a is not None and b is not None and _key(a, b) in self.edges

    def _recall(self) -> None:
        """The lines of the old map; without it, as much as the overlay itself tells."""
        for part in self.parts:
            for p in part.points:
                if p.node is not None and p.at is not None:
                    self.old_at.setdefault(p.node, p.at)
            if self.known:
                continue
            after = [*part.points[1:], *(part.points[:1] if part.closed else ())]
            for p in part.points:
                if p.edge:
                    self._old_edge(p.edge[0], p.edge[1])
            for p, q in zip(part.points, after, strict=False):
                if p.node is None or q.node is None:
                    continue
                a, b = self.now(p.node), self.now(q.node)
                thing = a in self.map.objects or b in self.map.objects
                if part.line or self._joined(a, b) or not thing:
                    self._old_edge(p.node, q.node)
        if self.known:
            for a_then, b_then in self.old.edges:
                self._old_edge(a_then, b_then)
                a, b = self.now(a_then), self.now(b_then)
                if a is not None and b is not None:
                    self.old_now.add(_key(a, b))

    def _old_edge(self, a: str, b: str) -> None:
        if a != b:
            _link(self.old_next, self.old_edges, a, b)

    def _compare(self) -> tuple[Similarity | None, bool]:
        """How the whole map moved, and whether it is another drawing altogether."""
        found: list[tuple[str, Spot, Spot]] = []
        for node, at in self.old_at.items():
            current = self.now(node)
            if current is not None:
                found.append((node, at, self.map.nodes[current]))
        stations = len(found)
        self._find_strangers(found)
        self.same = [(s, t) for node, s, t in found if node not in self.strangers]
        shared = len(self.same)
        for then, shapes in (
            (self.old.lines, self.map.lines),
            (self.old.areas, self.map.areas),
        ):
            for shape_id, points in then.items():
                shown = shapes.get(shape_id)
                if shown is None:
                    continue
                shared += 1
                if stations < 3:
                    self.same.extend(_shape_pairs(points, shown))
        fit = _best_move(self.same)
        frame = len(self.same) >= 3 and fit.half
        used = {p.node for part in self.parts for p in part.points if p.node is not None}
        used |= {end for part in self.parts for p in part.points if p.edge for end in p.edge[:2]}
        lost = sum(self.now(node) is None for node in used)
        most_lost = bool(used) and lost * 2 > len(used)
        few = most_lost
        if self.known:
            few = shared * 2 < self.old.count and (most_lost or not used)
        anew = few or (len(self.same) >= 3 and self._scrambled(self.same))
        return fit.move if fit.whole else None, not frame and anew

    def _find_strangers(self, found: Sequence[tuple[str, Spot, Spot]]) -> None:
        """Stations whose id another station has now, on a map that was numbered again.

        Such a station is somewhere else, and where it was there is now another one that was not
        there before.
        """
        base = fit_move([(s, t) for _, s, t in found]) or Similarity()
        moved = [(node, self.now(node), _move(base, s), t) for node, s, t in found]
        place_of = {current: place for _, current, place, _ in moved}
        strangers = set()
        for node, current, place, to in moved:
            far = _gap(place, to)
            if far <= TOGETHER:
                continue
            near = min(TOGETHER, 0.1 * far)
            for other, at in self.map.nodes.items():
                if other == current or _gap(at, place) > near:
                    continue
                before = place_of.get(other)
                if before is None or _gap(before, at) > near:
                    strangers.add(node)
                    break
        self.strangers = strangers

    def _scrambled(self, pairs: Sequence[Pair]) -> bool:
        """Same ids, other places: ids that a new drawing happened to use again."""
        far = sorted(_gap(s, t) for s, t in pairs)
        if far[len(far) // 2] <= 0.1 * _spread([s for s, _ in pairs]):
            return False
        common = alike = 0
        for a_then, b_then in self.old.edges:
            a, b = self.now(a_then), self.now(b_then)
            p, q = self.old_at.get(a_then), self.old_at.get(b_then)
            if a is None or b is None or p is None or q is None or not self._joined(a, b):
                continue
            common += 1
            before, after = _gap(p, q), _gap(self.map.nodes[a], self.map.nodes[b])
            alike += abs(after - before) <= max(0.5, NEAR_SHARE * before)
        return common < 3 or alike * 2 < common

    # ── the line of the dive on the map of now ─────────────────────────────

    def _search(self, chain: Sequence[str]) -> _Way:
        """The one way over the map of now that is surely the drawn line through ``chain``."""
        a, b = self.now(chain[0]), self.now(chain[-1])
        then = [self.old_at[node] for node in chain if node in self.old_at]
        if a is None or b is None or a == b or len(then) < len(chain):
            return _Way(None, "gone")
        nodes = self.map.nodes
        shape = _bend([_move(self.whole, p) for p in then], nodes[a], nodes[b])
        long = _metres_along(shape)[-1]
        slack = max(NEAR_SHARE * long, NEAR_METRES)
        near = slack if self.known else max(BLIND_SHARE * long, BLIND_METRES)
        found: list[tuple[float, list[str]]] = []
        trail = [a]
        steps = 0

        def walk(at: str, done: float) -> None:
            nonlocal steps
            steps += 1
            if steps > MAX_STEPS:
                return
            for to in self.next.get(at, ()):
                if to in trail or _key(at, to) in self.old_now:
                    continue
                total = done + _gap(nodes[at], nodes[to])
                if total > long + slack or _distance_to(shape, nodes[to]) > near:
                    continue
                trail.append(to)
                if to != b:
                    walk(to, total)
                elif total >= long - slack:
                    way = [nodes[node] for node in trail]
                    shares = [i / SAMPLES for i in range(1, SAMPLES)]
                    off = max(_gap(_spot_along(way, f), _spot_along(shape, f)) for f in shares)
                    if off <= near:
                        found.append((off, list(trail)))
                trail.pop()

        walk(a, 0.0)
        if steps > MAX_STEPS or not found:
            return _Way(None, "differs" if a in self.next and b in self.next else "gone")
        found.sort(key=lambda item: item[0])
        sure = len(found) == 1 or found[1][0] >= 2 * found[0][0] + 1
        return _Way([self._station(n) for n in found[0][1]] if sure else None, "differs")

    def _chain_way(self, chain: Sequence[str]) -> tuple[_Way, dict[str, float]]:
        key = tuple(chain)
        if key not in self.searched:
            at = _metres_along([self.old_at.get(node, (0.0, 0.0)) for node in chain])
            total = at[-1] or 1.0
            shares = {node: metres / total for node, metres in zip(chain, at, strict=True)}
            self.searched[key] = self._search(chain), shares
        return self.searched[key]

    def _past(self, end: str, before: str) -> list[str] | None:
        """The stations of the old line past a removed one, while there is only one way to go."""
        more: list[str] = []
        previous, at = before, end
        while self.now(at) is None:
            on = [node for node in self.old_next.get(at, ()) if node != previous]
            if len(on) != 1 or on[0] == before or on[0] in more:
                return None
            previous, at = at, on[0]
            more.append(at)
        return more

    def _line_now(self, start: str, end: str, around: list[str] | None) -> _Way:
        """Where the old line between two stations lies now.

        ``around`` is the way the dive went there, for a removed junction.
        """
        a, b = self.now(start), self.now(end)
        if a is not None and b is not None and self._joined(a, b):
            return _Way([self._station(a), self._station(b)], "differs")
        tail, head = self._past(end, start), self._past(start, end)
        chain = around
        if tail is not None and head is not None:
            chain = [*reversed(head), start, end, *tail]
        if not chain or len(set(chain)) < len(chain):
            return _Way(None, "gone")
        way, shares = self._chain_way(chain)
        if way.spots is None:
            return way
        return _Way(_cut(way.spots, shares[start], shares[end]), way.code)

    # ── points ─────────────────────────────────────────────────────────────

    def _nearest(self, point: Spot, count: int) -> list[int]:
        """The places in ``same`` of the things that were nearest to a point, nearest first."""
        return heapq.nsmallest(
            count, range(len(self.same)), key=lambda i: _square(self.same[i][0], point)
        )

    def _in_company(self, i: int) -> bool:
        """Whether a thing moved together with one beside it, so that it is no single correction."""
        if i not in self.companies:
            beside = self._nearest(self.same[i][0], NEAREST + 1)
            self.companies[i] = any(
                _alike([self.astray[i], self.astray[other]]) for other in beside if other != i
            )
        return self.companies[i]

    def _with_the_map(self, point: Spot) -> tuple[Spot, bool]:
        """Along with the whole map, or with the things around it when those moved together.

        Also says whether that is beyond doubt.
        """
        spot = _move(self.whole, point)
        if self.settled and self.strays < 2:
            return spot, True
        close = self._nearest(point, NEAREST)
        moved = [i for i in close if _astray(self.astray[i])]
        if self.settled and not any(self._in_company(i) for i in moved):
            return spot, True
        far = {i: _square(self.same[i][0], point) for i in close}
        if close and close[0] not in moved and all(far[i] >= 9 * far[close[0]] for i in moved):
            return spot, True
        moves = [self.astray[i] for i in close]
        if len(moves) > 1 and _alike(moves):
            return _plus(spot, moves[0]), True
        return spot, False

    def _shape_move(self, thing: str) -> tuple[list[Pair], Similarity | None]:
        if thing not in self.shape_moves:
            pairs = _shape_pairs(self.shapes_then[thing], self.shapes_now[thing])
            self.shape_moves[thing] = pairs, fit_move(pairs) if pairs else None
        return self.shape_moves[thing]

    def _with_things(self, point: Spot, on: Iterable[str]) -> tuple[Spot, bool] | None:
        """Along with a thing it was tapped on; None when none of them says where to."""
        spot = _move(self.whole, point)
        for thing in on:
            current, then = self.now(thing), self.old_at.get(thing)
            if current is not None and then is not None:
                here = self.map.nodes[current]
                return _plus(spot, _minus(here, _move(self.whole, then))), True
            shape, shown = self.shapes_then.get(thing), self.shapes_now.get(thing)
            if not shape or shown is None:
                continue
            pairs, own = self._shape_move(thing)
            edge = max(0.5, 0.02 * _spread(shape))
            if thing in self.old.areas and _distance_to([*shape, shape[0]], point) > edge:
                along = _move(own, point) if own else spot
                if _gap(along, spot) > STILL:
                    return along, True
                continue
            if len(shape) == len(shown):
                s, t = min(pairs, key=lambda pair: _square(pair[0], point))
                if own is None or _gap(_move(own, s), t) > TOGETHER:
                    return _plus(spot, _minus(t, _move(self.whole, s))), True
            return (_move(own, point), True) if own else (spot, False)
        return None

    def _loose(self, p: _Point) -> tuple[PlacedPoint, bool] | None:
        """Where a loose point goes, and whether that is beyond doubt."""
        if p.at is None:
            return None
        if self.anew or self.unchanged:
            return PlacedPoint(x=p.at[0], y=p.at[1]), True
        (x, y), sure = self._with_things(p.at, p.on) or self._with_the_map(p.at)
        return PlacedPoint(x=x, y=y), sure

    def _anchored(self, p: _Point) -> PlacedPoint | None:
        if self.anew:
            return None
        if p.node is not None:
            node = self.now(p.node)
            return self._station(node) if node is not None else None
        if p.edge is None:
            return None
        way = self._line_now(p.edge[0], p.edge[1], None)
        if way.spots is None:
            return None
        x, y = _spot_along([(s.x, s.y) for s in way.spots], p.edge[2])
        return PlacedPoint(x=x, y=y)

    # ── the whole overlay ──────────────────────────────────────────────────

    def place(self) -> PlacedOverlay:
        for part in self.parts:
            self._place_part(part)
        pins = []
        for pin in self.annotation.pins:
            drawn = _anchored_point(pin, (pin.x, pin.y))
            spot = self._anchored(drawn)
            if spot is None:
                self._check_pin(drawn)
                loose = self._loose(drawn)
                if loose is None:
                    continue
                spot, sure = loose
                if not sure:
                    self.codes.add("moved")
            self._note_change(drawn, spot)
            pins.append(pin.model_copy(update={"x": spot.x, "y": spot.y}))
        turn = self._place_turn()
        if self.anew:
            self.codes.add("anew")
        order: tuple[LookReason, ...] = ("anew", "gone", "differs", "moved", "unknown")
        code = next((c for c in order if c in self.codes), None)
        return PlacedOverlay(
            state="look" if code else "follows" if self.changed else "as-drawn",
            code=code,
            reason=LOOK_REASON[code] if code else "",
            parts=self.placed,
            pins=pins,
            turn=turn,
            moved=self.whole,
        )

    def _lose(self) -> None:
        if not self.anew:
            self.codes.add("gone" if self.known else "unknown")

    def _check_pin(self, p: _Point) -> None:
        """A note is about the thing it hangs on: without that it needs a look."""
        things = any(self.now(t) is not None or t in self.shapes_now for t in p.on)
        if p.node is not None or p.edge is not None or (p.on and not things):
            self._lose()

    def _place_turn(self) -> PlacedTurn | None:
        if self.turn is None:
            return None
        if isinstance(self.turn, str):
            spot = self._anchored(_Point(at=None, node=self.turn))
            if spot is None:
                self._lose()
            at = self.old_at.get(self.turn)
            if spot is None and at is not None:
                x, y = _move(self.whole, at)
                spot = PlacedPoint(x=x, y=y)
            if spot is None:
                return None
            return PlacedTurn(x=spot.x, y=spot.y, node=spot.node, part=None, point=None)
        where = self.placed_at.get(self.turn)
        if where is None:
            return None
        spot = self.placed[where[0]].points[where[1]]
        return PlacedTurn(x=spot.x, y=spot.y, node=spot.node, part=where[0], point=where[1])

    def _ways(self, part: _Part, spots: Sequence[PlacedPoint | None]) -> list[_Way]:
        points = part.points
        count = len(points) if part.closed else len(points) - 1
        ways: list[_Way] = []
        for i in range(count):
            on = _on_line(points[i], points[(i + 1) % len(points)], part.line, self.old_edges)
            if on is None:
                ways.append(_Way(None, "gone", free=True))
            elif self.anew:
                ways.append(_Way(None, "anew"))
            else:
                start, end, first, last = on
                way = self._line_now(start, end, _around(points, i, spots))
                cut = _cut(way.spots, first, last) if way.spots is not None else None
                ways.append(_Way(cut, way.code))
        return ways

    def _place_part(self, part: _Part) -> None:
        points = part.points
        spots = [self._anchored(p) for p in points]
        ways = self._ways(part, spots)
        unsure: set[int] = set()
        for i, p in enumerate(points):
            if spots[i] is not None:
                continue
            if self.unchanged and (p.node is not None or p.edge is not None):
                self.codes.add("gone")
                unsure.add(i)
            before = ways[i - 1].spots if 0 < i <= len(ways) else None
            after = ways[i].spots if i < len(ways) else None
            spots[i] = before[-1] if before else after[0] if after else None
            loose = self._loose(p) if spots[i] is None else None
            if loose is not None:
                spots[i], sure = loose
                if not sure:
                    self.codes.add("moved")
                    unsure.add(i)
        piece = self._open(part, 0, spots) if points else None
        for i, way in enumerate(ways):
            to = (i + 1) % len(points)
            there = spots[to]
            a, b = points[i].node, points[to].node
            never = part.line and a is not None and b is not None
            never = never and _key(a or "", b or "") not in self.old_edges
            if piece is None or there is None or never:
                self.codes.add("anew" if self.anew else "gone" if never else "unknown")
                piece = self._open(part, to, spots)
                continue
            water = way.free and not self.anew
            doubt = water and (i in unsure or to in unsure)
            follows = way.spots is not None or (water and not doubt)
            leg = PlacedLeg(how="follows" if follows else "drawn", source=i, kind=part.kinds.get(i))
            if not follows and not doubt:
                self.codes.add("anew" if self.anew else way.code if self.known else "unknown")
            for spot in way.spots[1:-1] if way.spots else ():
                piece.points.append(PlacedPoint(x=spot.x, y=spot.y, node=spot.node))
                piece.legs.append(leg.model_copy())
                self.changed = True
            piece.points.append(there.model_copy(update={"source": to}))
            piece.legs.append(leg)
            self._note_place(part, to)
        for p, final in zip(points, spots, strict=True):
            self._note_change(p, final)

    def _open(self, part: _Part, i: int, spots: Sequence[PlacedPoint | None]) -> PlacedPart | None:
        spot = spots[i]
        if spot is None:
            return None
        first = spot.model_copy(update={"source": i})
        piece = PlacedPart(id=part.id, points=[first], legs=[])
        self.placed.append(piece)
        self._note_place(part, i)
        return piece

    def _note_place(self, part: _Part, i: int) -> None:
        where = (len(self.placed) - 1, len(self.placed[-1].points) - 1)
        self.placed_at.setdefault((part.id, i), where)

    def _note_change(self, p: _Point, spot: PlacedPoint | None) -> None:
        if p.at is None:
            self.changed = self.changed or not self.unchanged
        elif spot is not None and _gap(p.at, (spot.x, spot.y)) > SAME:
            self.changed = True


def _link(of: dict[str, list[str]], edges: set[Key], a: str, b: str) -> None:
    if _key(a, b) in edges:
        return
    edges.add(_key(a, b))
    of.setdefault(a, []).append(b)
    of.setdefault(b, []).append(a)


def _minus(p: Spot, q: Spot) -> Spot:
    return (p[0] - q[0], p[1] - q[1])


def _plus(p: Spot, q: Spot) -> Spot:
    return (p[0] + q[0], p[1] + q[1])


def _bend(points: Sequence[Spot], start: Spot, end: Spot) -> list[Spot]:
    """The drawn line with its ends at new places; what lies between moves along evenly."""
    at = _metres_along(points)
    total = at[-1] or 1.0
    first, last = _minus(start, points[0]), _minus(end, points[-1])
    return [
        (
            p[0] + first[0] * (1 - metres / total) + last[0] * metres / total,
            p[1] + first[1] * (1 - metres / total) + last[1] * metres / total,
        )
        for p, metres in zip(points, at, strict=True)
    ]


def _cut(line: list[PlacedPoint], start: float, end: float) -> list[PlacedPoint]:
    """The piece of a line between two shares of its length, also backwards."""
    if start > end:
        return _cut(line, end, start)[::-1]
    spots = [(p.x, p.y) for p in line]
    at = _metres_along(spots)
    total = at[-1]

    def spot(share: float) -> PlacedPoint:
        if share <= 0:
            return line[0]
        if share >= 1:
            return line[-1]
        for p, metres in zip(line, at, strict=True):
            if abs(metres - share * total) <= 1e-6:
                return p
        x, y = _spot_along(spots, share)
        return PlacedPoint(x=x, y=y)

    inside = [
        p
        for p, metres in zip(line, at, strict=True)
        if start * total + 1e-6 < metres < end * total - 1e-6
    ]
    return [spot(start), *inside, spot(end)]


def _on_line(
    a: _Point, b: _Point, line: bool, old: set[Key]
) -> tuple[str, str, float, float] | None:
    """The old line a leg runs along, and from where to where; None for a leg off the line."""
    if a.node is not None and b.node is not None:
        if a.node == b.node or (not line and _key(a.node, b.node) not in old):
            return None
        return a.node, b.node, 0.0, 1.0
    edge = a.edge or b.edge
    if edge is None:
        return None
    start, end = _share(a, edge), _share(b, edge)
    return None if start is None or end is None else (edge[0], edge[1], start, end)


def _share(p: _Point, edge: tuple[str, str, float]) -> float | None:
    if p.node is not None:
        return 0.0 if p.node == edge[0] else 1.0 if p.node == edge[1] else None
    if p.edge is None:
        return None
    if p.edge[:2] == edge[:2]:
        return p.edge[2]
    return 1 - p.edge[2] if (p.edge[1], p.edge[0]) == edge[:2] else None


def _around(
    points: Sequence[_Point], i: int, spots: Sequence[PlacedPoint | None]
) -> list[str] | None:
    """The dive's stations from the last one still there before leg ``i`` to the first after."""
    first, last = i, i + 1
    while first > 0 and spots[first] is None:
        first -= 1
    while last < len(points) - 1 and spots[last] is None:
        last += 1
    run = points[first : last + 1]
    chain = [p.node for p in run if p.node is not None]
    return chain if len(chain) > 1 and len(chain) == len(run) else None
