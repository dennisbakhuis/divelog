/** Where an editor opens a map that is too large to work on as a whole. */

import {
  edgeLength,
  findNode,
  mapBounds,
  type Box,
  type MapNode,
  type SiteMap,
} from '../dive/sitemap.js';

/** Pixels between two neighbouring stations on the opening view: a finger apart. */
const APART = 44;
const NEIGHBOURS = 8;

/**
 * The part of a crowded map to open on, so close that neighbouring stations are a finger apart.
 *
 * Parameters
 * ----------
 * map
 *     The map.
 * station
 *     Where to begin: the end of the route, else the way in.
 * width, height
 *     The room for the drawing, in pixels.
 *
 * Returns
 * -------
 * Box or null
 *     Null when the whole map fits, or has no lines or no such station: show all of it.
 */
export function openingBox(
  map: SiteMap,
  station: string | null,
  width: number,
  height: number,
): Box | null {
  if (!map.edges.length) return null;
  const lengths = map.edges.map((e) => edgeLength(map, e)).sort((a, b) => a - b);
  const metresPerPixel = lengths[Math.floor(lengths.length / 2)] / APART;
  const whole = mapBounds(map);
  const w = width * metresPerPixel;
  const h = height * metresPerPixel;
  if (whole.maxX - whole.minX <= w && whole.maxY - whole.minY <= h) return null;
  const at = findNode(map, station ?? '');
  if (!at) return null;
  // The stations around it share the middle, so the way on is in view and not half the screen
  // of nothing.
  const near = map.nodes
    .map((n) => ({ n, d: Math.hypot(n.x - at.x, n.y - at.y) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, NEIGHBOURS)
    .filter(({ n }) => Math.abs(n.x - at.x) < w * 0.8 && Math.abs(n.y - at.y) < h * 0.8);
  const xs = near.map(({ n }) => n.x);
  const ys = near.map(({ n }) => n.y);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  return { minX: x - w / 2, minY: y - h / 2, maxX: x + w / 2, maxY: y + h / 2 };
}

/** How many metres to show around a station: it and its nearest neighbours. */
export function spanAround(nodes: MapNode[], at: MapNode): number {
  const near = nodes
    .filter((other) => other.id !== at.id)
    .map((other) => Math.hypot(other.x - at.x, other.y - at.y))
    .sort((a, b) => a - b);
  return Math.max(20, (near[2] ?? 10) * 5);
}
