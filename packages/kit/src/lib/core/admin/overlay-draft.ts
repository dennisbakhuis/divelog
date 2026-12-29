/** Unsaved work on the overlay of a dive, kept in this browser until it is saved or let go. */

import type { DiveMapAnnotation, SiteMapOut } from '#lib/core/dive/sitemap.js';

export type OverlayDraft = {
  overlay: DiveMapAnnotation | null;
  /** What the dive had stored when the work began, as JSON. */
  base: string;
  /** The map with what was added to it, not stored yet, and the stations that are new. */
  map?: SiteMapOut | null;
  added?: string[];
  savedAt: number;
};

const key = (dive: number | string) => `dl-overlay-draft:${dive}`;

/** False when this browser cannot keep it. */
export function writeOverlayDraft(dive: number, draft: Omit<OverlayDraft, 'savedAt'>): boolean {
  try {
    localStorage.setItem(key(dive), JSON.stringify({ ...draft, savedAt: Date.now() }));
    return true;
  } catch {
    return false;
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

export function clearOverlayDraft(dive: number): void {
  try {
    localStorage.removeItem(key(dive));
  } catch {
    return;
  }
}
