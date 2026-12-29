/** Small texts several parts of the editor share. */

import { edgeEndpoints, type MapEdge, type MapKind, type SiteMap } from '#lib/core/dive/sitemap.js';

/** What a map is of, in the words of the strip and of More. */
export const MAP_OF: Record<MapKind, string> = { stickmap: 'A cave', sitemap: 'Open water' };

/** The compass degrees a leg is drawn at, shown where no bearing was typed. */
export function bearingText(map: SiteMap, edge: MapEdge): string {
  const ends = edgeEndpoints(map, edge);
  if (!ends) return '';
  const drawn = (Math.atan2(ends.b.x - ends.a.x, ends.a.y - ends.b.y) * 180) / Math.PI;
  return String((Math.round(drawn + map.north) + 360) % 360);
}
