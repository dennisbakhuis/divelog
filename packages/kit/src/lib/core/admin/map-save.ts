/**
 * Saving a drawn map: the calls, what the answer means, and the words for it. Nothing here
 * draws or navigates, and the server is reached only through the client that is passed in.
 */
import type { FrameMessage } from '#lib/components/map/frame/types.js';
import { adminApi, AdminApiError, SAVE_TIMEOUT_MS } from '#lib/core/admin/client.js';
import { drawingOf, type SentMap } from '#lib/core/admin/map-draft.js';
import { normalizeSiteMap, type SiteMap, type SiteMapOut } from '#lib/core/dive/sitemap.js';
import type { MapRef, Site } from '#lib/core/dive/types.js';
import type { components } from '#lib/core/dive/api.js';

export type MapDive = components['schemas']['MapDiveOut'];

/** `adminJson`, or a stand-in for it. */
export type MapClient = <T>(
  path: string,
  method?: string,
  body?: unknown,
  timeout?: number,
) => Promise<T>;

export type SaveRequest = {
  siteId: string;
  /** Empty for a map that is not stored yet. */
  id: string;
  map: SiteMap;
  note: string;
  /** The note when the diver wrote none. */
  title: string;
  /** The stored revision the drawing started from. */
  base: number;
  /** The stored revision the page knows, to tell whether anything changed. */
  before?: number;
  /** A new map that was sent without an answer. */
  sent: SentMap | null;
  /** The maps the site has now. */
  known: string[];
  /** Save even though the map was changed elsewhere. */
  over?: boolean;
  /** An earlier version that was brought back: its revision and its drawing. */
  restored?: { revision: number; drawing: string } | null;
  /** Called just before a new map is sent, with what to keep in case no answer comes. */
  posting?: (sent: SentMap) => void;
};

export type SaveOutcome =
  | {
      kind: 'saved';
      stored: SiteMapOut;
      changed: boolean;
      /** The dives with an overlay on the map, when the drawing changed. */
      dives: MapDive[];
    }
  | { kind: 'conflict'; theirs: SiteMapOut }
  | {
      kind: 'signed-out' | 'offline' | 'refused';
      reason: string;
      /** What to keep of a new map that may be stored all the same. */
      sent: SentMap | null;
    };

/** Everything a version says about its map, to tell one from another. */
export function versionOf(map: SiteMap): string {
  return JSON.stringify(normalizeSiteMap(map));
}

async function storedMaps(client: MapClient, siteId: string): Promise<SiteMapOut[]> {
  const site = await client<Site>(adminApi('sites', siteId), 'GET', undefined, SAVE_TIMEOUT_MS);
  return (site.maps ?? []).flatMap((m: MapRef) => (m.drawn ? [m.drawn] : []));
}

/** Whether the map was changed elsewhere since the drawing started, and to what. */
async function changedElsewhere(
  client: MapClient,
  request: SaveRequest,
): Promise<SiteMapOut | null> {
  let maps: SiteMapOut[];
  try {
    maps = await storedMaps(client, request.siteId);
  } catch (err) {
    // A server that answers but cannot say: the save itself tells what is wrong.
    if (err instanceof AdminApiError && err.status !== 401) return null;
    throw err;
  }
  const theirs = maps.find((m) => m.id === request.id);
  if (!theirs || theirs.revision <= request.base) return null;
  return versionOf(theirs) === versionOf(request.map) ? null : theirs;
}

export async function saveMap(client: MapClient, request: SaveRequest): Promise<SaveOutcome> {
  let { id, sent } = request;
  let posted = false;
  try {
    let arrived = false;
    if (!id && sent) {
      const { known, drawing } = sent;
      const maps = await storedMaps(client, request.siteId);
      id = maps.find((m) => !known.includes(m.id) && drawingOf(m) === drawing)?.id ?? '';
      arrived = !!id;
    }
    const fresh = !request.id;
    if (!fresh && !request.over) {
      const theirs = await changedElsewhere(client, request);
      if (theirs) return { kind: 'conflict', theirs };
    }
    posted = !id;
    if (posted) {
      sent = { known: request.known, drawing: drawingOf(request.map) };
      request.posting?.(sent);
    }
    const back = request.restored;
    const restoring =
      !!id && !!back && !request.note.trim() && back.drawing === versionOf(request.map);
    const stored = restoring
      ? await client<SiteMapOut>(
          adminApi('maps', id, 'versions', back.revision, 'restore'),
          'POST',
          undefined,
          SAVE_TIMEOUT_MS,
        )
      : await client<SiteMapOut>(
          id ? adminApi('maps', id) : adminApi('sites', request.siteId, 'maps'),
          id ? 'PUT' : 'POST',
          { data: request.map, note: request.note.trim() || request.title },
          SAVE_TIMEOUT_MS,
        );
    const changed = stored.revision !== request.before;
    const dives = changed && !fresh && !arrived ? await mapDives(client, stored.id) : [];
    return { kind: 'saved', stored, changed, dives };
  } catch (err) {
    if (!(err instanceof AdminApiError)) return { kind: 'offline', reason: 'No connection.', sent };
    // Only a clear no to the map itself says that it was not stored.
    if (posted && err.status < 500) sent = null;
    if (err.status === 401) return { kind: 'signed-out', reason: err.message, sent };
    if (err.status === 409 && id) {
      const theirs = await storedMaps(client, request.siteId).then(
        (maps) => maps.find((m) => m.id === id),
        () => undefined,
      );
      if (theirs) return { kind: 'conflict', theirs };
    }
    return { kind: 'refused', reason: err.message, sent };
  }
}

/** The dives drawn on a map; none when the server cannot say, for the map itself is saved. */
export async function mapDives(client: MapClient, mapId: string): Promise<MapDive[]> {
  try {
    const dives = await client<MapDive[]>(adminApi('maps', mapId, 'dives'));
    return Array.isArray(dives) ? dives : [];
  } catch {
    return [];
  }
}

export function needLook(dives: readonly MapDive[]): number {
  return dives.filter((d) => d.state === 'look').length;
}

export function looksText(count: number): string {
  return count === 1 ? '1 dive needs a look' : `${count} dives need a look`;
}

/** "Saved. 4 dives follow, 1 needs a look." with "Show it"; null without a dive to speak of. */
export function answerMessage(dives: readonly MapDive[], show: () => void): FrameMessage | null {
  if (!dives.length) return null;
  const look = needLook(dives);
  const follow = dives.length - look;
  const following = follow === 1 ? '1 dive follows' : `${follow} dives follow`;
  const rest = `${look} ${look === 1 ? 'needs' : 'need'} a look`;
  const text = !look
    ? `Saved. ${following}.`
    : follow
      ? `Saved. ${following}, ${rest}.`
      : `Saved. ${looksText(look)}.`;
  return {
    id: 'saved',
    kind: 'status',
    text,
    actions: look ? [{ label: 'Show it', onclick: show }] : undefined,
  };
}

export function conflictMessage(choose: { mine: () => void; theirs: () => void }): FrameMessage {
  return {
    id: 'conflict',
    kind: 'alert',
    text: 'This map was changed on another device. Neither is lost: which one goes on?',
    actions: [
      { label: 'Save mine on top', onclick: choose.mine },
      { label: 'Take the other', onclick: choose.theirs },
    ],
  };
}

/** Why a save did not happen; `kept` says whether the browser holds on to the drawing. */
export function failureText(
  outcome: { kind: 'signed-out' | 'offline' | 'refused'; reason: string },
  kept: boolean,
): string {
  const where = kept
    ? 'Your drawing is kept in this browser.'
    : 'This browser cannot keep your drawing: do not close this page.';
  if (outcome.kind === 'signed-out')
    return kept
      ? 'You are signed out. Your drawing is kept in this browser. Sign in from another tab, then come back here and save.'
      : `You are signed out. ${where} Sign in from another tab.`;
  if (outcome.kind === 'offline') return `${outcome.reason} ${where} Try again later.`;
  return outcome.reason;
}

// ── What this browser remembers ──

/** A drawing that was not chosen, kept so that it is not lost. */
export type AsideMap = { map: SiteMap; whose: 'mine' | 'other'; savedAt: number };

const ASIDE = (mapId: string) => `dl-map-aside:${mapId}`;
const HERE = (mapId: string) => `dl-map-saved-here:${mapId}`;
const ASIDE_KEPT = 5;

function read<T>(key: string, otherwise: T): T {
  try {
    const found = JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
    return found ?? otherwise;
  } catch {
    return otherwise;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function readAside(mapId: string): AsideMap[] {
  const found = read<AsideMap[]>(ASIDE(mapId), []);
  return Array.isArray(found) ? found.filter((a) => a?.map) : [];
}

/** False when the browser keeps nothing. */
export function keepAside(mapId: string, map: SiteMap, whose: AsideMap['whose']): boolean {
  const rest = readAside(mapId).filter((a) => versionOf(a.map) !== versionOf(map));
  return write(ASIDE(mapId), [{ map, whose, savedAt: Date.now() }, ...rest].slice(0, ASIDE_KEPT));
}

function deviceName(): string {
  const agent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/iPhone/.test(agent)) return 'this iPhone';
  if (/iPad/.test(agent)) return 'this iPad';
  if (/Android/.test(agent)) return 'this phone';
  if (/Macintosh/.test(agent)) return navigator.maxTouchPoints > 1 ? 'this iPad' : 'this Mac';
  return 'this computer';
}

export function noteSavedHere(mapId: string, revision: number): void {
  write(HERE(mapId), {
    ...read<Record<string, string>>(HERE(mapId), {}),
    [revision]: deviceName(),
  });
}

/** The device a revision was saved from, where this browser did it itself; else null. */
export function savedFrom(mapId: string, revision: number): string | null {
  return read<Record<string, string>>(HERE(mapId), {})[revision] ?? null;
}
