/** Unsaved work on the overlay of a dive, kept in this browser until it is saved or let go. */

import { freePoints, openOverlay } from '#lib/core/dive/overlay-edit.js';
import { placeOverlay, type OldMap, type PlacedOverlay } from '#lib/core/dive/overlay.js';
import type { DiveMapAnnotation, SiteMapOut } from '#lib/core/dive/sitemap.js';

export type OverlayDraft = {
  overlay: DiveMapAnnotation | null;
  /** What the dive had stored when the work began, as JSON. */
  base: string;
  /** The map with what was added to it, not stored yet, and the stations that are new. */
  map?: SiteMapOut | null;
  added?: string[];
  /** The stored map it was drawn on, to place it when that map is changed meanwhile. */
  on?: SiteMapOut | null;
  savedAt: number;
};

const key = (dive: number | string) => `dl-overlay-draft:${dive}`;

/** When it was kept, which tells it from the draft of another tab; null when it cannot be. */
export function writeOverlayDraft(
  dive: number,
  draft: Omit<OverlayDraft, 'savedAt'>,
): number | null {
  const savedAt = Date.now();
  try {
    localStorage.setItem(key(dive), JSON.stringify({ ...draft, savedAt }));
    return savedAt;
  } catch {
    return null;
  }
}

export function readOverlayDraft(dive: number): OverlayDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(key(dive)) ?? 'null') as OverlayDraft | null;
    if (!draft || typeof draft.base !== 'string') return null;
    if (draft.overlay && !(draft.overlay.map_id && Array.isArray(draft.overlay.pins))) return null;
    return draft;
  } catch {
    return null;
  }
}

/** Let the draft go; with `savedAt` only when no other tab wrote one since. */
export function clearOverlayDraft(dive: number, savedAt?: number): void {
  try {
    if (savedAt !== undefined && readOverlayDraft(dive)?.savedAt !== savedAt) return;
    localStorage.removeItem(key(dive));
  } catch {
    return;
  }
}

/** The stations that got another id after `old`; the server has the same rule. */
function namesSince(old: SiteMapOut, map: SiteMapOut): Record<string, string> {
  const there = new Set(old.nodes.map((n) => n.id));
  return Object.fromEntries(
    Object.entries(map.renamed_nodes ?? {}).filter(
      ([was, now]) => !there.has(was) || old.renamed_nodes?.[was] !== now,
    ),
  );
}

export type DraftOnMap = {
  overlay: DiveMapAnnotation;
  map: SiteMapOut | null;
  added: string[];
  /** The map was changed since: how the drawing lies on it, and as it was drawn before. */
  changed: { placed: PlacedOverlay; before: DiveMapAnnotation; freed: boolean } | null;
};

/**
 * A kept drawing on the map as it is now, placed like a stored overlay when the map was changed
 * since. What it added to the map and is not there now cannot be saved any more: that lies loose.
 * `was` is the old map for a draft that does not have it.
 */
export function draftOnMap(
  draft: OverlayDraft & { overlay: DiveMapAnnotation },
  map: SiteMapOut,
  was: OldMap | null = null,
): DraftOnMap {
  const { overlay, added = [] } = draft;
  const revision = draft.map?.revision ?? overlay.revision;
  if (overlay.map_id !== map.id || revision >= map.revision)
    return { overlay, map: draft.map ?? null, added, changed: null };
  const lost = added.filter((id) => {
    const mine = draft.map?.nodes.find((n) => n.id === id);
    return !map.nodes.some((n) => n.id === id && n.x === mine?.x && n.y === mine?.y);
  });
  const before = { ...freePoints(overlay, lost), revision };
  const on = lost.length ? draft.on : (draft.map ?? draft.on);
  const old = on ? { ...on, renamed: namesSince(on, map) } : was;
  return {
    overlay: openOverlay(map, before, old),
    map: null,
    added: [],
    changed: { placed: placeOverlay(map, before, old), before, freed: lost.length > 0 },
  };
}
