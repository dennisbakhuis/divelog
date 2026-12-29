/**
 * Where an overlay lies on its map as the map is now.
 *
 * An overlay (what one dive did) keeps for every point the place where it was drawn and what it
 * hangs on: a station, a spot on the line between two stations, or nothing. `placeOverlay` works
 * out the picture from that and the map of now, each time it is shown; the dive is not rewritten.
 * The server has the same rules in `services/overlay_place.py`, and both run the cases of
 * `schema/cases/overlay-placement.json`: a change here is a change there.
 *
 * The rule under all rules: a line that is not surely the one that was dived keeps the shape as
 * drawn. A wrong route is worse than an old one.
 */

import type { DiveMapAnnotation, DiveMapPin, MapPoint } from './sitemap.js';

/** A spot on the line between two stations; `at` runs from 0 at `from` to 1 at `to`. */
export type OverlayEdge = { from: string; to: string; at: number };

/** What a point hangs on; a loose point has at most `on`, the things it was tapped on. */
export type OverlayAnchor = {
  node?: string | null;
  edge?: OverlayEdge | null;
  on?: string[] | null;
};

export type OverlayPoint = MapPoint & OverlayAnchor;

/** How a leg went when it was not plain swimming; one this version does not know is kept. */
export type LegKind = 'scooter' | 'surface' | (string & {});

export type OverlayLeg = { at: number; kind: LegKind };

/** One unbroken piece of what was dived, as drawn, in swim order. */
export type OverlayPart = {
  id: string;
  points: OverlayPoint[];
  legs?: OverlayLeg[] | null;
  closed?: boolean | null;
};

export type OverlayTurn = { part: string; point: number };

/** The `map_id` of an overlay on the locator map of a site without a drawn map. */
export const LOCATOR_MAP = 'locator';

type Placeable = MapPoint & { id: string };
type Shape = { id: string; points: MapPoint[] };

/** The map as it was when the overlay was drawn, or as much of it as placing needs. */
export type OldMap = {
  /** False when that revision could not be found any more. */
  known?: boolean;
  /** How many stations, objects, lines and areas the whole old map had. */
  size?: number;
  renamed?: Record<string, string>;
  nodes: readonly Placeable[];
  edges: readonly { from: string; to: string }[];
  lines: readonly Shape[];
  areas: readonly Shape[];
};

/** The map an overlay is placed on. */
export type PlaceMap = {
  revision?: number;
  renamed_nodes?: Record<string, string>;
  nodes: readonly (Placeable & { type?: string })[];
  edges: readonly { from: string; to: string }[];
  lines: readonly Shape[];
  areas: readonly Shape[];
};

export type PlacedPoint = {
  x: number;
  y: number;
  /** The station of the map of now that the point is on. */
  node?: string;
  /** The point of the overlay's part this is; a station the map put in between has none. */
  source?: number;
};

export type PlacedLeg = {
  /** `follows` the map (or lies free in the water), or keeps its shape as `drawn`. */
  how: 'follows' | 'drawn';
  /** The leg of the overlay's part this is a piece of. */
  source: number;
  kind?: LegKind;
};

/** A piece to draw in one stroke: `legs[i]` runs from `points[i]` to `points[i + 1]`. */
export type PlacedPart = { id: string; points: PlacedPoint[]; legs: PlacedLeg[] };

export type PlacedTurn = MapPoint & {
  node?: string;
  /** Where in `parts` the turn is; null for a turn that is not on the route. */
  part: number | null;
  point: number | null;
};

export type OverlayState = 'as-drawn' | 'follows' | 'look';

/** Why an overlay needs a look. */
export type LookReason = 'anew' | 'gone' | 'differs' | 'unknown';

/** A move, turn and scale: `x' = a*x - b*y + dx`, `y' = b*x + a*y + dy`. */
export type Similarity = { a: number; b: number; dx: number; dy: number };

export type PlacedOverlay = {
  state: OverlayState;
  code: LookReason | null;
  /** Why it needs a look, as a sentence; empty when it does not. */
  reason: string;
  parts: PlacedPart[];
  pins: DiveMapPin[];
  turn: PlacedTurn | null;
  /** How the whole map moved since the overlay was drawn. */
  moved: Similarity;
};

export const LOOK_REASON: Record<LookReason, string> = {
  anew: 'The map was drawn anew. The dive is shown as it was drawn on the old one.',
  gone: 'A part of the line of this dive is not on the map any more. That part is shown as it was drawn.',
  differs: 'The line runs differently now. That part is shown as it was drawn.',
  unknown:
    'A part of this dive was drawn on an older version of the map, and that version is not there any more.',
};

export const STAY: Similarity = { a: 1, b: 0, dx: 0, dy: 0 };

/** A way follows the drawn leg when its length is within this share of it, or these metres. */
export const NEAR_SHARE = 0.15;
export const NEAR_METRES = 5;
/** How far such a way may lie from the drawn leg when the old map is not known. */
const BLIND_SHARE = 0.05;
const BLIND_METRES = 1;
const STILL = 0.05;
const SAME = 0.01;
const SAMPLES = 16;
const FIT_PICKS = 12;
const MAX_STEPS = 5000;
const OBJECTS = ['object', 'platform', 'wreck'];
const NOTHING = { nodes: [], edges: [], lines: [], areas: [] };

export function moveBy(move: Similarity, p: MapPoint): MapPoint {
  return {
    x: move.a * p.x - move.b * p.y + move.dx,
    y: move.b * p.x + move.a * p.y + move.dy,
  };
}

const gap = (p: MapPoint, q: MapPoint) => Math.hypot(p.x - q.x, p.y - q.y);
const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
const between = (p: MapPoint, q: MapPoint, f: number): MapPoint => ({
  x: p.x + (q.x - p.x) * f,
  y: p.y + (q.y - p.y) * f,
});

/** Metres from the start of a line to each of its points. */
export function metresAlong(points: readonly MapPoint[]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i++) out.push(out[i - 1] + gap(points[i - 1], points[i]));
  return out;
}

/** The spot at a share `f` of the length of a line. */
export function spotAlong(points: readonly MapPoint[], f: number): MapPoint {
  const at = metresAlong(points);
  const goal = at[at.length - 1] * f;
  for (let i = 1; i < points.length; i++) {
    const leg = at[i] - at[i - 1];
    if (goal <= at[i] && leg > 0)
      return between(points[i - 1], points[i], (goal - at[i - 1]) / leg);
  }
  const last = points[points.length - 1];
  return { x: last.x, y: last.y };
}

/** Metres from a spot to the nearest place on a line. */
export function distanceToLine(points: readonly MapPoint[], p: MapPoint): number {
  let best = gap(points[0], p);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const square = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const f = square ? ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / square : 0;
    best = Math.min(best, gap(between(a, b, Math.min(1, Math.max(0, f))), p));
  }
  return best;
}

// ── the whole map moved, turned or scaled ───────────────────────────────────

export type MovedPair = { from: MapPoint; to: MapPoint };

function similarityOf(pairs: readonly MovedPair[]): Similarity | null {
  const n = pairs.length;
  let [sx, sy, tx, ty] = [0, 0, 0, 0];
  for (const { from, to } of pairs) {
    sx += from.x / n;
    sy += from.y / n;
    tx += to.x / n;
    ty += to.y / n;
  }
  let [square, real, imaginary] = [0, 0, 0];
  for (const { from, to } of pairs) {
    const [x, y, u, v] = [from.x - sx, from.y - sy, to.x - tx, to.y - ty];
    square += x * x + y * y;
    real += x * u + y * v;
    imaginary += x * v - y * u;
  }
  if (square < 1e-9) return null;
  const a = real / square;
  const b = imaginary / square;
  return { a, b, dx: tx - a * sx + b * sy, dy: ty - b * sx - a * sy };
}

function spread(points: readonly MapPoint[]): number {
  if (!points.length) return 0;
  let [minX, minY, maxX, maxY] = [points[0].x, points[0].y, points[0].x, points[0].y];
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return Math.hypot(maxX - minX, maxY - minY);
}

/**
 * How the whole map moved, from the same stations then and now, or null when no single move
 * explains more than half of them. A few stations that were corrected do not pull it along.
 */
export function fitMove(pairs: readonly MovedPair[]): Similarity | null {
  const n = pairs.length;
  const still = pairs.filter((p) => gap(p.from, p.to) <= STILL).length;
  if (still * 2 >= n) return STAY;
  if (n === 1) return null;
  if (n === 2) {
    const before = gap(pairs[0].from, pairs[1].from);
    const after = gap(pairs[0].to, pairs[1].to);
    return Math.abs(after - before) <= 0.01 * before ? similarityOf(pairs) : null;
  }
  const near = Math.max(0.5, 0.02 * spread(pairs.map((p) => p.to)));
  const agree = (move: Similarity) => pairs.filter((p) => gap(moveBy(move, p.from), p.to) <= near);
  const picks = Math.min(n, FIT_PICKS);
  const pick = (i: number) => pairs[Math.floor((i * n) / picks)];
  let best: MovedPair[] = [];
  for (let i = 0; i < picks; i++) {
    for (let j = i + 1; j < picks; j++) {
      const move = similarityOf([pick(i), pick(j)]);
      const found = move ? agree(move) : [];
      if (found.length > best.length) best = found;
    }
  }
  if (best.length < 3 || best.length * 2 <= n) return null;
  let move = similarityOf(best);
  for (let round = 0; round < 2 && move; round++) {
    const again = agree(move);
    if (again.length < 3) break;
    move = similarityOf(again);
  }
  return move && Math.hypot(move.a, move.b) > 0.01 ? move : null;
}

// ── an old overlay as parts ─────────────────────────────────────────────────

/** A point whose place may not be known: a station of an old overlay on a map that is gone. */
type Drawn = OverlayAnchor & { x: number | null; y: number | null };
type DrawnPart = {
  id: string;
  points: Drawn[];
  legs: OverlayLeg[];
  closed: boolean;
  /** From an old overlay's `route`: every leg runs along the line. */
  line: boolean;
};
type DrawnTurn = OverlayTurn | { node: string };

function drawnParts(
  annotation: DiveMapAnnotation,
  stations: ReadonlyMap<string, MapPoint>,
): { parts: DrawnPart[]; turn: DrawnTurn | null } {
  if (annotation.parts) {
    const parts = annotation.parts.map((part) => ({
      id: part.id,
      points: part.points,
      legs: part.legs ?? [],
      closed: !!part.closed && part.points.length > 2,
      line: false,
    }));
    return { parts, turn: annotation.turned ?? null };
  }
  const parts: DrawnPart[] = [];
  let turn: DrawnTurn | null = annotation.turn ? { node: annotation.turn } : null;
  const station = (id: string): Drawn => {
    const at = stations.get(id);
    return { node: id, x: at?.x ?? null, y: at?.y ?? null };
  };
  let turned = false;
  let end: string | null = null;
  for (const leg of annotation.route ?? []) {
    if (leg.from !== end) {
      const id = `r${parts.length + 1}`;
      parts.push({ id, points: [station(leg.from)], legs: [], closed: false, line: true });
    }
    const part = parts[parts.length - 1];
    part.points.push(station(leg.to));
    end = leg.to;
    if (!turned && leg.to === annotation.turn) {
      turned = true;
      turn = { part: part.id, point: part.points.length - 1 };
    }
  }
  const track = (annotation.path ?? []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (track.length) {
    parts.push({ id: 'path', points: track, legs: [], closed: false, line: false });
    const at = annotation.turn_at ?? null;
    if (!turn && at !== null && at < track.length) turn = { part: 'path', point: at };
  }
  return { parts, turn };
}

// ── placing ─────────────────────────────────────────────────────────────────

type Line = PlacedPoint[];
type Search = { way: Line | null; code: LookReason };
type OnLine = { from: string; to: string; start: number; end: number };

/**
 * An overlay on the map as it is now. `was` is the map as it was at the overlay's revision; leave
 * it out when nothing changed since. Without it on a map that did change, only what is beyond
 * doubt follows.
 */
export function placeOverlay(
  map: PlaceMap,
  annotation: DiveMapAnnotation,
  was?: OldMap | null,
): PlacedOverlay {
  const unchanged = !was && annotation.revision >= (map.revision ?? 1);
  const old: OldMap = was ?? (unchanged ? map : { known: false, ...NOTHING });
  const known = old.known !== false;
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const renamed: Record<string, string> = { ...map.renamed_nodes, ...old.renamed };

  function now(id: string): string | null {
    const seen = new Set<string>();
    let at = id;
    while (!nodes.has(at)) {
      if (seen.has(at) || !Object.hasOwn(renamed, at)) return null;
      seen.add(at);
      at = renamed[at];
    }
    return at;
  }
  const station = (id: string): PlacedPoint => {
    const { x, y } = nodes.get(id)!;
    return { x, y, node: id };
  };

  const link = (of: Map<string, string[]>, a: string, b: string) => {
    const list = of.get(a);
    if (list) list.push(b);
    else of.set(a, [b]);
  };
  const next = new Map<string, string[]>();
  const edges = new Set<string>();
  for (const { from, to } of map.edges) {
    if (from === to || edges.has(key(from, to)) || !nodes.has(from) || !nodes.has(to)) continue;
    edges.add(key(from, to));
    link(next, from, to);
    link(next, to, from);
  }
  const joined = (a: string | null, b: string | null) => !!a && !!b && edges.has(key(a, b));

  // The map as it was; without it, as much as the overlay itself tells.
  const oldAt = new Map<string, MapPoint>(known ? old.nodes.map((n) => [n.id, n]) : []);
  const { parts: source, turn } = drawnParts(annotation, oldAt);
  const oldNext = new Map<string, string[]>();
  const oldEdges = new Set<string>();
  const oldEdge = (a: string, b: string) => {
    if (a === b || oldEdges.has(key(a, b))) return;
    oldEdges.add(key(a, b));
    link(oldNext, a, b);
    link(oldNext, b, a);
  };
  const isObject = (id: string | null) => !!id && OBJECTS.includes(nodes.get(id)?.type ?? '');
  for (const part of source) {
    for (const p of part.points) {
      if (p.node && p.x !== null && p.y !== null && !oldAt.has(p.node))
        oldAt.set(p.node, { x: p.x, y: p.y });
    }
    if (known) continue;
    part.points.forEach((p, i) => {
      if (p.edge) oldEdge(p.edge.from, p.edge.to);
      const q = part.points[i + 1] ?? (part.closed ? part.points[0] : undefined);
      if (!p.node || !q?.node) return;
      const [a, b] = [now(p.node), now(q.node)];
      if (part.line || joined(a, b) || !(isObject(a) || isObject(b))) oldEdge(p.node, q.node);
    });
  }
  /** The lines of the old map between stations of now: not dived, unless the dive says so. */
  const oldNow = new Set<string>();
  if (known) {
    for (const e of old.edges) {
      oldEdge(e.from, e.to);
      const [a, b] = [now(e.from), now(e.to)];
      if (a && b) oldNow.add(key(a, b));
    }
  }

  // Did the whole map move, or is it another drawing altogether?
  const { move, anew } = unchanged ? { move: STAY, anew: false } : compare();
  const whole = anew || !move ? STAY : move;

  function compare(): { move: Similarity | null; anew: boolean } {
    const pairs: MovedPair[] = [];
    for (const [id, from] of oldAt) {
      const at = now(id);
      if (at) pairs.push({ from, to: nodes.get(at)! });
    }
    const stations = pairs.length;
    let shared = stations;
    for (const [then, list] of [
      [old.lines, map.lines],
      [old.areas, map.areas],
    ]) {
      const byId = new Map(list.map((s) => [s.id, s]));
      for (const shape of then) {
        const same = byId.get(shape.id);
        if (!same) continue;
        shared++;
        if (stations < 3 && same.points.length === shape.points.length)
          shape.points.forEach((from, i) => pairs.push({ from, to: same.points[i] }));
      }
    }
    const found = fitMove(pairs);
    const frame = pairs.length >= 3 && found !== null;
    const used = new Set<string>();
    for (const part of source) {
      for (const p of part.points) {
        if (p.node) used.add(p.node);
        if (p.edge) used.add(p.edge.from).add(p.edge.to);
      }
    }
    const lost = [...used].filter((id) => !now(id)).length;
    const mostLost = used.size > 0 && lost * 2 > used.size;
    const size = old.size ?? old.nodes.length + old.lines.length + old.areas.length;
    const few = known ? size > 0 && shared * 2 < size && (mostLost || !used.size) : mostLost;
    return { move: found, anew: !frame && (few || (pairs.length >= 3 && scrambled(pairs))) };
  }

  /** Same ids, other places: ids that a new drawing happened to use again. */
  function scrambled(pairs: readonly MovedPair[]): boolean {
    const far = pairs.map((p) => gap(p.from, p.to)).sort((a, b) => a - b);
    if (far[Math.floor(far.length / 2)] <= 0.1 * spread(pairs.map((p) => p.from))) return false;
    let [common, alike] = [0, 0];
    for (const e of old.edges) {
      const [a, b, p, q] = [now(e.from), now(e.to), oldAt.get(e.from), oldAt.get(e.to)];
      if (!a || !b || !p || !q || !joined(a, b)) continue;
      common++;
      const before = gap(p, q);
      const after = gap(nodes.get(a)!, nodes.get(b)!);
      if (Math.abs(after - before) <= Math.max(0.5, NEAR_SHARE * before)) alike++;
    }
    return common < 3 || alike * 2 < common;
  }

  /** The one way over the map of now that is surely the drawn line through `chain`. */
  function search(chain: string[]): Search {
    const a = now(chain[0]);
    const b = now(chain[chain.length - 1]);
    const then = chain.map((id) => oldAt.get(id));
    if (!a || !b || a === b || then.some((p) => !p)) return { way: null, code: 'gone' };
    const drawn = then.map((p) => moveBy(whole, p!));
    const shape = bend(drawn, station(a), station(b));
    const long = metresAlong(shape)[shape.length - 1];
    const slack = Math.max(NEAR_SHARE * long, NEAR_METRES);
    const near = known ? slack : Math.max(BLIND_SHARE * long, BLIND_METRES);
    const found: { off: number; way: Line }[] = [];
    const trail = [a];
    let steps = 0;
    const walk = (at: string, done: number) => {
      if (++steps > MAX_STEPS) return;
      for (const to of next.get(at) ?? []) {
        if (trail.includes(to) || oldNow.has(key(at, to))) continue;
        const spot = nodes.get(to)!;
        const total = done + gap(nodes.get(at)!, spot);
        if (total > long + slack || distanceToLine(shape, spot) > near) continue;
        trail.push(to);
        if (to !== b) walk(to, total);
        else if (total >= long - slack) {
          const way = trail.map(station);
          let off = 0;
          for (let i = 1; i < SAMPLES; i++)
            off = Math.max(off, gap(spotAlong(way, i / SAMPLES), spotAlong(shape, i / SAMPLES)));
          if (off <= near) found.push({ off, way });
        }
        trail.pop();
      }
    };
    walk(a, 0);
    if (steps > MAX_STEPS || !found.length)
      return { way: null, code: next.has(a) && next.has(b) ? 'differs' : 'gone' };
    found.sort((p, q) => p.off - q.off);
    const sure = found.length === 1 || found[1].off >= 2 * found[0].off + 1;
    return { way: sure ? found[0].way : null, code: 'differs' };
  }

  const searched = new Map<string, Search & { shares: Map<string, number> }>();
  function chainWay(chain: string[]) {
    const id = chain.join('|');
    let found = searched.get(id);
    if (!found) {
      const at = metresAlong(chain.map((c) => oldAt.get(c) ?? { x: 0, y: 0 }));
      const total = at[at.length - 1] || 1;
      found = { ...search(chain), shares: new Map(chain.map((c, i) => [c, at[i] / total])) };
      searched.set(id, found);
    }
    return found;
  }

  /** The stations of the old line past a removed one, as far as there is only one way to go. */
  function past(end: string, before: string): string[] | null {
    const more: string[] = [];
    let [prev, at] = [before, end];
    while (!now(at)) {
      const on = (oldNext.get(at) ?? []).filter((id) => id !== prev);
      if (on.length !== 1 || on[0] === before || more.includes(on[0])) return null;
      [prev, at] = [at, on[0]];
      more.push(at);
    }
    return more;
  }

  /** Where the old line between two stations lies now; `round` is the way the dive went there. */
  function lineNow(from: string, to: string, round: string[] | null): Search {
    const [a, b] = [now(from), now(to)];
    if (a && b && joined(a, b)) return { way: [station(a), station(b)], code: 'differs' };
    const tail = past(to, from);
    const head = past(from, to);
    const chain = tail && head ? [...head.reverse(), from, to, ...tail] : round;
    if (!chain || new Set(chain).size !== chain.length) return { way: null, code: 'gone' };
    const { way, code, shares } = chainWay(chain);
    return { way: way && cut(way, shares.get(from)!, shares.get(to)!), code };
  }

  const shapesNow = new Map([...map.lines, ...map.areas].map((s) => [s.id, s]));
  const shapesThen = new Map([...old.lines, ...old.areas].map((s) => [s.id, s]));

  /** How far the thing a loose point was tapped on moved, on top of the whole map. */
  function carried(point: MapPoint, on: readonly string[]): MapPoint {
    for (const id of on) {
      const at = now(id);
      const then = oldAt.get(id);
      if (at && then) {
        const from = moveBy(whole, then);
        return { x: nodes.get(at)!.x - from.x, y: nodes.get(at)!.y - from.y };
      }
      const [shape, same] = [shapesThen.get(id), shapesNow.get(id)];
      if (!shape || !same || same.points.length !== shape.points.length) continue;
      let best = Infinity;
      let shift = { x: 0, y: 0 };
      shape.points.forEach((p, i) => {
        if (gap(p, point) >= best) return;
        best = gap(p, point);
        const from = moveBy(whole, p);
        shift = { x: same.points[i].x - from.x, y: same.points[i].y - from.y };
      });
      return shift;
    }
    return { x: 0, y: 0 };
  }

  function loose(p: Drawn): PlacedPoint | null {
    if (p.x === null || p.y === null) return null;
    const drawn = { x: p.x, y: p.y };
    if (anew || unchanged) return drawn;
    const at = moveBy(whole, drawn);
    const shift = carried(drawn, p.on ?? []);
    return { x: at.x + shift.x, y: at.y + shift.y };
  }

  function anchored(p: Drawn): PlacedPoint | null {
    if (anew) return null;
    if (p.node) {
      const id = now(p.node);
      return id ? station(id) : null;
    }
    if (!p.edge) return null;
    const { way } = lineNow(p.edge.from, p.edge.to, null);
    return way && spotAlong(way, p.edge.at);
  }

  const parts: PlacedPart[] = [];
  const codes = new Set<LookReason>();
  const placedAt = new Map<string, { part: number; point: number }>();
  let changed = false;

  for (const part of source) {
    const { points } = part;
    const count = part.closed ? points.length : points.length - 1;
    const kinds = new Map(part.legs.map((leg) => [leg.at, leg.kind]));
    const spots = points.map(anchored);
    const ways: (Search & { free: boolean })[] = [];
    for (let i = 0; i < count; i++) {
      const on = onLine(points[i], points[(i + 1) % points.length], part.line, oldEdges);
      if (!on) ways.push({ way: null, code: 'gone', free: true });
      else if (anew) ways.push({ way: null, code: 'anew', free: false });
      else {
        const { way, code } = lineNow(on.from, on.to, around(points, i, spots));
        ways.push({ way: way && cut(way, on.start, on.end), code, free: false });
      }
    }
    // A removed station lies where the line that was found has it, else where it was drawn.
    points.forEach((p, i) => {
      if (spots[i]) return;
      const before = ways[i - 1]?.way;
      const found = before?.[before.length - 1] ?? ways[i]?.way?.[0] ?? loose(p);
      spots[i] = found && { ...found };
    });

    const note = (i: number) => {
      const at = { part: parts.length - 1, point: parts[parts.length - 1].points.length - 1 };
      if (!placedAt.has(`${part.id}|${i}`)) placedAt.set(`${part.id}|${i}`, at);
    };
    const open = (i: number): PlacedPart | null => {
      const spot = spots[i];
      if (!spot) return null;
      const piece: PlacedPart = { id: part.id, points: [{ ...spot, source: i }], legs: [] };
      parts.push(piece);
      note(i);
      return piece;
    };
    let piece = points.length ? open(0) : null;
    for (let i = 0; i < count; i++) {
      const to = (i + 1) % points.length;
      const { way, code, free } = ways[i];
      const there = spots[to];
      const never = part.line && !oldEdges.has(key(points[i].node!, points[to].node!));
      if (!piece || !there || never) {
        codes.add(anew ? 'anew' : never ? 'gone' : 'unknown');
        piece = open(to);
        continue;
      }
      const leg: PlacedLeg = { how: way || (free && !anew) ? 'follows' : 'drawn', source: i };
      const kind = kinds.get(i);
      if (kind) leg.kind = kind;
      if (leg.how === 'drawn') codes.add(anew ? 'anew' : known ? code : 'unknown');
      for (const spot of way?.slice(1, -1) ?? []) {
        piece.points.push({ ...spot });
        piece.legs.push({ ...leg });
        changed = true;
      }
      piece.points.push({ ...there, source: to });
      piece.legs.push(leg);
      note(to);
    }
    points.forEach((p, i) => {
      const spot = spots[i];
      if (p.x === null || p.y === null) changed ||= !unchanged;
      else if (spot && gap(spot, { x: p.x, y: p.y }) > SAME) changed = true;
    });
  }

  const pins = (annotation.pins ?? []).map((pin) => {
    const spot = anchored(pin) ?? loose(pin)!;
    if (gap(spot, pin) > SAME) changed = true;
    return { ...pin, x: spot.x, y: spot.y };
  });

  let turned: PlacedTurn | null = null;
  if (turn && 'node' in turn) {
    const at = oldAt.get(turn.node);
    const spot = anchored({ node: turn.node, x: null, y: null }) ?? (at && moveBy(whole, at));
    if (spot) turned = { ...spot, part: null, point: null };
  } else if (turn) {
    const at = placedAt.get(`${turn.part}|${turn.point}`);
    if (at) {
      const { x, y, node } = parts[at.part].points[at.point];
      turned = { x, y, ...(node ? { node } : {}), ...at };
    }
  }

  if (anew) codes.add('anew');
  const code = (['anew', 'gone', 'differs', 'unknown'] as const).find((c) => codes.has(c)) ?? null;
  return {
    state: code ? 'look' : changed ? 'follows' : 'as-drawn',
    code,
    reason: code ? LOOK_REASON[code] : '',
    parts,
    pins,
    turn: turned,
    moved: whole,
  };
}

/** The drawn line with its ends at new places; what lies between moves along evenly. */
function bend(points: MapPoint[], start: MapPoint, end: MapPoint): MapPoint[] {
  const at = metresAlong(points);
  const total = at[at.length - 1] || 1;
  const first = points[0];
  const last = points[points.length - 1];
  return points.map((p, i) => {
    const f = at[i] / total;
    return {
      x: p.x + (start.x - first.x) * (1 - f) + (end.x - last.x) * f,
      y: p.y + (start.y - first.y) * (1 - f) + (end.y - last.y) * f,
    };
  });
}

/** The piece of a line between two shares of its length, also backwards. */
function cut(line: Line, start: number, end: number): Line {
  if (start > end) return cut(line, end, start).reverse();
  const at = metresAlong(line);
  const total = at[at.length - 1];
  const spot = (f: number): PlacedPoint => {
    if (f <= 0) return line[0];
    if (f >= 1) return line[line.length - 1];
    return line.find((_, i) => Math.abs(at[i] - f * total) <= 1e-6) ?? spotAlong(line, f);
  };
  const inside = line.filter((_, i) => at[i] > start * total + 1e-6 && at[i] < end * total - 1e-6);
  return [spot(start), ...inside, spot(end)];
}

/** The old line a leg runs along, and from where to where; null for a leg off the line. */
function onLine(a: Drawn, b: Drawn, line: boolean, old: ReadonlySet<string>): OnLine | null {
  if (a.node && b.node) {
    if (a.node === b.node || (!line && !old.has(key(a.node, b.node)))) return null;
    return { from: a.node, to: b.node, start: 0, end: 1 };
  }
  const edge = a.edge ?? b.edge;
  if (!edge) return null;
  const share = (p: Drawn): number | null => {
    if (p.node) return p.node === edge.from ? 0 : p.node === edge.to ? 1 : null;
    if (!p.edge) return null;
    if (p.edge.from === edge.from && p.edge.to === edge.to) return p.edge.at;
    return p.edge.from === edge.to && p.edge.to === edge.from ? 1 - p.edge.at : null;
  };
  const [start, end] = [share(a), share(b)];
  return start === null || end === null ? null : { from: edge.from, to: edge.to, start, end };
}

/** The stations of the dive from the last one still there before leg `i` to the first after it. */
function around(
  points: readonly Drawn[],
  i: number,
  spots: readonly (PlacedPoint | null)[],
): string[] | null {
  let first = i;
  let last = i + 1;
  while (first > 0 && !spots[first]) first--;
  while (last < points.length - 1 && !spots[last]) last++;
  const chain = points.slice(first, last + 1).flatMap((p) => p.node ?? []);
  return chain.length > 1 && chain.length === last + 1 - first ? chain : null;
}
