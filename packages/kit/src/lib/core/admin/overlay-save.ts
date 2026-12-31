/** Saving the overlay of a dive on its own, after the map when something was added to it. */

import { AdminApiError, SAVE_TIMEOUT_MS, adminApi, adminJson } from './client.js';
import { freePoints } from '#lib/core/dive/overlay-edit.js';
import { versionOf, type MapClient } from './map-save.js';
import type { DiveAdmin, Site } from '#lib/core/dive/types.js';
import {
  normalizeSiteMap,
  type DiveMapAnnotation,
  type SiteMapOut,
} from '#lib/core/dive/sitemap.js';

export type OverlaySave = {
  number: number;
  siteId: string | null;
  /** The overlay the dive had when the work began. */
  base: DiveMapAnnotation | null;
  overlay: DiveMapAnnotation | null;
  /** The map with what was added to it, and the stations that are new. */
  map?: SiteMapOut | null;
  added?: string[];
  /** Save over what was changed elsewhere. */
  force?: boolean;
};

export type OverlaySaved =
  | {
      type: 'saved';
      overlay: DiveMapAnnotation | null;
      map: SiteMapOut | null;
      /** The map could not be saved: the part stays free. */
      mapFailed: boolean;
    }
  | (NotSaved & {
      /** The map as it was stored before the overlay failed. */
      map?: SiteMapOut | null;
    });

type NotSaved =
  | { type: 'changed'; theirs: DiveMapAnnotation | null }
  | { type: 'signed-out' }
  | { type: 'offline' }
  | { type: 'refused'; message: string };

/** Keys in any order, and nothing for what is empty, so two ways of writing compare alike. */
export function sameStored(a: unknown, b: unknown): boolean {
  const plain = (v: unknown): string =>
    JSON.stringify(v ?? null, (_, value) => {
      if (value === null || (Array.isArray(value) && !value.length) || value === '')
        return undefined;
      if (typeof value !== 'object' || Array.isArray(value)) return value;
      return Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1)));
    });
  return plain(a) === plain(b);
}

const theDive = (client: MapClient, number: number) =>
  client<DiveAdmin>(adminApi('dives', number), 'GET', undefined, SAVE_TIMEOUT_MS);

function failure(err: unknown): NotSaved {
  if (!(err instanceof AdminApiError)) return { type: 'offline' };
  if (err.status === 401) return { type: 'signed-out' };
  if (err.status >= 500) return { type: 'offline' };
  return { type: 'refused', message: err.message };
}

/**
 * The stored map with its new stations; null when it was changed since. It is there already when
 * an earlier try got no further than the map, or lost its answer.
 */
async function saveMap(
  client: MapClient,
  siteId: string,
  map: SiteMapOut,
): Promise<SiteMapOut | null> {
  const site = await client<Site>(adminApi('sites', siteId), 'GET', undefined, SAVE_TIMEOUT_MS);
  const now = site.maps.find((m) => m.drawn?.id === map.id)?.drawn;
  if (now && versionOf(now) === versionOf(map)) return now;
  if (!now || now.revision !== map.revision) return null;
  return client<SiteMapOut>(
    adminApi('maps', map.id),
    'PUT',
    { data: normalizeSiteMap(map), note: 'Added from a dive' },
    SAVE_TIMEOUT_MS,
  );
}

/**
 * Store an overlay, and nothing else of the dive.
 *
 * Returns
 * -------
 * OverlaySaved
 *     `changed` when the dive got another overlay since `base` was read, and `force` is not set.
 */
export async function saveOverlay(
  save: OverlaySave,
  client: MapClient = adminJson,
): Promise<OverlaySaved> {
  const { number, base } = save;
  let overlay = save.overlay;
  try {
    const dive = await theDive(client, number);
    const theirs = dive.map_annotation ?? null;
    if (!save.force && !sameStored(theirs, base) && !sameStored(theirs, overlay))
      return { type: 'changed', theirs };
  } catch (err) {
    return failure(err);
  }
  let map: SiteMapOut | null = null;
  let mapFailed = false;
  if (save.map && save.siteId) {
    try {
      map = await saveMap(client, save.siteId, save.map);
    } catch (err) {
      const why = failure(err);
      if (why.type !== 'refused') return why;
    }
    mapFailed = !map;
    if (overlay)
      overlay = map
        ? { ...overlay, revision: map.revision }
        : { ...freePoints(overlay, save.added ?? []), revision: save.map.revision };
  }
  try {
    const dive = await client<DiveAdmin>(
      adminApi('dives', number, 'map-annotation'),
      'PUT',
      { map_annotation: overlay },
      SAVE_TIMEOUT_MS,
    );
    return { type: 'saved', overlay: dive.map_annotation ?? null, map, mapFailed };
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 409) {
      const dive = await theDive(client, number).catch(() => null);
      return { type: 'changed', theirs: dive?.map_annotation ?? null, map };
    }
    return { ...failure(err), map };
  }
}
