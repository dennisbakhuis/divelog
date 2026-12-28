import { normalizeSiteMap, type SiteMap } from '#lib/core/dive/sitemap.js';

/**
 * Unsaved work on a drawn map, kept in this browser until it is saved or discarded. In
 * `localStorage`, not in the tab: a new sign-in link opens in another one.
 */
export interface MapDraft {
  /** The stored map it changes; empty for one that was never saved. */
  id: string;
  /** The revision the drawing started from. */
  revision: number;
  map: SiteMap;
  note: string;
  savedAt: number;
}

const key = (siteId: string) => `dl-map-draft:${siteId}`;

export function writeMapDraft(siteId: string, draft: Omit<MapDraft, 'savedAt'>): boolean {
  try {
    localStorage.setItem(key(siteId), JSON.stringify({ ...draft, savedAt: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

export function readMapDraft(siteId: string): MapDraft | null {
  try {
    const raw = localStorage.getItem(key(siteId));
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<MapDraft>;
    if (typeof draft.id !== 'string' || !draft.map) return null;
    return {
      id: draft.id,
      revision: Number(draft.revision) || 0,
      map: normalizeSiteMap(draft.map),
      note: typeof draft.note === 'string' ? draft.note : '',
      savedAt: Number(draft.savedAt) || 0,
    };
  } catch {
    return null;
  }
}

export function clearMapDraft(siteId: string): void {
  try {
    localStorage.removeItem(key(siteId));
  } catch {
    // Blocked storage held no draft either.
  }
}
