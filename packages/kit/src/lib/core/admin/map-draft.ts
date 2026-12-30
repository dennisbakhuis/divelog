import {
  normalizeSiteMap,
  type AreaKind,
  type LineKind,
  type MapPoint,
  type SiteMap,
} from '#lib/core/dive/sitemap.js';

/** What went out, and the maps the site had then. */
export interface SentMap {
  known: string[];
  drawing: string;
}

/** What tells one drawing from another, whatever the server fills in around it. */
export function drawingOf(map: SiteMap): string {
  const { kind, nodes, edges, lines, areas } = normalizeSiteMap(map);
  return JSON.stringify([kind, nodes, edges, lines, areas]);
}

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
  /** A new map that was sent without an answer: it may be stored all the same. */
  sent?: SentMap | null;
  savedAt: number;
}

const key = (siteId: string) => `dl-map-draft:${siteId}`;

/** When it was kept, which tells it from the copy of another tab; null when it cannot be. */
export function writeMapDraft(siteId: string, draft: Omit<MapDraft, 'savedAt'>): number | null {
  const savedAt = Date.now();
  try {
    localStorage.setItem(key(siteId), JSON.stringify({ ...draft, savedAt }));
    return savedAt;
  } catch {
    return null;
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
      sent: draft.sent?.known && draft.sent.drawing ? draft.sent : null,
      savedAt: Number(draft.savedAt) || 0,
    };
  } catch {
    return null;
  }
}

/** Let the copy go, unless another tab wrote one since `savedAt`. */
export function clearMapDraft(siteId: string, savedAt: number): void {
  try {
    if (readMapDraft(siteId)?.savedAt !== savedAt) return;
    localStorage.removeItem(key(siteId));
  } catch {
    // Blocked storage held no draft either.
  }
}
