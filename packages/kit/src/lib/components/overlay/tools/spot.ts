/** What a tap means as a point of the dive, and how far the drawing is by now. */

import { spotAt, stationSpot } from '#lib/core/dive/overlay-edit.js';
import type { OverlayPart, OverlayPoint, PlacedPart } from '#lib/core/dive/overlay.js';
import { overlayMetres } from '#lib/core/dive/overlay-text.js';
import { isObjectNode, type MapPoint } from '#lib/core/dive/sitemap.js';
import type { Act, Hit } from '#lib/core/map/act.js';
import { kindAt, ringOf } from '../handles.js';
import type { OverlayState } from '../state.svelte.js';

/** How far beside a thing a tap still joins it, in metres. */
export function reachOf(state: OverlayState, pointer: 'touch' | 'mouse'): number {
  return (pointer === 'touch' ? 14 : 8) * state.k;
}

/** The thing under the tap a text stands for. */
export const thingOf = (hit: Hit): Hit => (hit.on === 'text' ? hit.of : hit);

export const hitsOf = (act: Act): Hit[] => [act.hit, ...act.under].map(thingOf);

/**
 * The point a tap puts down. On a cave map a station or a place on a line, or with `loose` or
 * beside everything a loose point only when `loose`; on open water always a loose point that
 * remembers what it was tapped on.
 *
 * Returns
 * -------
 * OverlayPoint or null
 *     Null on a cave map beside every station and line: a route there would say something untrue.
 */
export function spotFor(state: OverlayState, act: Act, loose: boolean): OverlayPoint | null {
  const map = state.shownMap!;
  const reach = reachOf(state, act.pointer);
  const node = hitsOf(act).find((h) => h.on === 'node');
  const found = node && node.on === 'node' ? map.nodes.find((n) => n.id === node.id) : undefined;
  if (state.cave) {
    if (found) return stationSpot(map, found.id);
    if (loose) return spotAt(map, state.snap(act), reach, true);
    const on = spotAt(map, act, reach);
    return on.node || on.edge ? on : null;
  }
  const top = thingOf(act.hit);
  if (found && isObjectNode(found)) {
    if (top.on === 'node' || distance(found, act) <= reach / 2)
      return { x: found.x, y: found.y, on: [found.id] };
    return spotAt(map, state.snap(act), reach, true);
  }
  const at = found ? { x: found.x, y: found.y } : state.snap(act);
  return spotAt(map, at, reach, true);
}

/** The legs `from` to `to` of a part as a placed piece, to measure. */
export function pieceOf(part: OverlayPart, from = 0, to?: number): PlacedPart {
  const points = ringOf(part);
  const last = to ?? points.length - 2;
  return {
    id: part.id,
    points: points
      .slice(from, last + 2)
      .map(({ x, y, node }) => ({ x, y, ...(node ? { node } : {}) })),
    legs: points.slice(from, last + 1).map((_, i) => ({
      how: 'follows' as const,
      source: from + i,
      ...(kindAt(part, from + i) ? { kind: kindAt(part, from + i)! } : {}),
    })),
  };
}

export function metresOf(state: OverlayState, pieces: PlacedPart[]): number {
  return overlayMetres(state.shownMap!, pieces).total;
}

export function totalMetres(state: OverlayState): number {
  return metresOf(
    state,
    state.parts.map((p) => pieceOf(p)),
  );
}

export const distance = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y);
