/** Putting a station in a line between two stations, and guessing a depth from its neighbours. */

import { addNode, findNode, updateNode, type MapEdge, type SiteMap } from './sitemap.js';

/** A place on a line: the line, how far along from `from` (0..1), and the point. */
export interface EdgeHit {
  edge: MapEdge;
  at: number;
  x: number;
  y: number;
}

const AZIMUTH_TOLERANCE = 5;

const round = (value: number, digits = 2) => Number(value.toFixed(digits)) + 0;

/**
 * The line a tap was meant for.
 *
 * Parameters
 * ----------
 * map
 *     The map tapped on.
 * x, y
 *     The tap, in map metres.
 * tolerance
 *     How far beside a line still counts; also the room kept clear around its two stations.
 *
 * Returns
 * -------
 * EdgeHit or null
 *     The nearest line within reach and the place on it.
 */
export function edgeAt(map: SiteMap, x: number, y: number, tolerance: number): EdgeHit | null {
  let best: EdgeHit | null = null;
  let least = Infinity;
  for (const edge of map.edges) {
    const a = findNode(map, edge.from);
    const b = findNode(map, edge.to);
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const long = Math.hypot(dx, dy);
    if (!long) continue;
    const at = ((x - a.x) * dx + (y - a.y) * dy) / (long * long);
    if (at * long <= tolerance || (1 - at) * long <= tolerance) continue;
    const aside = Math.hypot(a.x + at * dx - x, a.y + at * dy - y);
    if (aside > tolerance || aside >= least) continue;
    least = aside;
    best = { edge, at, x: round(a.x + at * dx), y: round(a.y + at * dy) };
  }
  return best;
}

/**
 * Put a new station in a line, which becomes two lines.
 *
 * Both halves keep style and note, a measured distance is shared by where the station is, and
 * the azimuth stays only while it agrees with the line as drawn.
 *
 * Parameters
 * ----------
 * map
 *     The map.
 * hit
 *     The line and the place on it, from `edgeAt`.
 *
 * Returns
 * -------
 * object
 *     The new map and the id of the station.
 */
export function splitEdge(map: SiteMap, hit: EdgeHit): { map: SiteMap; id: string } {
  const a = findNode(map, hit.edge.from)!;
  const b = findNode(map, hit.edge.to)!;
  const added = addNode(map, hit.x, hit.y, null);
  const drawn = (Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI + map.north;
  const { azimuth, distance } = hit.edge;
  const off = azimuth === null ? 0 : Math.abs(((((azimuth - drawn) % 360) + 540) % 360) - 180);
  const half = {
    ...hit.edge,
    azimuth: off <= AZIMUTH_TOLERANCE ? azimuth : null,
  };
  const first = distance === null ? null : round(distance * hit.at);
  const edges = added.map.edges.flatMap((edge) =>
    edge === hit.edge
      ? [
          { ...half, to: added.id, distance: first },
          { ...half, from: added.id, distance: first === null ? null : round(distance! - first) },
        ]
      : [edge],
  );
  const next = updateNode({ ...added.map, edges }, added.id, { type: 'station' });
  return { map: next, id: added.id };
}

/**
 * The depth a station between two others probably has.
 *
 * Parameters
 * ----------
 * map
 *     The map.
 * id
 *     The station.
 *
 * Returns
 * -------
 * number or null
 *     Interpolated by the length of the two lines, to 0.1 m; null unless the station has
 *     exactly two neighbours that both have a depth.
 */
export function guessDepth(map: SiteMap, id: string): number | null {
  const here = findNode(map, id);
  const lines = map.edges.filter((e) => e.from === id || e.to === id);
  if (!here || lines.length !== 2) return null;
  const [a, b] = lines.map((line) => {
    const node = findNode(map, line.from === id ? line.to : line.from);
    if (!node || node.depth === null) return null;
    const long = line.distance ?? Math.hypot(node.x - here.x, node.y - here.y);
    return { depth: node.depth, long };
  });
  if (!a || !b || !(a.long + b.long > 0)) return null;
  return round(a.depth + ((b.depth - a.depth) * a.long) / (a.long + b.long), 1);
}
