/** What the editor takes from a stored dive. */

import type { Attachment, DiveAdmin, Site } from '#lib/core/dive/types.js';
import { openOverlay, placeOnMap } from '#lib/core/dive/overlay-edit.js';
import { placeOverlay } from '#lib/core/dive/overlay.js';
import {
  normalizeSiteMap,
  siteOrigin,
  type DiveMapAnnotation,
  type SiteMapOut,
} from '#lib/core/dive/sitemap.js';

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

export type Copyable = {
  number: number;
  title: string;
  date: string;
  /** The overlay on the map as it is now. */
  annotation: DiveMapAnnotation;
  /** A part of it may not be right on the map of now. */
  look: boolean;
};

/** Another dive to copy the route of, on `map` as it is now; null when nothing of it fits there. */
export function copyableOn(map: SiteMapOut, dive: DiveAdmin): Copyable | null {
  const theirs = dive.map_annotation;
  if (!theirs || theirs.map_id !== map.id) return null;
  const { number, title, date } = dive;
  if (dive.overlay?.old_map) {
    const old = oldMapOf(dive);
    if (!old) return null;
    const { overlay } = placeOnMap(old, openOverlay(old, theirs), map);
    if (!overlay.parts?.some((p) => p.points.length > 1)) return null;
    return { number, title, date, annotation: overlay, look: true };
  }
  const was = dive.overlay?.was;
  const annotation = openOverlay(map, theirs, was);
  const look = placeOverlay(map, theirs, was).state === 'look';
  return { number, title, date, annotation, look };
}
