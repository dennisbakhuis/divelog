/** The handles of a part that follows the line: the fewest stations that give the same way. */

import { runsAlong, wayAlong } from '#lib/core/dive/overlay-edit.js';
import type { OverlayPart, OverlayPoint, PlaceMap } from '#lib/core/dive/overlay.js';

const SAME = 0.01;

const equal = (a: OverlayPoint, b: OverlayPoint) =>
  (a.node ?? '') === (b.node ?? '') && Math.hypot(a.x - b.x, a.y - b.y) <= SAME;

/** The points of a part in swim order; a round ends where it began. */
export function ringOf(part: OverlayPart): OverlayPoint[] {
  return part.closed && part.points.length > 2 ? [...part.points, part.points[0]] : part.points;
}

function follows(map: PlaceMap, points: OverlayPoint[], from: number, to: number): boolean {
  const way = wayAlong(map, points[from], points[to]);
  return !!way && way.length === to - from && way.every((p, i) => equal(p, points[from + 1 + i]));
}

/** For every leg of a part whether it runs along one line of the map. */
export function legsOnLine(map: PlaceMap, part: OverlayPart): boolean[] {
  const points = ringOf(part);
  return points.slice(1).map((b, i) => runsAlong(map, points[i], b));
}

/** How the leg that starts at point `leg` went; null is plain swimming. */
export function kindAt(part: OverlayPart, leg: number): string | null {
  return part.legs?.find((l) => l.at === leg)?.kind ?? null;
}

/**
 * The points of a part that have a handle.
 *
 * Parameters
 * ----------
 * map
 *     The map the part is drawn on.
 * part
 *     The part.
 * turned
 *     The point of this part where the dive turned, or null.
 *
 * Returns
 * -------
 * number[]
 *     Indices of the part's points, in order: every point of a part off the line; else the
 *     ends, the turn, where the kind changes and the fewest stations whose shortest ways
 *     together are the way as drawn.
 */
export function chosenHandles(
  map: PlaceMap,
  part: OverlayPart,
  turned: number | null = null,
): number[] {
  const points = ringOf(part);
  const last = points.length - 1;
  if (last < 1) return part.points.map((_, i) => i);
  const online = legsOnLine(map, part);
  const stops = new Set([0, last]);
  if (turned !== null) stops.add(turned);
  online.forEach((on, i) => {
    if (!on) stops.add(i).add(i + 1);
    else if (i && kindAt(part, i) !== kindAt(part, i - 1)) stops.add(i);
  });
  const forced = [...stops].sort((a, b) => a - b);
  const found = new Set(forced);
  for (let s = 0; s < forced.length - 1; s++) {
    let from = forced[s];
    const end = forced[s + 1];
    while (end - from > 1 && !follows(map, points, from, end)) {
      let low = from + 1;
      let high = end - 1;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (follows(map, points, from, middle)) low = middle;
        else high = middle - 1;
      }
      found.add(low);
      from = low;
    }
  }
  return [...found].filter((i) => i < part.points.length).sort((a, b) => a - b);
}
