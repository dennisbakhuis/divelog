/** What an overlay says in words and numbers: its length, where it starts and ends, the text. */

import { formatDepth } from './format.js';
import type { PlacedOverlay, PlacedPart, PlacedPoint } from './overlay.js';
import { edgeKey, edgeLength, type MapNode, type MapPoint, type SiteMap } from './sitemap.js';

const gap = (p: MapPoint, q: MapPoint) => Math.hypot(p.x - q.x, p.y - q.y);

export type OverlayMetres = { total: number; scooter: number; surface: number };

/** Metres of each leg of a placed part: the surveyed length of a whole line, else as drawn. */
export function legMetres(map: SiteMap, part: PlacedPart): number[] {
  const lines = new Map(map.edges.map((e) => [edgeKey(e.from, e.to), e]));
  return part.legs.map((leg, i) => {
    const [a, b] = [part.points[i], part.points[i + 1]];
    const line =
      leg.how === 'follows' && a.node && b.node ? lines.get(edgeKey(a.node, b.node)) : undefined;
    return line ? edgeLength(map, line) : gap(a, b);
  });
}

/** Metres gone, every leg in order, so an out-and-back counts twice. */
export function overlayMetres(map: SiteMap, parts: readonly PlacedPart[]): OverlayMetres {
  const out = { total: 0, scooter: 0, surface: 0 };
  for (const part of parts) {
    legMetres(map, part).forEach((metres, i) => {
      const kind = part.legs[i].kind;
      out.total += metres;
      if (kind === 'scooter') out.scooter += metres;
      if (kind === 'surface') out.surface += metres;
    });
  }
  return out;
}

export type PartEnds = {
  id: string;
  start: PlacedPoint;
  end: PlacedPoint;
  /** Halfway the part, with the way the diver went there in degrees; 0 is right, 90 is down. */
  middle: (MapPoint & { heading: number }) | null;
};

/** Where every part starts and ends, and which way it goes. */
export function overlayEnds(parts: readonly PlacedPart[]): PartEnds[] {
  return parts
    .filter((part) => part.points.length)
    .map(({ id, points }) => {
      const metres = points.slice(1).map((p, i) => gap(points[i], p));
      let left = metres.reduce((sum, m) => sum + m, 0) / 2;
      let middle: PartEnds['middle'] = null;
      for (let i = 0; i < metres.length && !middle; i++) {
        if (metres[i] && left <= metres[i]) {
          const [a, b] = [points[i], points[i + 1]];
          const f = left / metres[i];
          const heading = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
          middle = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, heading };
        }
        left -= metres[i];
      }
      return { id, start: points[0], end: points[points.length - 1], middle };
    });
}

type Passed = { node: MapNode; at: number };

/** The stations passed in one part, with the metres to each from the start of the part. */
function stationsPassed(map: SiteMap, part: PlacedPart): Passed[] {
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const metres = legMetres(map, part);
  let at = 0;
  return part.points.flatMap((p, i) => {
    if (i) at += metres[i - 1];
    const node = p.node ? nodes.get(p.node) : undefined;
    return node ? [{ node, at }] : [];
  });
}

/** " at X", or " near X" for a station without a name; empty when none on the way has one. */
function whereabouts(station: Passed, passed: readonly Passed[]): string {
  const own = station.node.label.trim();
  if (own) return ` at ${own}`;
  let near: Passed | null = null;
  for (const other of passed) {
    if (!other.node.label.trim()) continue;
    if (!near || Math.abs(other.at - station.at) < Math.abs(near.at - station.at)) near = other;
  }
  return near ? ` near ${near.node.label.trim()}` : '';
}

const counted = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const list = (words: string[]) =>
  words.length < 2
    ? words.join('')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

/** The text under the map: what was dived, in sentences that hold without any names. */
export function overlaySentences(map: SiteMap, placed: PlacedOverlay): string[] {
  const out: string[] = [];
  const parts = placed.parts.filter((part) => part.legs.length);
  const metres = overlayMetres(map, parts);
  const [total, scooter, surface] = [metres.total, metres.scooter, metres.surface].map(Math.round);
  // What is left of the whole, so that the rounded numbers add up to it.
  const swum = Math.round(metres.total - metres.scooter - metres.surface)
    ? total - scooter - surface
    : 0;
  const ways = [
    swum > 0 ? `${swum} m swum` : '',
    scooter ? `${scooter} m by scooter` : '',
    surface ? `${surface} m at the surface` : '',
  ].filter(Boolean);
  const { turn } = placed;
  // Nothing is drawn after the turn: the metres are of the way in alone.
  const last = parts.at(-1);
  const andBack =
    !!last &&
    !!turn &&
    turn.part !== null &&
    placed.parts[turn.part] === last &&
    turn.point === last.points.length - 1;
  if (ways.length) {
    const pieces = new Set(parts.map((p) => p.id)).size;
    const inParts = pieces > 1 ? `, in ${pieces} parts` : '';
    out.push(`${ways.join(', ')}${andBack ? ' in, and back' : ''}${inParts}.`);
  }

  if (turn) {
    const part = turn.part === null ? null : placed.parts[turn.part];
    const node = turn.node ? map.nodes.find((n) => n.id === turn.node) : undefined;
    let from = 0;
    if (part && turn.point !== null)
      from = legMetres(map, part)
        .slice(0, turn.point)
        .reduce((sum, m) => sum + m, 0);
    const which = [...new Set(placed.parts.map((p) => p.id))].indexOf(part?.id ?? '') + 1;
    const where = which > 1 ? `into part ${which}` : 'from the start';
    const far = Math.round(from) ? `${Math.round(from)} m ${where}` : '';
    const name = node?.label.trim() ?? '';
    const deep = node && node.depth !== null ? ` (${formatDepth(node.depth)})` : '';
    if (name) out.push(`Turned at ${name}${deep}${far ? `, ${far}` : ''}.`);
    else if (far) out.push(`Turned ${far}${deep ? `, at ${formatDepth(node!.depth!)}` : ''}.`);
  }

  let deepest: { station: Passed; passed: Passed[] } | null = null;
  for (const part of parts) {
    const passed = stationsPassed(map, part);
    for (const station of passed) {
      const depth = station.node.depth;
      if (depth !== null && (!deepest || depth > deepest.station.node.depth!))
        deepest = { station, passed };
    }
  }
  if (deepest) {
    const { station, passed } = deepest;
    out.push(
      `The deepest point on the route is ${formatDepth(station.node.depth!)}${whereabouts(station, passed)}.`,
    );
  }

  const marks = placed.pins.filter((pin) => pin.kind).length;
  const notes = placed.pins.length - marks;
  const drawn = [notes ? counted(notes, 'note') : '', marks ? counted(marks, 'mark') : ''];
  if (notes || marks)
    out.push(`${list(drawn.filter(Boolean))} ${notes + marks === 1 ? 'is' : 'are'} on the map.`);
  return out;
}
