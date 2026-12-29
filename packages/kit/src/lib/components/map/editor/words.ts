/** Small texts several parts of the editor share. */

import { edgeEndpoints, type MapEdge, type SiteMap } from '#lib/core/dive/sitemap.js';

/** The compass degrees a leg is drawn at, shown where no bearing was typed. */
export function bearingText(map: SiteMap, edge: MapEdge): string {
  const ends = edgeEndpoints(map, edge);
  if (!ends) return '';
  const drawn = (Math.atan2(ends.b.x - ends.a.x, ends.a.y - ends.b.y) * 180) / Math.PI;
  return String((Math.round(drawn + map.north) + 360) % 360);
}
