/**
 * Drawing and correcting an overlay, as pure functions on its `parts`.
 *
 * Open one with `openOverlay`, which gives it parts at the revision of the map in front of you;
 * change it with the functions below, which never touch what they are given; and end with
 * `closeOverlay`, which fills in `route`, `turn`, `path` and `turn_at` for older versions.
 * A point is made from a tap with `spotAt`, or by hand with `stationSpot`.
 */

import {
  distanceToLine,
  fitMove,
  metresAlong,
  moveBy,
  placeOverlay,
  spotAlong,
  type LegKind,
  type MovedPair,
  type OldMap,
  type OverlayPart,
  type OverlayPoint,
  type PlacedOverlay,
  type PlaceMap,
  type Similarity,
} from './overlay.js';
import {
  edgeKey,
  isObjectNode,
  nextNodeId,
  type DiveMapAnnotation,
  type MapEdge,
  type MapEdgeRef,
  type MapNode,
  type MapPoint,
  type SiteMap,
} from './sitemap.js';

type Overlay = DiveMapAnnotation;
type End = 'start' | 'end';

const SAME = 0.01;
/** The most things a point can be on, for the server too. */
const MOST_ON = 8;
/** Going on is preferred to turning back until it is this many times as long. */
const ONWARD = 2;

const gap = (p: MapPoint, q: MapPoint) => Math.hypot(p.x - q.x, p.y - q.y);
const between = (p: MapPoint, q: MapPoint, f: number): MapPoint => ({
  x: p.x + (q.x - p.x) * f,
  y: p.y + (q.y - p.y) * f,
});
function without<T extends object, K extends keyof T>(from: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...from };
  for (const key of keys) delete copy[key];
  return copy;
}
const nodesOf = (map: PlaceMap) => new Map(map.nodes.map((n) => [n.id, n]));
const edgesOf = (map: PlaceMap) => new Set(map.edges.map((e) => edgeKey(e.from, e.to)));

// ── one part, with the kind of every leg spelled out ────────────────────────

/** `kinds[i]` is the kind of the leg from point `i` to the next; a closed part has one more. */
type Strip = { id: string; points: OverlayPoint[]; kinds: (LegKind | null)[]; closed: boolean };

function strip(part: OverlayPart): Strip {
  const closed = !!part.closed && part.points.length > 2;
  const count = Math.max(0, part.points.length - (closed ? 0 : 1));
  const kinds: (LegKind | null)[] = Array.from({ length: count }, () => null);
  for (const leg of part.legs ?? []) if (leg.at < count) kinds[leg.at] = leg.kind;
  return { id: part.id, points: part.points, kinds, closed };
}

function partOf({ id, points, kinds, closed }: Strip): OverlayPart {
  const legs = kinds.flatMap((kind, at) => (kind ? [{ at, kind }] : []));
  return {
    id,
    points,
    ...(legs.length ? { legs } : {}),
    ...(closed && points.length > 2 ? { closed: true } : {}),
  };
}

const partsOf = (overlay: Overlay): OverlayPart[] => overlay.parts ?? [];
const findPart = (overlay: Overlay, id: string) => partsOf(overlay).find((p) => p.id === id);

/**
 * Put a changed part back; one without points goes. `turn` says where a turn at a point of the
 * old part is in the new one, or null when that point is no longer there.
 */
function put(
  overlay: Overlay,
  id: string,
  next: Strip | null,
  turn: (at: number) => number | null = (at) => at,
): Overlay {
  const keep = next?.points.length ? partOf(next) : null;
  const parts = partsOf(overlay).flatMap((p) => (p.id === id ? (keep ?? []) : p));
  const turned = overlay.turned ?? null;
  if (turned?.part !== id) return { ...overlay, parts };
  const at = keep ? turn(turned.point) : null;
  const point = at !== null && keep && at >= 0 && at < keep.points.length ? at : null;
  return { ...overlay, parts, turned: point === null ? null : { part: id, point } };
}

// ── spots ───────────────────────────────────────────────────────────────────

/** A point on a station. */
export function stationSpot(map: PlaceMap, id: string): OverlayPoint | null {
  const node = map.nodes.find((n) => n.id === id);
  return node ? { x: node.x, y: node.y, node: id } : null;
}

function edgeSpot(a: MapPoint & { id: string }, b: MapPoint & { id: string }, at: number) {
  return { ...between(a, b, at), edge: { from: a.id, to: b.id, at } };
}

/** The share of the way from `a` to `b` nearest to `p`. */
function share(a: MapPoint, b: MapPoint, p: MapPoint): number {
  const square = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (!square) return 0;
  const f = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / square;
  return Math.min(1, Math.max(0, f));
}

function inside(points: readonly MapPoint[], p: MapPoint): boolean {
  let within = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = [points[i], points[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      within = !within;
  }
  return within;
}

/**
 * What a tap at `p` means: the nearest station within `reach` metres, else the spot on the
 * nearest line within it, else a loose point that remembers the objects, drawn lines and areas
 * it was put on. With `loose` it is always a loose point.
 */
export function spotAt(
  map: PlaceMap & { nodes: readonly { type?: string }[] },
  p: MapPoint,
  reach: number,
  loose = false,
): OverlayPoint {
  const near = map.nodes
    .map((node) => ({ node, off: gap(node, p) }))
    .filter(({ off }) => off <= reach)
    .sort((a, b) => a.off - b.off);
  if (!loose) {
    if (near.length) return { x: near[0].node.x, y: near[0].node.y, node: near[0].node.id };
    const nodes = nodesOf(map);
    let best: { off: number; spot: OverlayPoint } | null = null;
    for (const edge of map.edges) {
      const [a, b] = [nodes.get(edge.from), nodes.get(edge.to)];
      if (!a || !b) continue;
      const spot = edgeSpot(a, b, share(a, b, p));
      const off = gap(spot, p);
      if (off <= reach && (!best || off < best.off)) best = { off, spot };
    }
    if (best) return best.spot;
  }
  const on = [
    ...near.filter(({ node }) => node.type === 'object').map(({ node }) => node.id),
    ...map.lines.filter((l) => l.points.length && distanceToLine(l.points, p) <= reach),
    ...map.areas.filter((a) => inside(a.points, p)),
  ].map((thing) => (typeof thing === 'string' ? thing : thing.id));
  return { x: p.x, y: p.y, ...(on.length ? { on: on.slice(0, MOST_ON) } : {}) };
}

/** The line a leg runs along, from the first to the second station of it; null off the line. */
function lineOf(edges: ReadonlySet<string>, a: OverlayPoint, b: OverlayPoint): MapEdgeRef | null {
  if (a.node && b.node)
    return a.node !== b.node && edges.has(edgeKey(a.node, b.node))
      ? { from: a.node, to: b.node }
      : null;
  const edge = a.edge ?? b.edge;
  if (!edge || !edges.has(edgeKey(edge.from, edge.to))) return null;
  const on = (p: OverlayPoint) =>
    p.node
      ? p.node === edge.from || p.node === edge.to
      : !!p.edge && edgeKey(p.edge.from, p.edge.to) === edgeKey(edge.from, edge.to);
  return on(a) && on(b) ? { from: edge.from, to: edge.to } : null;
}

/** The point at a share of a leg, on the line when the leg is. */
function alongLeg(map: PlaceMap, a: OverlayPoint, b: OverlayPoint, f: number): OverlayPoint {
  if (f <= 0) return a;
  if (f >= 1) return b;
  const spot = between(a, b, f);
  const line = lineOf(edgesOf(map), a, b);
  const nodes = nodesOf(map);
  const [from, to] = [line && nodes.get(line.from), line && nodes.get(line.to)];
  return from && to ? edgeSpot(from, to, share(from, to, spot)) : spot;
}

// ── the way along the line ──────────────────────────────────────────────────

type Way = { points: OverlayPoint[]; metres: number };

/**
 * The shortest way along the line between two points on it, without the first; null when they
 * are apart. `shut` is a line that may not be taken.
 */
function shortest(
  map: PlaceMap,
  from: OverlayPoint,
  to: OverlayPoint,
  shut: string | null = null,
): Way | null {
  const nodes = nodesOf(map);
  const next = new Map<string, string[]>();
  for (const { from: a, to: b } of map.edges) {
    if (a === b || !nodes.has(a) || !nodes.has(b) || edgeKey(a, b) === shut) continue;
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const ends = (p: OverlayPoint): string[] => (p.node ? [p.node] : [p.edge!.from, p.edge!.to]);
  const allowed = (p: OverlayPoint, id: string) => {
    if (!p.edge) return true;
    return edgeKey(p.edge.from, p.edge.to) !== shut || id === shutPast(p);
  };
  // Off a spot halfway a line whose way back is shut, only the far end is open.
  const shutPast = (p: OverlayPoint) => (p === from ? (onwardEnd ?? '') : '');
  const onwardEnd = shut && from.edge ? from.edge.to : null;

  const metres = new Map<string, number>();
  const via = new Map<string, string>();
  const open = new Set<string>();
  for (const id of ends(from)) {
    if (!nodes.has(id) || !allowed(from, id)) continue;
    metres.set(id, gap(from, nodes.get(id)!));
    open.add(id);
  }
  while (open.size) {
    let at = '';
    for (const id of open) if (!at || metres.get(id)! < metres.get(at)!) at = id;
    open.delete(at);
    for (const id of next.get(at) ?? []) {
      const total = metres.get(at)! + Math.max(SAME, gap(nodes.get(at)!, nodes.get(id)!));
      if (total >= (metres.get(id) ?? Infinity)) continue;
      metres.set(id, total);
      via.set(id, at);
      open.add(id);
    }
  }
  let best: Way | null = null;
  const same = lineOf(edgesOf(map), from, to);
  if (same && edgeKey(same.from, same.to) !== shut) best = { points: [to], metres: gap(from, to) };
  for (const id of ends(to)) {
    if (!metres.has(id)) continue;
    const total = metres.get(id)! + gap(nodes.get(id)!, to);
    if (best && total >= best.metres) continue;
    const points: OverlayPoint[] = [to];
    for (let at: string | undefined = id; at !== undefined; at = via.get(at)) {
      if (at === from.node || at === to.node) continue;
      points.unshift({ x: nodes.get(at)!.x, y: nodes.get(at)!.y, node: at });
    }
    best = { points, metres: total };
  }
  return best;
}

const anchored = (map: PlaceMap, p: OverlayPoint): boolean =>
  p.node
    ? map.nodes.some((n) => n.id === p.node)
    : !!p.edge && edgesOf(map).has(edgeKey(p.edge.from, p.edge.to));

/**
 * The points of the way along the line from `from` to `to`, without `from`; null when one of
 * them is off the line or no line joins them. After `before` the way goes on rather than back
 * over the same line, so that a tap in a loop chooses the side; unless that is a long way round.
 */
export function wayAlong(
  map: PlaceMap,
  from: OverlayPoint,
  to: OverlayPoint,
  before?: OverlayPoint | null,
): OverlayPoint[] | null {
  if (!anchored(map, from) || !anchored(map, to)) return null;
  if (gap(from, to) <= SAME && (from.node ?? '') === (to.node ?? '')) return [];
  const best = shortest(map, from, to);
  const line = before && lineOf(edgesOf(map), before, from);
  if (!best || !line) return best?.points ?? null;
  let start = from;
  if (from.edge) {
    // The end of the line ahead of where the diver came from.
    const nodes = nodesOf(map);
    const [a, b] = [nodes.get(from.edge.from)!, nodes.get(from.edge.to)!];
    const ahead = gap(before, a) < gap(from, a) ? b : a;
    const back = ahead === b ? a : b;
    start = edgeSpot(back, ahead, share(back, ahead, from));
  }
  const onward = shortest(map, start, to, edgeKey(line.from, line.to));
  return onward && onward.metres <= ONWARD * best.metres ? onward.points : best.points;
}

// ── open and close ──────────────────────────────────────────────────────────

/** What a placed overlay looks like as parts of its own on the map it was placed on. */
export function acceptPlaced(
  map: PlaceMap,
  annotation: Overlay,
  placed: PlacedOverlay = placeOverlay(map, annotation),
): Overlay {
  const source = new Map(partsOf(annotation).map((p) => [p.id, p]));
  const edges = edgesOf(map);
  const ids = new Set<string>();
  const parts = placed.parts.map((piece): OverlayPart => {
    const then = source.get(piece.id);
    const points = piece.points.map((p, i): OverlayPoint => {
      if (p.node) return { x: p.x, y: p.y, node: p.node };
      const was = p.source === undefined ? undefined : then?.points[p.source];
      const follows = [piece.legs[i - 1], piece.legs[i]].some((leg) => leg?.how === 'follows');
      if (was?.edge && follows) {
        const spot = onNearestEdge(map, p, [piece.points[i - 1]?.node, piece.points[i + 1]?.node]);
        if (spot) return spot;
      }
      return { x: p.x, y: p.y, ...(was?.on?.length ? { on: was.on } : {}) };
    });
    const last = points.length - 1;
    const closed =
      !!then?.closed && last > 2 && piece.points[last].source === 0 && !ids.has(piece.id);
    let id = piece.id;
    for (let n = 1; ids.has(id); n++) id = String(n);
    ids.add(id);
    return partOf({
      id,
      points: closed ? points.slice(0, -1) : points,
      kinds: piece.legs.map((leg) => leg.kind ?? null),
      closed,
    });
  });
  let turned = null;
  const turn = placed.turn;
  if (turn && turn.part !== null && turn.point !== null) {
    const part = parts[turn.part];
    turned = { part: part.id, point: Math.min(turn.point, part.points.length - 1) };
  } else if (turn) {
    const id = nextPart(parts);
    parts.push({
      id,
      points: [{ x: turn.x, y: turn.y, ...(turn.node ? { node: turn.node } : {}) }],
    });
    turned = { part: id, point: 0 };
  }
  const nodes = nodesOf(map);
  const pins = placed.pins.map((pin) => {
    const { node, edge, ...rest } = pin;
    if (node && nodes.has(node)) return pin;
    if (edge && edges.has(edgeKey(edge.from, edge.to))) return pin;
    const at = node
      ? map.nodes.find((n) => gap(n, pin) <= SAME)
      : edge
        ? onNearestEdge(map, pin, [])
        : null;
    if (at && 'id' in at) return { ...rest, node: at.id };
    return at ? { ...rest, ...at } : rest;
  });
  const rest = without(annotation, 'turned');
  return {
    ...rest,
    revision: map.revision ?? annotation.revision,
    parts,
    pins,
    ...(turned ? { turned } : {}),
  };
}

/** The spot on the line that `p` lies on, on a line of one of the stations beside it first. */
function onNearestEdge(
  map: PlaceMap,
  p: MapPoint,
  beside: (string | undefined)[],
): OverlayPoint | null {
  const nodes = nodesOf(map);
  let found: OverlayPoint | null = null;
  for (const edge of map.edges) {
    const [a, b] = [nodes.get(edge.from), nodes.get(edge.to)];
    if (!a || !b) continue;
    const spot = edgeSpot(a, b, share(a, b, p));
    if (gap(spot, p) > SAME) continue;
    if (beside.includes(edge.from) || beside.includes(edge.to)) return spot;
    found ??= spot;
  }
  return found;
}

/**
 * An overlay to change on the map as it is now. One with parts that is right as it stands comes
 * back as it is; an old one gets parts, and one that needs a look keeps the shape it is shown in.
 */
export function openOverlay(map: PlaceMap, annotation: Overlay, was?: OldMap | null): Overlay {
  const current = !was && annotation.revision >= (map.revision ?? 1);
  if (annotation.parts && current) return annotation;
  return acceptPlaced(map, annotation, placeOverlay(map, annotation, was));
}

/**
 * The overlay to save: `route`, `turn`, `path` and `turn_at` become the nearest an older version
 * can show, which is every whole line that was dived and the longest piece off the line.
 */
export function closeOverlay(map: PlaceMap, overlay: Overlay): Overlay {
  if (!overlay.parts) return overlay;
  const edges = edgesOf(map);
  const { turned: turnPoint, ...rest } = overlay;
  const parts = overlay.parts.filter((p) => p.points.length);
  const turned =
    turnPoint && parts.some((p) => p.id === turnPoint.part && turnPoint.point < p.points.length)
      ? turnPoint
      : null;
  const route: MapEdgeRef[] = [];
  let free: { points: MapPoint[]; metres: number; turn: number | null } | null = null;
  let turn: string | null = null;
  for (const part of parts) {
    const points = part.closed ? [...part.points, part.points[0]] : part.points;
    const mine = turned?.part === part.id ? turned.point : null;
    if (mine !== null)
      turn = points.slice(0, mine + 1).findLast((p) => p.node && edges.size)?.node ?? null;
    const whole = new Set<number>();
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      if (!a.node) continue;
      let j = i + 1;
      while (j < points.length - 1 && !points[j].node && lineOf(edges, a, points[j])) j++;
      const b = points[j];
      if (!b.node || !edges.has(edgeKey(a.node, b.node)) || a.node === b.node) continue;
      if (points.slice(i + 1, j).some((p) => !onLineBetween(p, a.node!, b.node!))) continue;
      route.push({ from: a.node, to: b.node });
      for (let k = i; k < j; k++) whole.add(k);
    }
    for (let i = 0; i < points.length - 1; i++) {
      if (whole.has(i)) continue;
      let j = i;
      while (j < points.length - 1 && !whole.has(j)) j++;
      const run = points.slice(i, j + 1).map(({ x, y }) => ({ x, y }));
      const metres = metresAlong(run)[run.length - 1];
      const at = mine !== null && mine >= i && mine <= j ? mine - i : null;
      if (!free || metres > free.metres) free = { points: run, metres, turn: at };
      i = j;
    }
  }
  if (turn && !route.some((leg) => leg.from === turn || leg.to === turn)) turn = null;
  return {
    ...rest,
    parts,
    ...(turned ? { turned } : {}),
    route,
    turn,
    path: free?.points ?? [],
    turn_at: turn ? null : (free?.turn ?? null),
  };
}

const onLineBetween = (p: OverlayPoint, a: string, b: string) =>
  !!p.edge && edgeKey(p.edge.from, p.edge.to) === edgeKey(a, b);

// ── drawing ─────────────────────────────────────────────────────────────────

const nextPart = (parts: OverlayPart[]): string => {
  let n = parts.length + 1;
  while (parts.some((p) => p.id === String(n))) n++;
  return String(n);
};

/** Start a new part; it becomes the last one. A part of one point is not kept beside it. */
export function newPart(overlay: Overlay, at: OverlayPoint): { overlay: Overlay; id: string } {
  let next = overlay;
  const last = partsOf(overlay).at(-1);
  if (last?.points.length === 1) next = put(overlay, last.id, null);
  const id = nextPart(partsOf(next));
  return { overlay: { ...next, parts: [...partsOf(next), { id, points: [at] }] }, id };
}

export type DrawOptions = {
  /** The part to draw on; the last one when left out. */
  part?: string;
  /** Draw on from the end, or backwards from the start. */
  end?: End;
  /** Off the line: straight to the point, also when a line goes there. */
  free?: boolean;
  kind?: LegKind | null;
};

/**
 * Draw on to a point. Between two points on the line the way runs along the line, with every
 * station it passes as a point of its own; else it goes straight there.
 */
export function drawTo(
  map: PlaceMap,
  overlay: Overlay,
  to: OverlayPoint,
  { part: id, end = 'end', free = false, kind = null }: DrawOptions = {},
): Overlay {
  const part = id ? findPart(overlay, id) : partsOf(overlay).at(-1);
  if (!part) return newPart(overlay, to).overlay;
  const open = opened(strip(part));
  const points = end === 'end' ? open.points : open.points.toReversed();
  const from = points[points.length - 1];
  const before = points[points.length - 2];
  // Back to where the dive went already is a way back, not a way on.
  const back = !!to.node && points.some((p) => p.node === to.node);
  const added = (free ? null : wayAlong(map, from, to, back ? null : before)) ?? [to];
  return joinPoints(overlay, part, open, added, end, kind);
}

/** Draw on over points that are known already, such as a stroke or a piece of a contour. */
export function drawPoints(
  overlay: Overlay,
  added: OverlayPoint[],
  { part: id, end = 'end', kind = null }: DrawOptions = {},
): Overlay {
  if (!added.length) return overlay;
  const part = id ? findPart(overlay, id) : partsOf(overlay).at(-1);
  if (part) return joinPoints(overlay, part, opened(strip(part)), added, end, kind);
  const kinds = added.slice(1).map(() => kind);
  const first = nextPart(partsOf(overlay));
  return {
    ...overlay,
    parts: [...partsOf(overlay), partOf({ id: first, points: added, kinds, closed: false })],
  };
}

function joinPoints(
  overlay: Overlay,
  part: OverlayPart,
  open: Strip,
  added: OverlayPoint[],
  end: End,
  kind: LegKind | null,
): Overlay {
  const kinds = added.map(() => kind);
  if (end === 'end')
    return put(overlay, part.id, {
      ...open,
      points: [...open.points, ...added],
      kinds: [...open.kinds, ...kinds],
    });
  return put(
    overlay,
    part.id,
    { ...open, points: [...added.toReversed(), ...open.points], kinds: [...kinds, ...open.kinds] },
    (at) => at + added.length,
  );
}

/** A round as a piece with two ends, both where it began. */
function opened(part: Strip): Strip {
  if (!part.closed) return part;
  return { ...part, points: [...part.points, part.points[0]], closed: false };
}

/** Close a part: along the line where one goes back to its start, else straight. */
export function closePart(map: PlaceMap, overlay: Overlay, id: string): Overlay {
  const part = findPart(overlay, id);
  if (!part || part.closed || part.points.length < 3) return overlay;
  const [first, last] = [part.points[0], part.points[part.points.length - 1]];
  if (gap(first, last) <= SAME) return overlay;
  const way = wayAlong(map, last, first, part.points[part.points.length - 2]);
  if (way) return drawPoints(overlay, way, { part: id });
  const { points, kinds } = strip(part);
  return put(overlay, id, { id, points, kinds: [...kinds, null], closed: true });
}

/** The dive turned at this point of a part; null takes the turn away. */
export function setTurned(
  overlay: Overlay,
  turned: { part: string; point: number } | null,
): Overlay {
  return { ...overlay, turned };
}

// ── correcting ──────────────────────────────────────────────────────────────

/** A place on the overlay: a share `at` of the leg from point `leg` of a part. */
export type RouteSpot = MapPoint & { part: string; leg: number; at: number; off: number };

/** Every pass of the overlay within `reach` metres of a tap, in the order they were dived. */
export function passesAt(overlay: Overlay, p: MapPoint, reach: number): RouteSpot[] {
  const found: RouteSpot[] = [];
  for (const part of partsOf(overlay)) {
    const points = part.closed ? [...part.points, part.points[0]] : part.points;
    let open: RouteSpot | null = null;
    for (let leg = 0; leg < points.length - 1; leg++) {
      const at = share(points[leg], points[leg + 1], p);
      const spot = between(points[leg], points[leg + 1], at);
      const off = gap(spot, p);
      if (off > reach) open = null;
      else if (!open) found.push((open = { ...spot, part: part.id, leg, at, off }));
      // Two legs that meet here are one pass, unless the diver turned round between them.
      else if (at < 1 && open.at < 1 - 1e-9 && !(at === 0))
        found.push((open = { ...spot, part: part.id, leg, at, off }));
      else if (off < open.off) Object.assign(open, spot, { leg, at, off });
    }
  }
  return found;
}

/**
 * End a part at a place on it, or let it start there; what lies past it goes, and the turn with
 * it when it lay there. Where the dive passed twice, as little as possible goes.
 */
export function shorten(
  map: PlaceMap,
  overlay: Overlay,
  place: { part: string; leg: number; at: number },
  end: End = 'end',
): Overlay {
  const part = findPart(overlay, place.part);
  if (!part) return overlay;
  const { id, points, kinds } = opened(strip(part));
  if (points.length < 2 || place.leg > points.length - 2) return overlay;
  const spot = alongLeg(map, points[place.leg], points[place.leg + 1], place.at);
  const [low, high] = [place.at <= 0, place.at >= 1];
  if (end === 'end') {
    const kept = points.slice(0, place.leg + 1);
    if (!low) kept.push(spot);
    const next = { id, points: kept, kinds: kinds.slice(0, kept.length - 1), closed: false };
    return put(overlay, id, next, (at) => (at <= place.leg || high ? at : null));
  }
  const first = high ? place.leg + 2 : place.leg + 1;
  const next = {
    id,
    points: [spot, ...points.slice(first)],
    kinds: kinds.slice(first - 1),
    closed: false,
  };
  return put(overlay, id, next, (at) => {
    if (low && at === place.leg) return 0;
    if (high && at === place.leg + 1) return 0;
    return at >= first ? at - first + 1 : null;
  });
}

/** The pass a shortening at a tap is about: the last one for the end, the first for the start. */
export function shortenSpot(
  overlay: Overlay,
  p: MapPoint,
  reach: number,
  end: End = 'end',
): RouteSpot | null {
  const passes = passesAt(overlay, p, reach);
  return (end === 'end' ? passes.at(-1) : passes[0]) ?? null;
}

/**
 * Put other points in the place of what lies between two points of a part, those left out;
 * `to` may be one past the last point and `from` -1, for a piece at the end or the start. Where
 * the new points and their neighbours are on the line, the way between them follows it. `moved`
 * is the point that the first of `via` takes the place of: a turn there goes along.
 */
export function replaceBetween(
  map: PlaceMap,
  overlay: Overlay,
  id: string,
  from: number,
  to: number,
  via: OverlayPoint[],
  moved: number | null = via.length === 1 && to - from === 2 ? from + 1 : null,
): Overlay {
  const part = findPart(overlay, id);
  if (!part) return overlay;
  const all = opened(strip(part));
  const { points, kinds } = all;
  if (from < -1 || to > points.length || to <= from) return overlay;
  const middle: OverlayPoint[] = [];
  const legs: (LegKind | null)[] = [];
  const goals = to < points.length ? [...via, points[to]] : via;
  const same = kinds.slice(Math.max(0, from), Math.min(to, kinds.length));
  let at: OverlayPoint | undefined = points[from];
  goals.forEach((goal, n) => {
    const before = middle[middle.length - 2];
    const way = at ? (wayAlong(map, at, goal, before) ?? [goal]) : [goal];
    const kind = (n < via.length ? same[0] : same.at(-1)) ?? null;
    for (const p of way) {
      if (at) legs.push(kind);
      middle.push(p);
      at = p;
    }
  });
  const rest = to < points.length ? points.slice(to + 1) : [];
  const head = points.slice(0, from + 1);
  const next: Strip = {
    id,
    points: [...head, ...middle, ...rest],
    kinds: [...kinds.slice(0, Math.max(0, from)), ...legs, ...kinds.slice(to)],
    closed: false,
  };
  const grown = next.points.length - points.length;
  const replaced = put(overlay, id, next, (point) => {
    if (point <= from) return point;
    if (point >= to) return point + grown;
    return point === moved ? from + 1 + middle.indexOf(via[0]) : null;
  });
  return part.closed ? shutAgain(replaced, id) : replaced;
}

/** A round that was opened to change it, closed again when both its ends are still one place. */
function shutAgain(overlay: Overlay, id: string): Overlay {
  const part = findPart(overlay, id);
  if (!part) return overlay;
  const { points, kinds } = strip(part);
  if (points.length < 4 || gap(points[0], points[points.length - 1]) > SAME) return overlay;
  const last = points.length - 1;
  const next = { id, points: points.slice(0, -1), kinds, closed: true };
  return put(overlay, id, next, (at) => (at === last ? 0 : at));
}

/**
 * Move one point of a part. Put on a station or a line, the way to its neighbours on the line
 * follows the line; put anywhere else it is a bend off the line.
 */
export function movePoint(
  map: PlaceMap,
  overlay: Overlay,
  id: string,
  point: number,
  to: OverlayPoint,
): Overlay {
  const part = findPart(overlay, id);
  if (!part?.points[point]) return overlay;
  if ((to.node || to.edge) && !part.closed)
    return replaceBetween(map, overlay, id, point - 1, point + 1, [to]);
  const next = strip(part);
  return put(overlay, id, { ...next, points: next.points.map((p, i) => (i === point ? to : p)) });
}

/** Add a bend in the leg that starts at point `leg`. */
export function addPoint(overlay: Overlay, id: string, leg: number, at: OverlayPoint): Overlay {
  const part = findPart(overlay, id);
  if (!part) return overlay;
  const next = strip(part);
  if (leg < 0 || leg >= next.kinds.length) return overlay;
  const points = next.points.toSpliced(leg + 1, 0, at);
  const kinds = next.kinds.toSpliced(leg, 0, next.kinds[leg]);
  return put(overlay, id, { ...next, points, kinds }, (i) => (i > leg ? i + 1 : i));
}

/** Take a point out; its neighbours are joined, along a line where one joins them. */
export function removeRoutePoint(overlay: Overlay, id: string, point: number): Overlay {
  const part = findPart(overlay, id);
  if (!part?.points[point]) return overlay;
  const next = strip(part);
  const points = next.points.toSpliced(point, 1);
  const last = !next.closed && point === next.points.length - 1;
  const kinds = next.kinds.toSpliced(last ? point - 1 : point, 1);
  const closed = next.closed && points.length > 2;
  return put(
    overlay,
    id,
    { id, points, kinds: closed ? kinds : kinds.slice(0, points.length - 1), closed },
    (at) => (at === point ? null : at > point ? at - 1 : at),
  );
}

export function removePart(overlay: Overlay, id: string): Overlay {
  return put(overlay, id, null);
}

/** Move a part, or every part, by metres. It is no longer on the line then: its points are loose. */
export function moveParts(overlay: Overlay, dx: number, dy: number, id?: string): Overlay {
  if (!dx && !dy) return overlay;
  const parts = partsOf(overlay).map((part) =>
    id && part.id !== id
      ? part
      : { ...part, points: part.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) },
  );
  return { ...overlay, parts };
}

/** How legs `from` to `to` (included) of a part went; null is plain swimming. */
export function setLegKind(
  overlay: Overlay,
  id: string,
  from: number,
  to: number,
  kind: LegKind | null,
): Overlay {
  const part = findPart(overlay, id);
  if (!part) return overlay;
  const next = strip(part);
  const kinds = next.kinds.map((k, i) => (i >= from && i <= to ? kind : k));
  return put(overlay, id, { ...next, kinds });
}

// ── shapes ──────────────────────────────────────────────────────────────────

/**
 * The points of a drawn line, contour or edge of an area between the places on it nearest to `a`
 * and `b`. On a round shape the shorter way, or with `other` the way round the other side.
 */
export function followShape(
  shape: { id: string; points: readonly MapPoint[]; closed?: boolean },
  a: MapPoint,
  b: MapPoint,
  other = false,
): OverlayPoint[] {
  const points = shape.closed ? [...shape.points, shape.points[0]] : [...shape.points];
  if (points.length < 2) return [];
  const metres = metresAlong(points);
  const total = metres[metres.length - 1];
  const nearest = (p: MapPoint) => {
    let best = { off: Infinity, at: 0 };
    for (let i = 1; i < points.length; i++) {
      const f = share(points[i - 1], points[i], p);
      const off = gap(between(points[i - 1], points[i], f), p);
      if (off < best.off) best = { off, at: metres[i - 1] + f * (metres[i] - metres[i - 1]) };
    }
    return best.at;
  };
  const [start, end] = [nearest(a), nearest(b)];
  const spot = (at: number) => spotAlong(points, total ? at / total : 0);
  const piece = (from: number, to: number): MapPoint[] => {
    if (from > to) return piece(to, from).reverse();
    const inner = points.filter((_, i) => metres[i] > from + SAME && metres[i] < to - SAME);
    return [spot(from), ...inner, spot(to)];
  };
  let way = piece(start, end);
  if (shape.closed) {
    const across = Math.abs(end - start) > total / 2;
    if (across !== other)
      way =
        start < end
          ? [...piece(start, 0), ...piece(total, end).slice(1)]
          : [...piece(start, total), ...piece(0, end).slice(1)];
  }
  return way
    .filter((p, i) => i === 0 || gap(p, way[i - 1]) > SAME)
    .map(({ x, y }) => ({ x, y, on: [shape.id] }));
}

// ── from another dive, on another map, into the map ─────────────────────────

/** The route of another dive on the same map, to start from; its notes, marks and text stay there. */
export function copyRoute(map: PlaceMap, other: Overlay, was?: OldMap | null): Overlay {
  return { ...openOverlay(map, other, was), pins: [], note: '' };
}

/** What could not be put on the other map: a piece of the route, the turn, or a note. */
export type NotPlaced = { what: 'route' | 'turn' | 'note'; text: string };

/** The position of a drawing point in metres east and north of its origin. */
function onEarth(map: SiteMap, p: MapPoint): MapPoint {
  const rad = (map.north * Math.PI) / 180;
  return {
    x: p.x * Math.cos(rad) - p.y * Math.sin(rad),
    y: -p.x * Math.sin(rad) - p.y * Math.cos(rad),
  };
}

function originMove(from: SiteMap, to: SiteMap): Similarity | null {
  if (!from.origin || !to.origin) return null;
  const metres = 111320;
  const east =
    (from.origin.lon - to.origin.lon) * metres * Math.cos((to.origin.lat * Math.PI) / 180);
  const north = (from.origin.lat - to.origin.lat) * metres;
  const rad = (to.north * Math.PI) / 180;
  const back = (p: MapPoint): MapPoint => ({
    x: p.x * Math.cos(rad) - p.y * Math.sin(rad),
    y: -p.x * Math.sin(rad) - p.y * Math.cos(rad),
  });
  const zero = back({ x: east, y: north });
  const one = onEarth(from, { x: 1, y: 0 });
  const unit = back({ x: one.x + east, y: one.y + north });
  return { a: unit.x - zero.x, b: unit.y - zero.y, dx: zero.x, dy: zero.y };
}

/** The same station on two maps of a site: one of the same name, else of the same id and type. */
function sameStations(from: SiteMap, to: SiteMap): Map<string, MapNode> {
  const named = (map: SiteMap) => {
    const byName = new Map<string, MapNode | null>();
    for (const node of map.nodes) {
      const name = node.label.trim().toLowerCase();
      if (name) byName.set(name, byName.has(name) ? null : node);
    }
    return byName;
  };
  const [theirs, ours] = [named(from), named(to)];
  const ids = new Map(to.nodes.map((n) => [n.id, n]));
  const same = new Map<string, MapNode>();
  for (const node of from.nodes) {
    const name = node.label.trim().toLowerCase();
    const byName = name && theirs.get(name) ? ours.get(name) : null;
    const byId = ids.get(node.id);
    if (byName) same.set(node.id, byName);
    else if (byId && byId.type === node.type && (!name || !byId.label.trim()))
      same.set(node.id, byId);
  }
  return same;
}

/**
 * An overlay on another map of the same site. Stations of the same name come first; the rest
 * goes where the maps say it lies, from those stations or from the positions of both maps, and
 * hangs on a station or line that is within `reach` metres there. What has no place on the other
 * map is left out and named in `missing`.
 */
export function placeOnMap(
  from: SiteMap,
  overlay: Overlay,
  to: SiteMap & { id: string; revision: number },
  reach = 3,
): { overlay: Overlay; missing: NotPlaced[] } {
  const same = sameStations(from, to);
  const pairs: MovedPair[] = [];
  for (const node of from.nodes) {
    const there = same.get(node.id);
    if (there) pairs.push({ from: node, to: there });
  }
  const move = (pairs.length > 1 ? fitMove(pairs) : null) ?? originMove(from, to);
  const missing: NotPlaced[] = [];
  const spot = (p: OverlayPoint): OverlayPoint | null => {
    const there = p.node ? same.get(p.node) : undefined;
    if (there) return { x: there.x, y: there.y, node: there.id };
    if (!move) return null;
    const at = moveBy(move, p);
    return p.node || p.edge ? spotAt(to, at, reach) : at;
  };
  const parts: OverlayPart[] = [];
  let turned: Overlay['turned'] = null;
  const wanted = overlay.turned ?? null;
  for (const part of partsOf(overlay)) {
    const { points, kinds, closed } = strip(part);
    let piece: Strip | null = null;
    let lost = 0;
    const add = (strip: Strip | null) => {
      if (strip) parts.push(partOf(strip));
    };
    points.forEach((p, i) => {
      const at = spot(p);
      if (!at) {
        lost++;
        add(piece);
        piece = null;
        return;
      }
      const kind = kinds[i - 1] ?? null;
      if (piece) {
        // The other map may draw the line between two stations with more of them.
        const from: OverlayPoint = piece.points[piece.points.length - 1];
        const online = (points[i - 1].node || points[i - 1].edge) && (p.node || p.edge);
        const way = (online && wayAlong(to, from, at, piece.points.at(-2))) || [at];
        piece.points = [...piece.points, ...way];
        piece.kinds = [...piece.kinds, ...way.map(() => kind)];
      } else {
        const id = findPartIn(parts, part.id) ? nextPart([...partsOf(overlay), ...parts]) : part.id;
        piece = { id, points: [at], kinds: [], closed: false };
      }
      if (wanted?.part === part.id && wanted.point === i)
        turned = { part: piece.id, point: piece.points.length - 1 };
    });
    if (piece && closed && !lost)
      piece = { ...(piece as Strip), kinds: [...(piece as Strip).kinds, null], closed: true };
    add(piece);
    if (lost)
      missing.push({
        what: 'route',
        text:
          lost === points.length
            ? 'A piece of the route has no place on this map.'
            : `${lost} of the ${points.length} points of a piece of the route have no place on this map.`,
      });
  }
  if (wanted && !turned)
    missing.push({ what: 'turn', text: 'The place where you turned is not on this map.' });
  const pins = overlay.pins.flatMap((pin) => {
    const at = spot(pin);
    if (!at) {
      const text = pin.note.trim();
      missing.push({
        what: 'note',
        text: text
          ? `The note “${text}” has no place on this map.`
          : 'A note has no place on this map.',
      });
      return [];
    }
    return [{ ...without(pin, 'node', 'edge', 'on'), ...at }];
  });
  const rest = without(overlay, 'turned', 'locator');
  return {
    overlay: {
      ...rest,
      map_id: to.id,
      revision: to.revision,
      parts,
      pins,
      ...(turned ? { turned } : {}),
    },
    missing,
  };
}

const findPartIn = (parts: OverlayPart[], id: string) => parts.some((p) => p.id === id);

/**
 * Make the free pieces of a part lines of the map: its loose points become stations, a point
 * halfway a line puts a T in it, and every free leg becomes a line. The overlay comes back lying
 * on them, at the revision the map gets when it is saved; so save the map first.
 */
export function partToMap(
  map: SiteMap & { revision?: number },
  overlay: Overlay,
  id: string,
  style: MapEdge['style'] = 'line',
): { map: SiteMap; overlay: Overlay; stations: string[] } {
  const part = findPart(overlay, id);
  if (!part || part.points.length < 2) return { map, overlay, stations: [] };
  const nodes = [...map.nodes];
  let edges = [...map.edges];
  const stations: string[] = [];
  const station = (p: MapPoint, type: MapNode['type']): string => {
    const near = nodes.find((n) => gap(n, p) <= SAME && !isObjectNode(n));
    if (near) return near.id;
    const node: MapNode = {
      id: nextNodeId({ ...map, nodes }, type === 't' ? 't' : 'n'),
      x: p.x,
      y: p.y,
      type,
      label: '',
      depth: null,
      object_kind: null,
      left: null,
      right: null,
      color: null,
    };
    nodes.push(node);
    stations.push(node.id);
    return node.id;
  };
  const { points, closed } = strip(part);
  const keys = edgesOf(map);
  const ring = closed ? [...points, points[0]] : points;
  const freeLeg = ring.slice(1).map((b, i) => !lineOf(keys, ring[i], b));
  const touches = (i: number) =>
    freeLeg[i] || freeLeg[i - 1] || (closed && i === 0 && freeLeg[freeLeg.length - 1]);
  const became = points.map((p, i): OverlayPoint => {
    if (p.node || !touches(i)) return p;
    const known = nodes.length;
    const at = station(p, p.edge ? 't' : 'station');
    if (p.edge && nodes.length > known) edges = splitEdge(nodes, edges, p, at);
    const node = nodes.find((n) => n.id === at)!;
    return { x: node.x, y: node.y, node: at };
  });
  const round = closed ? [...became, became[0]] : became;
  for (let i = 0; i < freeLeg.length; i++) {
    const [a, b] = [round[i].node, round[i + 1].node];
    if (!freeLeg[i] || !a || !b || a === b) continue;
    if (edges.some((e) => edgeKey(e.from, e.to) === edgeKey(a, b))) continue;
    edges.push({ from: a, to: b, distance: null, azimuth: null, note: '', style });
  }
  const next: SiteMap & { revision?: number } = { ...map, nodes, edges };
  const revision = (map.revision ?? overlay.revision) + 1;
  const drawn = put(overlay, id, { ...strip(part), points: became });
  const was: OldMap = map;
  const placed = placeOverlay({ ...next, revision }, { ...drawn, parts: drawn.parts }, was);
  return { map: next, overlay: acceptPlaced({ ...next, revision }, drawn, placed), stations };
}

/** Put station `id` in the line that `p` lies on; a distance that was measured is shared out. */
function splitEdge(nodes: MapNode[], edges: MapEdge[], p: OverlayPoint, id: string): MapEdge[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const [from, to] = [byId.get(p.edge!.from), byId.get(p.edge!.to)];
  if (!from || !to) return edges;
  // The line may have been split already, by another point of the same part.
  const at = edges.findIndex((e) => {
    const [a, b] = [byId.get(e.from), byId.get(e.to)];
    return (
      a &&
      b &&
      distanceToLine([a, b], p) <= SAME &&
      distanceToLine([from, to], a) <= SAME &&
      distanceToLine([from, to], b) <= SAME
    );
  });
  if (at < 0) return edges;
  const edge = edges[at];
  const [a, b] = [byId.get(edge.from)!, byId.get(edge.to)!];
  const f = share(a, b, p);
  const part = (share: number) =>
    edge.distance === null ? null : Math.round(edge.distance * share * 10) / 10;
  return edges.toSpliced(
    at,
    1,
    { ...edge, to: id, distance: part(f) },
    { ...edge, from: id, distance: part(1 - f), note: '' },
  );
}

// ── for the overlay editor ──────────────────────────────────────────────────

/** Take the legs `from` to `to` (included) out of a part; what lies on both sides stays apart. */
export function removeLegs(overlay: Overlay, id: string, from: number, to: number): Overlay {
  const part = findPart(overlay, id);
  if (!part) return overlay;
  const { points, kinds } = opened(strip(part));
  if (from < 0 || to < from || to > points.length - 2) return overlay;
  const before: Strip = {
    id,
    points: points.slice(0, from + 1),
    kinds: kinds.slice(0, from),
    closed: false,
  };
  const after: Strip = {
    id: nextPart(partsOf(overlay)),
    points: points.slice(to + 1),
    kinds: kinds.slice(to + 1),
    closed: false,
  };
  const pieces = [before, after].filter((p) => p.points.length > 1);
  if (pieces.length === 1) pieces[0] = { ...pieces[0], id };
  const parts = partsOf(overlay).flatMap((p) => (p.id === id ? pieces.map(partOf) : p));
  const { turned, ...rest } = overlay;
  if (turned?.part !== id) return { ...rest, parts, ...(turned ? { turned } : {}) };
  const at = turned.point;
  const kept = pieces.find((p) => {
    const first = p.points[0] === points[0] ? 0 : to + 1;
    return at >= first && at < first + p.points.length;
  });
  if (!kept) return { ...rest, parts };
  const first = kept.points[0] === points[0] ? 0 : to + 1;
  return { ...rest, parts, turned: { part: kept.id, point: at - first } };
}

/**
 * The point of a part at a place along one of its legs: the one that is there, else a new one
 * in the leg, on the line when the leg is.
 */
export function pointAt(
  map: PlaceMap,
  overlay: Overlay,
  { part: id, leg, at }: { part: string; leg: number; at: number },
): { overlay: Overlay; point: number } {
  const part = findPart(overlay, id);
  if (!part) return { overlay, point: 0 };
  const points = part.closed ? [...part.points, part.points[0]] : part.points;
  const [a, b] = [points[leg], points[leg + 1]];
  if (!a || !b) return { overlay, point: Math.max(0, part.points.length - 1) };
  const spot = alongLeg(map, a, b, at);
  if (gap(spot, a) <= SAME || at <= 0) return { overlay, point: leg };
  if (gap(spot, b) <= SAME || at >= 1) return { overlay, point: (leg + 1) % part.points.length };
  return { overlay: addPoint(overlay, id, leg, spot), point: leg + 1 };
}

/** Let go of stations that are not on the map after all: what hung on them lies loose. */
export function freePoints(overlay: Overlay, stations: readonly string[]): Overlay {
  const gone = new Set(stations);
  const loose = <T extends OverlayPoint>(p: T): T => {
    const onNode = !!p.node && gone.has(p.node);
    const onEdge = !!p.edge && (gone.has(p.edge.from) || gone.has(p.edge.to));
    return onNode || onEdge ? (without(p, 'node', 'edge') as T) : p;
  };
  return {
    ...overlay,
    parts: partsOf(overlay).map((part) => ({ ...part, points: part.points.map(loose) })),
    pins: overlay.pins.map(loose),
  };
}

/**
 * The marks and notes in the order they were passed: along the route, then in the order they
 * were placed. A mark far from the route keeps its place behind the one placed before it.
 */
export function orderMarks(overlay: Overlay, reach: number): Overlay {
  const lengths = new Map<string, number>();
  let total = 0;
  for (const part of partsOf(overlay)) {
    lengths.set(part.id, total);
    const points = part.closed ? [...part.points, part.points[0]] : part.points;
    if (points.length) total += metresAlong(points).at(-1)!;
  }
  let last = 0;
  const keyed = overlay.pins.map((pin, order) => {
    const pass = passesAt(overlay, pin, reach).reduce<RouteSpot | null>(
      (best, spot) => (!best || spot.off < best.off - SAME ? spot : best),
      null,
    );
    if (pass) {
      const part = findPart(overlay, pass.part)!;
      const points = part.closed ? [...part.points, part.points[0]] : part.points;
      const along = metresAlong(points);
      last =
        lengths.get(pass.part)! +
        along[pass.leg] +
        pass.at * (along[pass.leg + 1] - along[pass.leg]);
    }
    return { pin, at: last, order };
  });
  keyed.sort((a, b) => a.at - b.at || a.order - b.order);
  if (keyed.every((k, i) => k.order === i)) return overlay;
  return { ...overlay, pins: keyed.map((k) => k.pin) };
}

/** Whether the leg from `a` to `b` runs along one line of the map, whatever else leads there. */
export function runsAlong(map: PlaceMap, a: OverlayPoint, b: OverlayPoint): boolean {
  return !!lineOf(edgesOf(map), a, b);
}
