/** What the editor takes from a stored dive. */

import type { Attachment, DiveAdmin, Site } from '#lib/core/dive/types.js';
import { normalizeSiteMap, siteOrigin, type SiteMapOut } from '#lib/core/dive/sitemap.js';

export const drawnMaps = (site: Site | null | undefined): SiteMapOut[] =>
  (site?.maps ?? []).flatMap((m) => (m.collection === 'drawn' && m.drawn ? [m.drawn] : []));

export const sitePlace = (site: Site | null | undefined) => (site ? siteOrigin(site) : null);

export const divePhotos = (attachments: Attachment[]) =>
  attachments
    .filter((a) => a.kind === 'photo')
    .map((a, i) => ({
      id: a.id,
      url: a.variants.w800 ?? a.url,
      label: a.caption || `Photo ${i + 1}`,
    }));

export const tankLabels = (tanks: { volume_l?: number | null; role?: string | null }[]) =>
  tanks.map((t, i) =>
    [`${i + 1}`, t.role, t.volume_l ? `${t.volume_l} L` : ''].filter(Boolean).join(' · '),
  );

/** The map the overlay was drawn on, when the site's was drawn anew since. */
export function oldMapOf(dive: DiveAdmin): SiteMapOut | null {
  return dive.overlay?.old_map && dive.map ? { ...dive.map, ...normalizeSiteMap(dive.map) } : null;
}
