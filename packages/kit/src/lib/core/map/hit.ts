/**
 * What lies under the pointer on a drawn map: one answer for a tap, a press, the hover light, the
 * menu and the start of a drag. Plain data in, plain data out; the only units are map metres and
 * `k`, the metres in one screen pixel.
 */

import type { DiveMapPin, MapNode, MapPoint, SiteMap } from '../dive/sitemap.js';
import type { Extra, Hit } from './act.js';
import { withinPolygon } from './labels.js';

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** A text as it stands on the screen: its middle in map metres, its size in pixels. */
export type TextBox = {
  of: Hit;
  part: 'name' | 'depth' | 'length';
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees it is turned on the screen. */
  angle: number;
};

type Dot = MapPoint & { id: string; object: boolean; size: number | null; turn: number | null };
type Leg = { of: 'edge' | 'line' | 'area'; id: string; to: string; a: MapPoint; b: MapPoint };
type Shape = {
  id: string;
  closed: boolean;
  points: MapPoint[];
  /** A shore or a contour: the ground itself, not a thing that lies on it. */
  ground?: boolean;
};
type Region = Shape & { box: Box };

/** A map sorted into cells, so a pointer only looks at what is near. */
export type MapIndex = {
  dots: Map<string, Dot>;
  legs: Leg[];
  lines: Map<string, Shape>;
  /** In drawing order: the last one lies on top. */
  areas: Map<string, Region>;
  /** Half the longest side of the largest object. */
  widest: number;
  cell: number;
  dotCells: Map<string, Dot[]>;
  legCells: Map<string, number[]>;
};

export type Scene = {
  index: MapIndex;
  pins: DiveMapPin[];
  extras: Extra[];
  texts: TextBox[];
};

export type HitOptions = {
  /** Metres in one screen pixel. */
  k: number;
  /** Degrees the view is turned. */
  turn?: number;
  pointer: 'touch' | 'mouse';
  /** A placing tool: only what a new point can join, and only close by. */
  join?: boolean;
  selection?: Hit[];
};

const TOUCH = { grab: 12, point: 22, thing: 22, line: 14, join: 14, dot: 44 };
const MOUSE = { grab: 8, point: 8, thing: 10, line: 7, join: 8, dot: 28 };
/** How far from the selected thing a finger still takes it along. */
const HOLD = 28;
const THING_BIAS = 8;
const TEXT_BIAS = 4;
const TEXT_ROOM = 4;
const ROUTE_BIAS = 2;
/** Within so many pixels the order of the table decides. */
const TIE = 2;
/** A line this long has a middle third of its own, where stations reach less far. */
const LONG_LINE = 36;
const STATION_BESIDE_LINE = 10;
/** Half the sign of an object, and the sign of a mark above its tip, in pixels. */
export const SIGN = 13.5;
export const MARK = { up: 15.5, r: 9 };

const CELLS = 64;

/**
 * Sort a map into cells.
 *
 * Parameters
 * ----------
 * map
 *     The map; `areas` in drawing order when another order than the stored one is drawn.
 *
 * Returns
 * -------
 * MapIndex
 *     What `hitsAt` looks in. It holds copies, so it stays valid while the map changes.
 */
export function indexMap(map: SiteMap, areas = map.areas): MapIndex {
  const dots = new Map<string, Dot>();
  let widest = 0;
  for (const node of map.nodes) {
    const { size = null, turn = null } = node as MapNode & {
      size?: number | null;
      turn?: number | null;
    };
    const object = node.type === 'object' || node.type === 'platform' || node.type === 'wreck';
    dots.set(node.id, { id: node.id, x: node.x, y: node.y, object, size, turn });
    if (object && size) widest = Math.max(widest, size / 2);
  }
  const legs: Leg[] = [];
  for (const { from, to } of map.edges) {
    const a = dots.get(from);
    const b = dots.get(to);
    if (a && b) legs.push({ of: 'edge', id: from, to, a, b });
  }
  const lines = new Map<string, Shape>();
  const regions = new Map<string, Region>();
  const addLegs = (of: 'line' | 'area', { id, points, closed }: Shape) => {
    for (let i = 1; i < points.length; i++)
      legs.push({ of, id, to: '', a: points[i - 1], b: points[i] });
    if (closed && points.length > 2)
      legs.push({ of, id, to: '', a: points[points.length - 1], b: points[0] });
  };
  const copy = (points: MapPoint[]) => points.map(({ x, y }) => ({ x, y }));
  for (const line of map.lines) {
    const ground = line.kind === 'shoreline' || line.kind === 'depth';
    const shape = { id: line.id, closed: line.closed, points: copy(line.points), ground };
    lines.set(line.id, shape);
    addLegs('line', shape);
  }
  for (const area of areas) {
    const points = copy(area.points);
    if (!points.length) continue;
    const region = { id: area.id, closed: true, points, box: boxOf(points) };
    regions.set(area.id, region);
    addLegs('area', region);
  }

  const all = boxOf([...dots.values()], [...lines.values(), ...regions.values()]);
  const cell = Math.max(all.maxX - all.minX, all.maxY - all.minY, 1) / CELLS;
  const dotCells = new Map<string, Dot[]>();
  for (const dot of dots.values()) {
    const key = `${Math.floor(dot.x / cell)},${Math.floor(dot.y / cell)}`;
    const there = dotCells.get(key);
    if (there) there.push(dot);
    else dotCells.set(key, [dot]);
  }
  const legCells = new Map<string, number[]>();
  legs.forEach(({ a, b }, i) => {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / cell));
    for (let s = 0; s < steps; s++) {
      const p = between(a, b, s / steps);
      const q = between(a, b, (s + 1) / steps);
      eachCell(boxOf([p, q]), cell, (key) => {
        const there = legCells.get(key);
        if (!there) legCells.set(key, [i]);
        else if (there[there.length - 1] !== i) there.push(i);
      });
    }
  });
  return { dots, legs, lines, areas: regions, widest, cell, dotCells, legCells };
}

function boxOf(points: readonly MapPoint[], shapes: readonly Shape[] = []): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const take = ({ x, y }: MapPoint) => {
    if (x < box.minX) box.minX = x;
    if (y < box.minY) box.minY = y;
    if (x > box.maxX) box.maxX = x;
    if (y > box.maxY) box.maxY = y;
  };
  points.forEach(take);
  for (const shape of shapes) shape.points.forEach(take);
  return box.minX === Infinity ? { minX: 0, minY: 0, maxX: 0, maxY: 0 } : box;
}

function eachCell(box: Box, cell: number, visit: (key: string) => void) {
  for (let x = Math.floor(box.minX / cell); x <= Math.floor(box.maxX / cell); x++)
    for (let y = Math.floor(box.minY / cell); y <= Math.floor(box.maxY / cell); y++)
      visit(`${x},${y}`);
}

function around(p: MapPoint, reach: number): Box {
  return { minX: p.x - reach, minY: p.y - reach, maxX: p.x + reach, maxY: p.y + reach };
}

function dotsNear(index: MapIndex, p: MapPoint, reach: number): Dot[] {
  // More cells than things: looking at every thing is quicker.
  if ((reach / index.cell) * 2 > CELLS / 2) return [...index.dots.values()];
  const found: Dot[] = [];
  eachCell(around(p, reach), index.cell, (key) => {
    const there = index.dotCells.get(key);
    if (there) found.push(...there);
  });
  return found;
}

function legsNear(index: MapIndex, p: MapPoint, reach: number): Leg[] {
  if ((reach / index.cell) * 2 > CELLS / 2) return index.legs;
  const found = new Set<number>();
  eachCell(around(p, reach), index.cell, (key) => {
    index.legCells.get(key)?.forEach((i) => found.add(i));
  });
  return [...found].map((i) => index.legs[i]);
}

function between(a: MapPoint, b: MapPoint, share: number): MapPoint {
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
}

function apart(a: MapPoint, b: MapPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** How far `p` lies from the leg from `a` to `b`, and at which share of it. */
function fromLeg(p: MapPoint, a: MapPoint, b: MapPoint): { d: number; at: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const long = dx * dx + dy * dy;
  const at = long ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / long)) : 0;
  return { d: Math.hypot(p.x - a.x - at * dx, p.y - a.y - at * dy), at };
}

function turned(p: MapPoint, degrees: number): MapPoint {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
}

/** The corners of a text in map metres, with some room around it. */
export function cornersOf({ x, y, w, h, angle }: TextBox, k: number, turn: number): MapPoint[] {
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([sx, sy]) => {
    const half = { x: sx * (w / 2 + TEXT_ROOM) * k, y: sy * (h / 2) * k };
    const p = turned(half, angle - turn);
    return { x: x + p.x, y: y + p.y };
  });
}

/** Whether two hits are the same thing, wherever along it they are. */
export function sameHit(a: Hit, b: Hit): boolean {
  if (a.on === 'edge' && b.on === 'edge')
    return (a.from === b.from && a.to === b.to) || (a.from === b.to && a.to === b.from);
  if (a.on === 'text' && b.on === 'text') return a.part === b.part && sameHit(a.of, b.of);
  if ((a.on === 'point' && b.on === 'point') || (a.on === 'mid' && b.on === 'mid'))
    return a.of === b.of && a.id === b.id && a.index === b.index;
  if (a.on !== b.on) return false;
  return !('id' in a) || !('id' in b) || a.id === b.id;
}

/** Whether one of `hits` is this thing. */
export function hasHit(hits: readonly Hit[], hit: Hit): boolean {
  return hits.some((h) => sameHit(h, hit));
}

/**
 * What the next tap on the same spot takes: the thing under the one that was picked there, and
 * after the last one the first again.
 */
export function nextUnder(act: { hit: Hit; under: Hit[] }, picked: Hit | null | undefined): Hit {
  const all = [act.hit, ...act.under];
  const at = picked ? all.findIndex((h) => sameHit(h, picked)) : -1;
  return at < 0 ? act.hit : all[(at + 1) % all.length];
}

/** The line, area or extra whose points can be taken, for a selected thing. */
function shapeOf(hit: Hit): { of: 'line' | 'area' | 'extra'; id: string } | null {
  if (hit.on === 'line' || hit.on === 'area' || hit.on === 'extra')
    return { of: hit.on, id: hit.id };
  if (hit.on === 'point' || hit.on === 'mid') return { of: hit.of, id: hit.id };
  return null;
}

/** One dot that can be taken: a point of a shape, or the middle of a leg to pull a bend from. */
export type Handle = MapPoint & { hit: Extract<Hit, { on: 'point' | 'mid' }> };

/**
 * The handles there are now: the points of what is selected, and of the extras that always have
 * them. A dot between two points only shows where the leg is long enough to hold it.
 */
export function handlesOf(
  scene: Pick<Scene, 'index' | 'extras'>,
  { k, pointer, selection = [] }: Pick<HitOptions, 'k' | 'pointer' | 'selection'>,
): Handle[] {
  const { dot } = pointer === 'touch' ? TOUCH : MOUSE;
  const handles: Handle[] = [];
  const add = (
    of: 'line' | 'area' | 'extra',
    { id, points, closed }: Shape,
    shown?: number[],
    mids?: number[],
  ) => {
    points.forEach(({ x, y }, index) => {
      if (!shown || shown.includes(index))
        handles.push({ x, y, hit: { on: 'point', of, id, index } });
    });
    const last = closed && points.length > 2 ? points.length : points.length - 1;
    for (let index = 0; index < last; index++) {
      if (mids && !mids.includes(index)) continue;
      const a = points[index];
      const b = points[(index + 1) % points.length];
      if (apart(a, b) >= dot * k)
        handles.push({ ...between(a, b, 0.5), hit: { on: 'mid', of, id, index } });
    }
  };
  const chosen = new Map<string, { of: 'line' | 'area' | 'extra'; id: string }>();
  for (const hit of selection) {
    const shape = shapeOf(hit);
    if (shape) chosen.set(`${shape.of}:${shape.id}`, shape);
  }
  // Several things move as one: only the points that are among them are there.
  const alone = selection.length === 1;
  if (!alone) {
    for (const hit of selection) {
      const spot = hit.on === 'point' && hit.of !== 'extra' ? pointOf(scene, hit) : null;
      if (spot && hit.on === 'point') handles.push({ ...spot, hit });
    }
  }
  for (const { of, id } of chosen.values()) {
    if (of === 'extra' || !alone) continue;
    const shape = of === 'line' ? scene.index.lines.get(id) : scene.index.areas.get(id);
    if (shape) add(of, shape);
  }
  for (const extra of scene.extras) {
    const always = extra.drag === 'at-once' || extra.drag === 'never';
    if (always || chosen.has(`extra:${extra.id}`))
      add('extra', { ...extra, closed: !!extra.closed }, extra.handles, extra.mids ?? []);
  }
  return handles;
}

/** Something within reach. Lower scores win; `order` is the row of the table. */
type Found = { hit: Hit; d: number; score: number; order: number; inside?: boolean };

/** How far beside an object: from the edge of its sign, or of its true size when that is larger. */
function besideObject(dot: Dot, p: MapPoint, k: number): number {
  const far = apart(dot, p);
  const near = Math.max(0, far - SIGN * k);
  const half = (dot.size ?? 0) / 2;
  if (half <= SIGN * k) return near;
  const q = turned({ x: p.x - dot.x, y: p.y - dot.y }, -(dot.turn ?? 0));
  const out = Math.hypot(
    Math.max(0, Math.abs(q.x) - half),
    Math.max(0, Math.abs(q.y) - Math.max(half / 2, SIGN * k)),
  );
  // Inside a large one the things lying on it go first.
  return Math.min(near, out + THING_BIAS * k);
}

function find(scene: Scene, p: MapPoint, options: HitOptions, hold = 0): Found[] {
  const { k, turn = 0, pointer, join = false, selection = [] } = options;
  const { index } = scene;
  const reach = pointer === 'touch' ? TOUCH : MOUSE;
  const found: Found[] = [];
  const add = (hit: Hit, metres: number, most: number, bias: number, order: number) => {
    const d = metres / k;
    if (d <= most) found.push({ hit, d, score: d - bias, order });
  };
  const thing = join ? reach.join : reach.thing;
  const line = join ? reach.join : reach.line;
  const near = (hit: Hit, most: number) => (hold && hasHit(selection, hit) ? hold : most);

  const point = Math.max(join ? reach.join : reach.point, hold);
  for (const handle of handlesOf(scene, options)) {
    const metres = apart(handle, p);
    const outright = !join && metres <= reach.grab * k;
    add(handle.hit, metres, point, outright ? 1000 : THING_BIAS, 1);
  }

  if (!join) {
    const up = turned({ x: 0, y: -MARK.up * k }, -turn);
    for (const pin of scene.pins) {
      const hit: Hit = { on: 'pin', id: pin.id };
      const head = apart({ x: pin.x + up.x, y: pin.y + up.y }, p) - MARK.r * k;
      add(hit, Math.min(apart(pin, p), Math.max(0, head)), near(hit, thing), THING_BIAS, 2);
    }
  }

  const legs = legsNear(index, p, Math.max(line, STATION_BESIDE_LINE) * k);
  const onMiddle = legs.some(({ of, a, b }) => {
    if (of !== 'edge' || apart(a, b) < LONG_LINE * k) return false;
    const { d, at } = fromLeg(p, a, b);
    return at > 1 / 3 && at < 2 / 3 && d < STATION_BESIDE_LINE * k;
  });
  for (const dot of dotsNear(index, p, Math.max(thing, hold) * k + SIGN * k + index.widest)) {
    const hit: Hit = { on: 'node', id: dot.id };
    const metres = dot.object ? besideObject(dot, p, k) : apart(dot, p);
    const most = onMiddle && !dot.object ? Math.min(thing, STATION_BESIDE_LINE) : thing;
    add(hit, metres, near(hit, most), THING_BIAS, 3);
  }

  if (!join) {
    for (const text of scene.texts) {
      const q = turned({ x: (p.x - text.x) / k, y: (p.y - text.y) / k }, turn - text.angle);
      const hit: Hit = { on: 'text', of: text.of, part: text.part };
      const room = hold && hasHit(selection, hit) ? hold / 2 : TEXT_ROOM;
      if (Math.abs(q.x) <= text.w / 2 + room && Math.abs(q.y) <= text.h / 2 + room)
        found.push({ hit, d: 0, score: -TEXT_BIAS, order: 4 });
    }
  }

  for (const extra of scene.extras) {
    let best = { d: Infinity, at: 0 };
    const n = extra.points.length;
    const last = extra.closed && n > 2 ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const leg = fromLeg(p, extra.points[i], extra.points[(i + 1) % n]);
      if (leg.d < best.d) best = { d: leg.d, at: i + leg.at };
    }
    const most = join ? reach.join : (extra.reach?.[pointer] ?? reach.line);
    const hit: Hit = { on: 'extra', id: extra.id, at: best.at };
    if (best.d <= most * k) add(hit, best.d, most, ROUTE_BIAS, 5);
    else if (extra.closed && extra.drag === 'at-once' && withinPolygon(p, extra.points))
      found.push({ hit: { on: 'extra', id: extra.id }, d: 0, score: 0, order: 7, inside: true });
  }

  // Outside that middle third the end of a line belongs to its station, as far as that reaches.
  const alongEnd = (a: MapPoint, b: MapPoint, share: number): number => {
    if (share > 1 / 3 && share < 2 / 3 && apart(a, b) >= LONG_LINE * k) return 0;
    const end = Math.min(apart(a, p), apart(b, p)) / k;
    return end <= thing ? end - THING_BIAS : 0;
  };
  const nearest = new Map<string, Found>();
  for (const { of, id, to, a, b } of legs) {
    if (join && of === 'area') continue;
    const { d, at } = fromLeg(p, a, b);
    if (d > line * k) continue;
    const key = `${of}:${id}|${to}`;
    const known = nearest.get(key);
    if (known && known.d <= d / k) continue;
    const hit: Hit = of === 'edge' ? { on: 'edge', from: id, to, at } : { on: of, id };
    const score = Math.max(d / k, of === 'edge' ? alongEnd(a, b, at) : 0);
    nearest.set(key, { hit, d: d / k, score, order: 6 });
  }
  found.push(...nearest.values());

  if (!join) {
    const inside = [...index.areas.values()]
      .filter(
        ({ id, box, points }) =>
          !nearest.has(`area:${id}|`) &&
          p.x >= box.minX &&
          p.x <= box.maxX &&
          p.y >= box.minY &&
          p.y <= box.maxY &&
          withinPolygon(p, points),
      )
      .map(({ id }): Found => ({
        hit: { on: 'area', id },
        d: 0,
        score: 0,
        order: 7,
        inside: true,
      }));
    found.push(...inside.reverse());
  }
  return ranked(found);
}

/** Best first: the lowest score, and among the ones close to it the first of the table. */
function ranked(found: Found[]): Found[] {
  const left = found.filter((f) => !f.inside);
  const sorted: Found[] = [];
  while (left.length) {
    const least = Math.min(...left.map((f) => f.score));
    let pick = -1;
    left.forEach((f, i) => {
      if (f.score > least + TIE) return;
      const best = left[pick];
      if (!best || f.order < best.order || (f.order === best.order && f.score < best.score))
        pick = i;
    });
    sorted.push(...left.splice(pick, 1));
  }
  return [...sorted, ...found.filter((f) => f.inside)];
}

/**
 * Everything the pointer could mean at a place, best first.
 *
 * Parameters
 * ----------
 * scene
 *     The map and what the editor drew on it.
 * x, y
 *     The place, in map metres.
 * options
 *     The scale and turn of the view, the pointer, the tool and the selection.
 *
 * Returns
 * -------
 * Hit[]
 *     Empty where there is nothing. The insides of areas come last, the topmost first.
 */
export function hitsAt(scene: Scene, x: number, y: number, options: HitOptions): Hit[] {
  return find(scene, { x, y }, options).map((f) => f.hit);
}

export type HoldOptions = HitOptions & {
  /** A drag on nothing draws or boxes, so only what is selected is taken. */
  drawing?: boolean;
  /** The part of the map in view: a shape is only moved by its inside when it is all in sight. */
  visible?: Box;
};

/**
 * The thing a drag from here moves, or null when it pans or draws.
 *
 * A finger moves what is selected, from up to 28 pixels beside it; a mouse moves stations,
 * objects, marks, points, names, ropes, pipes and walls at once. Shores, contours, areas and routes
 * are the ground a drag pans over, so they come along once they are selected.
 */
export function heldAt(scene: Scene, x: number, y: number, options: HoldOptions): Hit | null {
  const { pointer, selection = [], drawing = false, visible } = options;
  const touch = pointer === 'touch';
  const extras = new Map(scene.extras.map((e) => [e.id, e]));
  const p = { x, y };
  const found = find(scene, p, options, touch ? HOLD : 0);

  const free = ({ hit, inside, d }: Found): boolean => {
    if (hit.on === 'nothing') return false;
    const shape = shapeOf(hit);
    const extra = shape?.of === 'extra' ? extras.get(shape.id) : undefined;
    if (extra?.drag === 'never') return false;
    if (extra?.drag === 'at-once') return true;
    if (hit.on === 'point' || hit.on === 'mid') return true;
    if (hit.on === 'text' && hit.part === 'length') return false;
    // The name beside a chosen thing goes alone, as it does under a mouse.
    if (touch && d === 0 && hit.on === 'text' && hit.part === 'name' && hasHit(selection, hit.of))
      return selection.length === 1;
    if (!hasHit(selection, hit)) return selection.length === 1 && holdsShape(selection[0], hit);
    if (!inside || hit.on !== 'area') return true;
    const box = scene.index.areas.get(hit.id)?.box;
    return (
      !!box &&
      !!visible &&
      box.minX >= visible.minX &&
      box.maxX <= visible.maxX &&
      box.minY >= visible.minY &&
      box.maxY <= visible.maxY
    );
  };
  const mine = found.find(free);
  if (touch || drawing) return mine?.hit ?? null;
  const first = found[0];
  if (!first) return null;
  if (mine && !(mine.inside && !first.inside) && mine.d <= first.d + TIE) return mine.hit;
  const { hit } = first;
  const atOnce =
    hit.on === 'node' ||
    hit.on === 'pin' ||
    (hit.on === 'text' && hit.part !== 'length') ||
    (hit.on === 'line' && scene.index.lines.get(hit.id)?.ground === false);
  return atOnce ? hit : pulledLeg(hit, extras);
}

/** The leg of a route that a mouse bends at once, by about its middle. */
function pulledLeg(hit: Hit, extras: Map<string, Extra>): Hit | null {
  if (hit.on !== 'extra' || hit.at === undefined || !extras.get(hit.id)?.pull) return null;
  const share = hit.at % 1;
  if (share < 0.25 || share > 0.75) return null;
  return { on: 'mid', of: 'extra', id: hit.id, index: Math.floor(hit.at) };
}

/** With one point selected its line or area is as good as selected. */
function holdsShape(selected: Hit, hit: Hit): boolean {
  const shape = selected.on === 'point' || selected.on === 'mid' ? shapeOf(selected) : null;
  return !!shape && hit.on === shape.of && hit.id === shape.id;
}

/** Where a thing is held: its own place for what has one, null for a line, an area or a text. */
export function placeOf(
  scene: Pick<Scene, 'index' | 'extras' | 'pins'>,
  hit: Hit,
): MapPoint | null {
  if (hit.on === 'node') return spotOf(scene.index.dots.get(hit.id));
  if (hit.on === 'pin') return spotOf(scene.pins.find((p) => p.id === hit.id));
  if (hit.on === 'edge') {
    const a = scene.index.dots.get(hit.from);
    const b = scene.index.dots.get(hit.to);
    return a && b ? between(a, b, hit.at) : null;
  }
  return hit.on === 'point' || hit.on === 'mid' ? pointOf(scene, hit) : null;
}

/** The middle of a text as it stands on the map. */
export function middleOfText(scene: Pick<Scene, 'texts'>, hit: Hit): MapPoint | null {
  if (hit.on !== 'text') return null;
  return spotOf(scene.texts.find((t) => t.part === hit.part && sameHit(t.of, hit.of)));
}

function pointOf(scene: Pick<Scene, 'index' | 'extras'>, hit: Handle['hit']): MapPoint | null {
  const { of, id, index } = hit;
  const shape =
    of === 'extra'
      ? scene.extras.find((e) => e.id === id)
      : (of === 'line' ? scene.index.lines : scene.index.areas).get(id);
  const a = shape?.points[index];
  if (!shape || !a) return null;
  if (hit.on === 'point') return spotOf(a);
  return between(a, shape.points[(index + 1) % shape.points.length], 0.5);
}

function spotOf(point: MapPoint | undefined): MapPoint | null {
  return point ? { x: point.x, y: point.y } : null;
}

/** What a thing that is dragged could join at a place: not itself, nor what goes along. */
export function joinsAt(
  scene: Scene,
  p: MapPoint,
  held: Hit,
  options: Omit<HitOptions, 'join'>,
): Hit[] {
  const along = [held, ...(hasHit(options.selection ?? [], held) ? options.selection! : [])];
  const own = along.map(shapeOf);
  const moves = (id: string) => along.some((h) => h.on === 'node' && h.id === id);
  return hitsAt(scene, p.x, p.y, { ...options, join: true, selection: [] }).filter((hit) => {
    if (hit.on === 'node') return !moves(hit.id);
    if (hit.on === 'edge') return !moves(hit.from) && !moves(hit.to);
    const shape = shapeOf(hit);
    return !shape || !own.some((o) => o && o.of === shape.of && o.id === shape.id);
  });
}

/** What the loupe draws: the lines and signs within `reach` metres of a place. */
export function nearby(scene: Scene, p: MapPoint, reach: number) {
  const { index } = scene;
  const extras: { a: MapPoint; b: MapPoint }[] = [];
  for (const { points, closed } of scene.extras) {
    const last = closed && points.length > 2 ? points.length : points.length - 1;
    for (let i = 0; i < last; i++) {
      const [a, b] = [points[i], points[(i + 1) % points.length]];
      if (fromLeg(p, a, b).d <= reach) extras.push({ a, b });
    }
  }
  return {
    legs: legsNear(index, p, reach).filter(({ a, b }) => fromLeg(p, a, b).d <= reach),
    dots: dotsNear(index, p, reach).filter((dot) => apart(dot, p) <= reach),
    pins: scene.pins.filter((pin) => apart(pin, p) <= reach),
    extras,
  };
}

/** One step of an arrow key, as in the command `go`: 1 is right, or down. */
export type Direction = { dx: number; dy: number };

/**
 * The next station, object or mark in a direction of the screen, for Option and an arrow.
 *
 * Parameters
 * ----------
 * scene
 *     The map and its marks.
 * from
 *     Where to look from.
 * direction
 *     As seen on the screen.
 * options
 *     `turn` of the view, and the thing to leave out: the one that is selected.
 *
 * Returns
 * -------
 * Hit or null
 *     The nearest within 60° of the direction, straight ahead before sideways.
 */
export function nextThing(
  scene: Scene,
  from: MapPoint,
  direction: Direction,
  { turn = 0, except = null }: { turn?: number; except?: Hit | null } = {},
): Hit | null {
  const way = turned({ x: direction.dx, y: direction.dy }, -turn);
  let best: Hit | null = null;
  let least = Infinity;
  const look = (hit: Hit, p: MapPoint) => {
    if (except && sameHit(hit, except)) return;
    const ahead = (p.x - from.x) * way.x + (p.y - from.y) * way.y;
    const aside = Math.abs((p.x - from.x) * way.y - (p.y - from.y) * way.x);
    const far = ahead + 2 * aside;
    if (ahead <= 0 || aside > ahead * Math.sqrt(3) || far >= least) return;
    best = hit;
    least = far;
  };
  for (const dot of scene.index.dots.values()) look({ on: 'node', id: dot.id }, dot);
  for (const pin of scene.pins) look({ on: 'pin', id: pin.id }, pin);
  return best;
}
