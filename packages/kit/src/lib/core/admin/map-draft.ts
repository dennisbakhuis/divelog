import {
  normalizeSiteMap,
  type AreaKind,
  type LineKind,
  type MapPoint,
  type SiteMap,
} from '#lib/core/dive/sitemap.js';

/** A line or area that is still being drawn. */
export type UnfinishedShape =
  | { tool: 'area'; kind: AreaKind; points: MapPoint[] }
  | { tool: 'line'; kind: LineKind; closed: boolean; points: MapPoint[] };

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
  shape: UnfinishedShape | null;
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
      shape: draft.shape?.points?.length ? draft.shape : null,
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
