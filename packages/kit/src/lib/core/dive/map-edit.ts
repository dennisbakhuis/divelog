/**
 * What the map editor does to a drawing, apart from its screens: turning and moving things,
 * putting stations in a line and taking them out, copying, scaling. Every function gives a new
 * map and leaves the one it got alone; one that has nothing to do gives back the same map.
 */
import { simplify } from '../map/thumb.js';
import {
  addLine,
  drawnLength,
  edgeLength,
  extentOf,
  findNode,
  isObjectNode,
  lineLength,
  nextNodeId,
  removeArea,
  removeLine,
  removeNode,
  toLatLon,
  updateArea,
  updateLine,
  type LineKind,
  type MapArea,
  type MapEdge,
  type MapEdgeRef,
  type MapLine,
  type MapNode,
  type MapPoint,
  type SiteMap,
} from './sitemap.js';

/** The farthest a point may lie from the middle of the map; the server has the same limit. */
const LIMIT = 1_000_000;
/** The most points a line and an area can hold. */
const MOST_POINTS = { line: 1000, area: 500 } as const;

const cm = (value: number) => Math.round(value * 100) / 100 + 0;
const at = (p: MapPoint): MapPoint => ({ x: cm(p.x), y: cm(p.y) });
const whole = (degrees: number) => {
  const turned = ((degrees % 360) + 360) % 360;
  return cm(turned) % 360;
};
const between = (a: MapPoint, b: MapPoint, share: number): MapPoint => ({
  x: a.x + (b.x - a.x) * share,
  y: a.y + (b.y - a.y) * share,
});
const apart = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** A copy without these fields. */
function without<T extends object>(item: T, ...fields: string[]): T {
  return Object.fromEntries(Object.entries(item).filter(([key]) => !fields.includes(key))) as T;
}

export type ShapeKind = 'line' | 'area';

function shapeOf(map: SiteMap, kind: ShapeKind, id: string): MapLine | MapArea | undefined {
  return kind === 'line' ? map.lines.find((l) => l.id === id) : map.areas.find((a) => a.id === id);
}

function isClosed(kind: ShapeKind, shape: MapLine | MapArea): boolean {
  return kind === 'area' || (shape as MapLine).closed;
}

function withPoints(
  map: SiteMap,
  kind: ShapeKind,
  id: string,
  points: MapPoint[],
  ties?: (string | null)[],
): SiteMap {
  if (kind === 'area') return updateArea(map, id, { points });
  return {
    ...map,
    lines: map.lines.map((line) => (line.id === id ? tied({ ...line, points }, ties) : line)),
  };
}

/** A line with these ties, and without the field when no point is tied. */
function tied(line: MapLine, ties: (string | null)[] | undefined): MapLine {
  const rest = without(line, 'on');
  return ties?.some((id) => id !== null) ? { ...rest, on: ties } : rest;
}

const tiesOf = (line: MapLine): (string | null)[] =>
  line.points.map((_, i) => line.on?.[i] ?? null);

// ── Objects and names ────────────────────────────────────────────────────────

/** Turn an object to `degrees` clockwise on the drawing; null puts its sign upright again. */
export function turnObject(map: SiteMap, id: string, degrees: number | null): SiteMap {
  return setOnNode(map, id, 'turn', degrees === null ? null : whole(degrees));
}

/** Give an object its longest side in metres; null draws it as large as any sign. */
export function sizeObject(map: SiteMap, id: string, metres: number | null): SiteMap {
  if (metres !== null && !(metres > 0 && metres <= LIMIT)) return map;
  return setOnNode(map, id, 'size', metres === null ? null : cm(metres) || 0.01);
}

function setOnNode(map: SiteMap, id: string, field: 'turn' | 'size', value: number | null) {
  const node = findNode(map, id);
  if (!node || !isObjectNode(node)) return map;
  const rest = without(node, field);
  const next = value === null ? rest : { ...rest, [field]: value };
  return { ...map, nodes: map.nodes.map((n) => (n.id === id ? next : n)) };
}

/** Where the handle of an object is, at the end of its longest side; `least` metres long. */
export function objectHandle(node: MapNode, least: number): MapPoint {
  const half = Math.max(node.size ?? 0, least) / 2;
  const angle = ((node.turn ?? 0) * Math.PI) / 180;
  return { x: node.x + half * Math.cos(angle), y: node.y + half * Math.sin(angle) };
}

/** How far the reach of a handle must differ from where the drag began before it sizes. */
const SIZING = 0.15;

/**
 * Turn and size an object by its handle: the end of its longest side goes to `to`. Given `from`,
 * where the drag began, it only turns until the reach differs enough to be meant as a size.
 */
export function dragHandle(map: SiteMap, id: string, to: MapPoint, from?: MapPoint): SiteMap {
  const node = findNode(map, id);
  if (!node) return map;
  const reach = apart(node, to);
  if (reach < 0.005) return map;
  const degrees = (Math.atan2(to.y - node.y, to.x - node.x) * 180) / Math.PI;
  const turned = turnObject(map, id, Math.round(degrees));
  const began = from ? apart(node, from) : 0;
  if (began && Math.abs(reach / began - 1) < SIZING) return turned;
  return sizeObject(turned, id, Math.round(reach * 20) / 10);
}

/** Something with a name that can be moved. */
export type Named = { kind: 'node' | ShapeKind; id: string };

/** Put a name `dx`, `dy` metres from its default place; null puts it back there. */
export function moveLabel(map: SiteMap, thing: Named, by: { dx: number; dy: number } | null) {
  const placed = <T extends { id: string }>(item: T): T => {
    if (item.id !== thing.id) return item;
    const rest = without(item, 'label_dx', 'label_dy');
    return by ? { ...rest, label_dx: cm(by.dx), label_dy: cm(by.dy) } : rest;
  };
  if (thing.kind === 'node') return { ...map, nodes: map.nodes.map(placed) };
  if (thing.kind === 'line') return { ...map, lines: map.lines.map(placed) };
  return { ...map, areas: map.areas.map(placed) };
}

/** Where a name hangs from: the node, the middle of a line or area, the start of a depth band. */
export function labelAnchor(map: SiteMap, thing: Named): MapPoint | null {
  if (thing.kind === 'node') {
    const node = findNode(map, thing.id);
    return node ? { x: node.x, y: node.y } : null;
  }
  const shape = shapeOf(map, thing.kind, thing.id);
  if (!shape?.points.length) return null;
  if (thing.kind === 'line') {
    const leg = Math.floor((shape.points.length - 1) / 2);
    return between(shape.points[leg], shape.points[leg + 1] ?? shape.points[leg], 0.5);
  }
  return shape.kind === 'depth' ? { ...shape.points[0] } : middleOf(shape.points);
}

function middleOf(points: readonly MapPoint[]): MapPoint {
  const n = points.length || 1;
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / n,
    y: points.reduce((sum, p) => sum + p.y, 0) / n,
  };
}

/**
 * Another one like this object beside it, to the right or further on when something is there
 * already. `gap` is how far apart they stand in metres, at least the size of the object.
 */
export function duplicateObject(
  map: SiteMap,
  id: string,
  gap: number,
  copy = nextNodeId(map),
): { map: SiteMap; id: string } {
  const node = findNode(map, id);
  if (!node || !isObjectNode(node)) return { map, id: '' };
  const step = Math.max(cm(gap), (node.size ?? 0) * 1.1, 0.1);
  const taken = (x: number) => map.nodes.some((n) => apart(n, { x, y: node.y }) < step * 0.6);
  let x = node.x + step;
  while (taken(x) && x < LIMIT) x += step;
  const twin = { ...node, id: copy, x: cm(x) };
  return { map: { ...map, nodes: [...map.nodes, twin] }, id: copy };
}

// ── Lines that run from object to object ─────────────────────────────────────

/** A tap while drawing a line: a place, and the object or station it was on. */
export type LineTap = MapPoint & { on?: string | null };

/** A line through these taps, tied to the things that were tapped. */
export function addTiedLine(
  map: SiteMap,
  kind: LineKind,
  taps: readonly LineTap[],
  closed = false,
  id?: string,
): { map: SiteMap; id: string } {
  const { points, ties } = landed(map, taps);
  const added = addLine(map, kind, points, closed, id);
  if (!added.id) return added;
  return { map: withPoints(added.map, 'line', added.id, points, ties), id: added.id };
}

/** The places and ties of taps: a tap on something lands in the middle of it. */
function landed(map: SiteMap, taps: readonly LineTap[]) {
  const things = taps.map((tap) => (tap.on ? findNode(map, tap.on) : undefined));
  return {
    points: taps.map((tap, i) => ({ x: things[i]?.x ?? tap.x, y: things[i]?.y ?? tap.y })),
    ties: things.map((thing) => thing?.id ?? null),
  };
}

/** Go on with a finished line from its end, or from its start; a closed line has neither. */
export function extendLine(
  map: SiteMap,
  id: string,
  taps: readonly LineTap[],
  from: 'start' | 'end' = 'end',
): SiteMap {
  const line = map.lines.find((l) => l.id === id);
  if (!line || line.closed || !taps.length) return map;
  if (line.points.length + taps.length > MOST_POINTS.line) return map;
  const { points, ties } = landed(map, taps);
  const old = tiesOf(line);
  return from === 'end'
    ? withPoints(map, 'line', id, [...line.points, ...points], [...old, ...ties])
    : withPoints(
        map,
        'line',
        id,
        [...points.reverse(), ...line.points],
        [...ties.reverse(), ...old],
      );
}

// ── Points of lines and areas ────────────────────────────────────────────────

/** Put a bend in a line or an area, in the leg that starts at point `leg`. */
export function insertPoint(
  map: SiteMap,
  kind: ShapeKind,
  id: string,
  leg: number,
  to: MapPoint,
): SiteMap {
  const shape = shapeOf(map, kind, id);
  if (!shape || shape.points.length >= MOST_POINTS[kind]) return map;
  const legs = shape.points.length - (isClosed(kind, shape) ? 0 : 1);
  if (!Number.isInteger(leg) || leg < 0 || leg >= legs) return map;
  const ties = kind === 'line' ? tiesOf(shape as MapLine) : [];
  return withPoints(
    map,
    kind,
    id,
    shape.points.toSpliced(leg + 1, 0, at(to)),
    ties.toSpliced(leg + 1, 0, null),
  );
}

/** Whether a point can go without the line or area losing its shape. */
export function canRemovePoint(map: SiteMap, kind: ShapeKind, id: string): boolean {
  const shape = shapeOf(map, kind, id);
  return !!shape && shape.points.length > (isClosed(kind, shape) ? 3 : 2);
}

export function removePoint(map: SiteMap, kind: ShapeKind, id: string, index: number): SiteMap {
  const shape = shapeOf(map, kind, id);
  if (!shape?.points[index] || !canRemovePoint(map, kind, id)) return map;
  const ties = kind === 'line' ? tiesOf(shape as MapLine) : [];
  return withPoints(map, kind, id, shape.points.toSpliced(index, 1), ties.toSpliced(index, 1));
}

/**
 * Take several points out at once. A loop that keeps two points becomes an open line; a line or
 * area that keeps too few to be one goes as a whole.
 */
export function removePoints(
  map: SiteMap,
  kind: ShapeKind,
  id: string,
  indexes: readonly number[],
): SiteMap {
  const shape = shapeOf(map, kind, id);
  if (!shape) return map;
  const kept = shape.points.map((_, i) => i).filter((i) => !indexes.includes(i));
  if (kept.length === shape.points.length) return map;
  if (kept.length < (kind === 'area' ? 3 : 2))
    return kind === 'area' ? removeArea(map, id) : removeLine(map, id);
  const ties = kind === 'line' ? tiesOf(shape as MapLine) : [];
  const next = withPoints(
    map,
    kind,
    id,
    kept.map((i) => shape.points[i]),
    kept.map((i) => ties[i] ?? null),
  );
  return kind === 'line' && kept.length < 3 ? updateLine(next, id, { closed: false }) : next;
}

/**
 * A line drawn by hand, in one stroke, as a clean one: the fewest points that keep within
 * `tolerance` metres of it. A stroke that ends where it began is closed.
 */
export function cleanStroke(
  stroke: readonly MapPoint[],
  tolerance: number,
  most: number = MOST_POINTS.area,
): { points: MapPoint[]; closed: boolean } {
  const seen: MapPoint[] = [];
  for (const p of stroke) {
    const last = seen.at(-1);
    if (Number.isFinite(p.x) && Number.isFinite(p.y) && (!last || last.x !== p.x || last.y !== p.y))
      seen.push({ x: p.x, y: p.y });
  }
  if (seen.length < 3) return { points: seen.map(at), closed: false };
  let length = 0;
  for (let i = 1; i < seen.length; i++) length += apart(seen[i - 1], seen[i]);
  const least = Math.max(tolerance, 0.01);
  const closed = apart(seen[0], seen.at(-1)!) <= Math.max(least * 3, length * 0.05);
  // From its far side a ring is two open lines, so its shape is kept all the way round.
  const reduce = (within: number) => {
    if (!closed) return simplify(seen, within);
    const far = seen.reduce(
      (best, p, i) => (apart(p, seen[0]) > apart(seen[best], seen[0]) ? i : best),
      0,
    );
    return [
      ...simplify(seen.slice(0, far + 1), within),
      ...simplify([...seen.slice(far), seen[0]], within).slice(1, -1),
    ];
  };
  let within = least;
  let points = reduce(within);
  while (points.length > most) {
    within *= 1.5;
    points = reduce(within);
  }
  // The pointer rarely lets go exactly where it began; the last bit back is no corner.
  if (closed && points.length > 3 && apart(points.at(-1)!, points[0]) <= least * 3) points.pop();
  return { points: points.map(at), closed: closed && points.length > 2 };
}

// ── Stations in a line ───────────────────────────────────────────────────────

const sameLeg = (e: MapEdgeRef, a: string, b: string) =>
  (e.from === a && e.to === b) || (e.from === b && e.to === a);

/** How far a bearing may be off the drawn line before it no longer describes it. */
const AZIMUTH_TOLERANCE = 5;

/** Whether the bearing of a line, if it has one, agrees with how it is drawn. */
function azimuthFits(map: SiteMap, azimuth: number | null, a: MapPoint, b: MapPoint): boolean {
  if (azimuth === null) return false;
  const drawn = (Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI + map.north;
  return Math.abs(((((azimuth - drawn) % 360) + 540) % 360) - 180) <= AZIMUTH_TOLERANCE;
}

/** The depth halfway or a share along, from two depths; null when one is not known. */
function depthAlong(a: number | null, b: number | null, share: number): number | null {
  return a === null || b === null ? null : Math.round((a + (b - a) * share) * 10) / 10;
}

/**
 * Put a station in a line, `share` (0 to 1) of the way from `edge.from`. A measured length is
 * shared out over both parts, and a bearing stays while it fits the line as drawn. `depth` is a guess from both sides, for the editor to show as
 * one: the station itself gets none, so a guess never ends up in the file as a measurement.
 */
export function splitEdge(
  map: SiteMap,
  edge: MapEdgeRef,
  share: number,
  id = nextNodeId(map),
): { map: SiteMap; id: string; depth: number | null } {
  const index = map.edges.findIndex((e) => sameLeg(e, edge.from, edge.to));
  const old = map.edges[index];
  const a = old && findNode(map, old.from);
  const b = old && findNode(map, old.to);
  if (!a || !b || !(share > 0 && share < 1)) return { map, id: '', depth: null };
  const part = old.from === edge.from ? share : 1 - share;
  const station: MapNode = {
    id,
    ...at(between(a, b, part)),
    type: 'station',
    label: '',
    depth: null,
    object_kind: null,
    left: null,
    right: null,
    color: null,
  };
  const first = old.distance === null ? null : cm(old.distance * part);
  const rest = old.distance === null || first === null ? null : cm(old.distance - first);
  const azimuth = azimuthFits(map, old.azimuth, a, b) ? old.azimuth : null;
  const halves: MapEdge[] = [
    { ...old, azimuth, to: id, distance: first, note: part >= 0.5 ? old.note : '' },
    { ...old, azimuth, from: id, distance: rest, note: part >= 0.5 ? '' : old.note },
  ];
  return {
    map: {
      ...map,
      nodes: [...map.nodes, station],
      edges: map.edges.toSpliced(index, 1, ...halves),
    },
    id,
    depth: depthAlong(a.depth, b.depth, part),
  };
}

/**
 * What the depth of a station without one probably is, from the nearest stations with a depth
 * on both sides of it along the line; null where the line forks, ends or knows no depths.
 */
export function guessDepth(map: SiteMap, id: string): number | null {
  if (findNode(map, id)?.depth !== null) return null;
  const legs = legsOf(map, id);
  if (legs.length !== 2) return null;
  const sides = legs.map((leg) => {
    let before = id;
    let next = leg;
    let metres = 0;
    for (const seen = new Set([id]); ;) {
      const here = next.from === before ? next.to : next.from;
      if (seen.has(here)) return null;
      seen.add(here);
      metres += edgeLength(map, next);
      const depth = findNode(map, here)?.depth ?? null;
      if (depth !== null) return { depth, metres };
      const on = legsOf(map, here).filter((e) => e !== next);
      if (on.length !== 1) return null;
      before = here;
      next = on[0];
    }
  });
  const [a, b] = sides;
  if (!a || !b) return null;
  const all = a.metres + b.metres;
  return depthAlong(a.depth, b.depth, all ? a.metres / all : 0.5);
}

function legsOf(map: SiteMap, id: string): MapEdge[] {
  return map.edges.filter((e) => e.from === id || e.to === id);
}

/**
 * Take a station out. One in the middle of a line joins its neighbours; the end of a line, or
 * a place where more lines meet, goes with its lines. The length of the new part is only a
 * measured one when both old parts were.
 */
export function removeStation(map: SiteMap, id: string): SiteMap {
  const legs = legsOf(map, id);
  const left = removeNode(map, id);
  if (legs.length !== 2) return left;
  const [first, second] = legs;
  const a = first.from === id ? first.to : first.from;
  const b = second.from === id ? second.to : second.from;
  if (a === b || left.edges.some((e) => sameLeg(e, a, b))) return left;
  const forward = first.to === id;
  const joined: MapEdge = {
    from: forward ? a : b,
    to: forward ? b : a,
    distance:
      first.distance === null || second.distance === null
        ? null
        : cm(first.distance + second.distance),
    azimuth: null,
    note: [first.note, second.note].filter(Boolean).join(' · ').slice(0, 120),
    // Part of it has no line in the cave: then the whole of it does not claim one either.
    style: first.style === 'line' ? second.style : first.style,
  };
  const place = Math.min(map.edges.indexOf(first), left.edges.length);
  return { ...left, edges: left.edges.toSpliced(place, 0, joined) };
}

// ── Ids from the server ──────────────────────────────────────────────────────

/** The stations of `sent` that are stored under another id: old id to new. */
export function givenIds(sent: SiteMap, stored: SiteMap): Map<string, string> {
  const pairs = sent.nodes.map((node, i) => [node, stored.nodes[i]] as const);
  const same = pairs.every(([a, b]) => b && a.type === b.type && apart(a, b) < 0.01);
  if (!same || sent.nodes.length !== stored.nodes.length) return new Map();
  return new Map(pairs.filter(([a, b]) => a.id !== b.id).map(([a, b]) => [a.id, b.id]));
}

/** The same drawing with other ids for some of its stations. */
export function withIds(map: SiteMap, ids: ReadonlyMap<string, string>): SiteMap {
  if (!map.nodes.some((n) => ids.has(n.id))) return map;
  const named = (id: string) => ids.get(id) ?? id;
  return {
    ...map,
    nodes: map.nodes.map((n) => ({ ...n, id: named(n.id) })),
    edges: map.edges.map((e) => ({ ...e, from: named(e.from), to: named(e.to) })),
    lines: map.lines.map((l) => (l.on ? { ...l, on: l.on.map((id) => id && named(id)) } : l)),
  };
}

/** A drawing with the ids that are not free any more from the map as it is stored. */
export function withTakenIds(map: SiteMap, stored: SiteMap): SiteMap {
  const retired = [
    ...new Set([...(stored.retired_nodes ?? []), ...(map.retired_nodes ?? [])]),
  ].filter((id) => !findNode(map, id));
  const renamed = stored.renamed_nodes ?? {};
  const asked = JSON.stringify([retired, renamed]);
  if (asked === JSON.stringify([map.retired_nodes ?? [], map.renamed_nodes ?? {}])) return map;
  return {
    ...without(map, 'retired_nodes', 'renamed_nodes'),
    ...(retired.length ? { retired_nodes: retired } : {}),
    ...(Object.keys(renamed).length ? { renamed_nodes: renamed } : {}),
  };
}

// ── Several things at once, and the whole map ────────────────────────────────

/** What is selected together, by id. */
export type Things = {
  nodes?: readonly string[];
  lines?: readonly string[];
  areas?: readonly string[];
};

/** Everything on the map. */
export function allThings(map: SiteMap): Required<Things> {
  return {
    nodes: map.nodes.map((n) => n.id),
    lines: map.lines.map((l) => l.id),
    areas: map.areas.map((a) => a.id),
  };
}

/** What lies wholly inside a box drawn from corner to corner. */
export function thingsInside(map: SiteMap, a: MapPoint, b: MapPoint): Required<Things> {
  const inside = (p: MapPoint) =>
    p.x >= Math.min(a.x, b.x) &&
    p.x <= Math.max(a.x, b.x) &&
    p.y >= Math.min(a.y, b.y) &&
    p.y <= Math.max(a.y, b.y);
  const within = (shapes: readonly { id: string; points: MapPoint[] }[]) =>
    shapes.filter((s) => s.points.length && s.points.every(inside)).map((s) => s.id);
  return {
    nodes: map.nodes.filter(inside).map((n) => n.id),
    lines: within(map.lines),
    areas: within(map.areas),
  };
}

/** The middle of the box around these things, to turn them about; null when there are none. */
export function middleOfThings(map: SiteMap, things: Things): MapPoint | null {
  const points = pointsOf(map, things);
  if (!points.length) return null;
  const { minX, minY, maxX, maxY } = extentOf(points);
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

function pointsOf(map: SiteMap, things: Things): MapPoint[] {
  return [
    ...map.nodes.filter((n) => things.nodes?.includes(n.id)),
    ...map.lines.filter((l) => things.lines?.includes(l.id)).flatMap((l) => l.points),
    ...map.areas.filter((a) => things.areas?.includes(a.id)).flatMap((a) => a.points),
  ];
}

/** A move, a turn about a point (degrees clockwise) and a scale, in the order scale, turn, move. */
export type Change = {
  dx?: number;
  dy?: number;
  turn?: number;
  scale?: number;
  about?: MapPoint;
};

function changer({ dx = 0, dy = 0, turn = 0, scale = 1, about = { x: 0, y: 0 } }: Change) {
  const angle = (turn * Math.PI) / 180;
  const cos = Math.cos(angle) * scale;
  const sin = Math.sin(angle) * scale;
  return {
    turn,
    scale,
    point: (p: MapPoint): MapPoint => ({
      x: about.x + (p.x - about.x) * cos - (p.y - about.y) * sin + dx,
      y: about.y + (p.x - about.x) * sin + (p.y - about.y) * cos + dy,
    }),
    /** A distance on the drawing, such as how far a name was dragged. */
    way: (x: number, y: number) => ({ x: x * cos - y * sin, y: x * sin + y * cos }),
  };
}

const usable = (change: Change) =>
  [change.dx, change.dy, change.turn, change.scale, change.about?.x, change.about?.y].every(
    (n) => n === undefined || Number.isFinite(n),
  ) && (change.scale ?? 1) > 0;

/**
 * Move, turn or scale the things that are selected together. A line that is not selected
 * follows with the points that are tied to a selected object; one that is moved without the
 * object it is tied to comes loose from it.
 */
export function changeThings(map: SiteMap, things: Things, change: Change): SiteMap {
  if (!usable(change)) return map;
  const to = changer(change);
  const nodes = new Set(things.nodes);
  const lines = new Set(things.lines);
  const areas = new Set(things.areas);
  if (pointsOf(map, things).some((p) => beyond(to.point(p)))) return map;
  const label = <T extends { label_dx?: number | null; label_dy?: number | null }>(item: T): T => {
    if (item.label_dx == null && item.label_dy == null) return item;
    const way = to.way(item.label_dx ?? 0, item.label_dy ?? 0);
    return { ...item, label_dx: cm(way.x), label_dy: cm(way.y) };
  };
  return {
    ...map,
    nodes: map.nodes.map((node) => {
      if (!nodes.has(node.id)) return node;
      const next: MapNode = { ...label(node), ...at(to.point(node)) };
      if (to.turn && next.turn != null) next.turn = whole(next.turn + to.turn);
      if (to.scale !== 1 && next.size != null) next.size = cm(next.size * to.scale) || 0.01;
      return next;
    }),
    areas: map.areas.map((area) =>
      areas.has(area.id)
        ? { ...label(area), points: area.points.map((p) => at(to.point(p))) }
        : area,
    ),
    lines: map.lines.map((line) => {
      const ties = tiesOf(line);
      const picked = lines.has(line.id);
      const follows = (i: number) => ties[i] !== null && nodes.has(ties[i]);
      if (!picked && !line.points.some((_, i) => follows(i))) return line;
      const points = line.points.map((p, i) => (picked || follows(i) ? at(to.point(p)) : p));
      if (!picked) return { ...line, points };
      return tied(
        { ...label(line), points },
        ties.map((id, i) => (follows(i) ? id : null)),
      );
    }),
  };
}

const beyond = (p: MapPoint) => Math.abs(p.x) > LIMIT || Math.abs(p.y) > LIMIT;

/**
 * Move, turn or scale the whole map with the picture it is traced from. By default it moves
 * over the ground, to put a map in its right place. With `samePlace` only the drawing changes
 * on the page: its origin and north change along, so every point stays where it is on earth.
 * Measured lengths, bearings and widths are kept as they are.
 */
export function changeMap(map: SiteMap, change: Change, samePlace = false): SiteMap {
  if (!usable(change)) return map;
  const things = allThings(map);
  const to = changer(change);
  if (pointsOf(map, things).some((p) => beyond(to.point(p)))) return map;
  const next = changeThings(map, things, change);
  if (map.underlay) {
    const { dx, dy } = map.underlay;
    const corner = to.point({ x: dx, y: dy });
    const rotation = whole(map.underlay.rotation + to.turn);
    next.underlay = {
      ...map.underlay,
      dx: corner.x,
      dy: corner.y,
      rotation,
      scale: map.underlay.scale * to.scale,
    };
  }
  if (samePlace && to.scale === 1) {
    const north = whole(map.north - to.turn);
    // The old place of what is now the middle of the drawing.
    const shift = to.point({ x: 0, y: 0 });
    const back = changer({ turn: -to.turn }).point({ x: -shift.x, y: -shift.y });
    return { ...next, north, origin: toLatLon(map, back) };
  }
  return next;
}

/** A length that is known, and what it is drawn as. */
export type Measured = { edge: MapEdgeRef } | { line: string } | { from: MapPoint; to: MapPoint };

/** How long something is on the drawing, in metres; 0 when it is not there. */
export function drawnMetres(map: SiteMap, what: Measured): number {
  if ('edge' in what) {
    const edge = map.edges.find((e) => sameLeg(e, what.edge.from, what.edge.to));
    return edge ? drawnLength(map, edge) : 0;
  }
  if ('line' in what) {
    const line = map.lines.find((l) => l.id === what.line);
    return line ? lineLength(line) : 0;
  }
  return apart(what.from, what.to);
}

/**
 * Give the whole map its true size from one length that is known: everything is drawn larger or
 * smaller, and the map counts as drawn to scale. The origin stays where it is.
 */
export function useLengthForMap(map: SiteMap, what: Measured, metres: number): SiteMap {
  const drawn = drawnMetres(map, what);
  if (!(drawn > 0) || !(metres > 0) || !Number.isFinite(metres)) return map;
  const next = changeMap(map, { scale: metres / drawn });
  return next === map ? map : { ...next, to_scale: true };
}
