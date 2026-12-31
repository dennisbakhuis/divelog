import type { LookReason, PlacedOverlay } from '#lib/core/dive/overlay.js';
import type { MapPoint, SiteMap } from '#lib/core/dive/sitemap.js';

/** How near a station has to be to a point to name the point after it, in metres. */
const SAME_SPOT = 1;

function nameAt(map: SiteMap, at: MapPoint): string {
  return (
    map.nodes.find((n) => n.label && Math.hypot(n.x - at.x, n.y - at.y) <= SAME_SPOT)?.label ?? ''
  );
}

/** "The line between T and Time Saver", where both ends of the kept piece have a name. */
function keptLine(map: SiteMap | null, placed: PlacedOverlay): string {
  for (const part of placed.parts) {
    const from = part.legs.findIndex((leg) => leg.how === 'drawn');
    if (from < 0 || !map) continue;
    let to = from;
    while (part.legs[to + 1]?.how === 'drawn') to += 1;
    const ends = [part.points[from], part.points[to + 1]].map((p) => nameAt(map, p));
    if (ends[0] && ends[1] && ends[0] !== ends[1])
      return `The line between ${ends[0]} and ${ends[1]}`;
  }
  return '';
}

/** One sentence that says what is wrong with a dive on the map as it is now. */
export function lookSentence(
  old: SiteMap | null,
  placed: PlacedOverlay,
  code: LookReason | null = placed.code,
): string {
  if (!code) return 'This dive follows the map as it is now.';
  if (code === 'anew') return 'The map was drawn anew, so this dive still shows as you drew it.';
  if (code === 'unknown')
    return 'The map this dive was drawn on is not there any more, so a piece keeps the shape you drew.';
  const line = keptLine(old, placed);
  if (code === 'differs')
    return `${line || 'A line of this dive'} runs differently now, so that piece keeps the shape you drew.`;
  return line
    ? `${line} is gone, so that piece keeps the shape you drew.`
    : 'A piece of the line of this dive is gone, so it keeps the shape you drew.';
}
