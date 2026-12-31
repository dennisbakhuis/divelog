import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApiError } from './client.js';
import {
  answerMessage,
  failureText,
  keepAside,
  noteSavedHere,
  readAside,
  saveMap,
  savedFrom,
  versionOf,
  type MapClient,
  type MapDive,
  type SaveRequest,
} from './map-save.js';
import { drawingOf } from './map-draft.js';
import { drawnRef, fakeMap, fakeSite } from '#lib/testing/sharing.js';

const stored = fakeMap({ id: 'm1', revision: 3 });
const mine = { ...stored, title: 'Mine' };
const SITE = 'GET /admin/sites/s1';
const PUT = 'PUT /admin/maps/m1';

const request = (over: Partial<SaveRequest> = {}): SaveRequest => ({
  siteId: 's1',
  id: 'm1',
  map: mine,
  note: '',
  title: '',
  base: 3,
  before: 3,
  sent: null,
  known: ['m1'],
  ...over,
});

function fakeClient(answers: Record<string, unknown>) {
  const asked: string[] = [];
  const client = (async (path: string, method = 'GET') => {
    const key = `${method} ${path}`;
    asked.push(key);
    const answer = key in answers ? answers[key] : new AdminApiError(404, 'Not found');
    if (answer instanceof Error) throw answer;
    return answer;
  }) as MapClient;
  return { client, asked };
}

const site = (revision: number) =>
  fakeSite({ maps: [drawnRef({ ...stored, title: 'Theirs', revision })] });
const dive = (state: MapDive['state'], number = 1): MapDive => ({
  number,
  title: '',
  date: '2024-03-14',
  visibility: 'public',
  state,
  reason: '',
});

beforeEach(() => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  });
});

describe('saving a map', () => {
  it('saves and asks for the dives on the map', async () => {
    const { client, asked } = fakeClient({
      [SITE]: site(3),
      [PUT]: { ...mine, revision: 4 },
      'GET /admin/maps/m1/dives': [dive('follows')],
    });
    const outcome = await saveMap(client, request());
    expect(outcome).toMatchObject({ kind: 'saved', changed: true, dives: [dive('follows')] });
    expect(asked).toEqual([SITE, PUT, 'GET /admin/maps/m1/dives']);
  });

  it('asks for no dives when nothing changed', async () => {
    const { client, asked } = fakeClient({ [SITE]: site(3), [PUT]: stored });
    expect(await saveMap(client, request())).toMatchObject({ changed: false, dives: [] });
    expect(asked).toEqual([SITE, PUT]);
  });

  it('writes nothing over a map that was changed elsewhere', async () => {
    const { client, asked } = fakeClient({ [SITE]: site(4) });
    const outcome = await saveMap(client, request());
    expect(outcome).toMatchObject({ kind: 'conflict', theirs: { title: 'Theirs', revision: 4 } });
    expect(asked).toEqual([SITE]);
  });

  it('saves on top when asked to', async () => {
    const { client, asked } = fakeClient({ [PUT]: { ...mine, revision: 5 } });
    expect(await saveMap(client, request({ over: true }))).toMatchObject({ kind: 'saved' });
    expect(asked[0]).toBe(PUT);
  });

  it('takes a 409 of the server for a conflict too', async () => {
    let looked = 0;
    const client = (async (path: string, method = 'GET') => {
      if (method === 'PUT') throw new AdminApiError(409, 'Changed');
      looked += 1;
      return path.includes('sites') ? site(looked > 1 ? 4 : 3) : null;
    }) as MapClient;
    expect(await saveMap(client, request())).toMatchObject({ kind: 'conflict' });
  });

  it.each([
    [new AdminApiError(401, 'Not signed in'), 'signed-out'],
    [new TypeError('Failed to fetch'), 'offline'],
    [new AdminApiError(422, 'Too many points'), 'refused'],
  ])('tells %s apart', async (error, kind) => {
    const { client } = fakeClient({ [SITE]: site(3), [PUT]: error });
    expect(await saveMap(client, request())).toMatchObject({ kind });
  });

  it('says signed out or no connection before anything is written', async () => {
    for (const error of [new AdminApiError(401, 'Not signed in'), new TypeError('offline')]) {
      const { client, asked } = fakeClient({ [SITE]: error });
      expect((await saveMap(client, request())).kind).not.toBe('saved');
      expect(asked).toEqual([SITE]);
    }
  });

  it('keeps what tells a new map apart when no answer came, and finds it the next time', async () => {
    const posting = vi.fn();
    const lost = fakeClient({ 'POST /admin/sites/s1/maps': new TypeError('gone') });
    const fresh = request({ id: '', base: 0, known: [], posting });
    const outcome = await saveMap(lost.client, fresh);
    const sent = { known: [], drawing: drawingOf(mine) };
    expect(posting).toHaveBeenCalledWith(sent);
    expect(outcome).toMatchObject({ kind: 'offline', sent });
    const found = fakeClient({
      [SITE]: fakeSite({ maps: [drawnRef({ ...mine, id: 'new' })] }),
      'PUT /admin/maps/new': { ...mine, id: 'new' },
    });
    await saveMap(found.client, { ...fresh, sent });
    expect(found.asked).toEqual([SITE, 'PUT /admin/maps/new']);
  });

  it('restores an unchanged earlier version as such, and a changed one as a save', async () => {
    const back = { revision: 1, drawing: versionOf(mine) };
    const restore = 'POST /admin/maps/m1/versions/1/restore';
    const same = fakeClient({ [SITE]: site(3), [restore]: { ...mine, revision: 4 } });
    await saveMap(same.client, request({ restored: back }));
    expect(same.asked).toContain(restore);
    const edited = fakeClient({ [SITE]: site(3), [PUT]: mine });
    await saveMap(edited.client, request({ restored: back, map: { ...mine, title: 'Edited' } }));
    expect(edited.asked).toEqual([SITE, PUT]);
  });
});

describe('the words after a save', () => {
  it.each([
    [['follows', 'follows', 'as-drawn', 'follows'], 'Saved. 4 dives follow.'],
    [
      ['follows', 'follows', 'follows', 'follows', 'look'],
      'Saved. 4 dives follow, 1 needs a look.',
    ],
    [['follows'], 'Saved. 1 dive follows.'],
    [['look', 'look'], 'Saved. 2 dives need a look.'],
  ] as const)('%o', (states, text) => {
    const message = answerMessage(
      states.map((s, i) => dive(s, i)),
      () => {},
    )!;
    expect(message.text).toBe(text);
    expect(!!message.actions).toBe(text.includes('look'));
  });

  it('says nothing about dives where there are none', () => {
    expect(answerMessage([], () => {})).toBeNull();
  });

  it('says whether the drawing is kept', () => {
    const offline = { kind: 'offline', reason: 'No connection.' } as const;
    expect(failureText(offline, true)).toContain('kept in this browser');
    expect(failureText(offline, false)).toContain('do not close this page');
  });
});

describe('what the browser remembers', () => {
  it('keeps the drawings that were not chosen, once each', () => {
    keepAside('m1', mine, 'mine');
    keepAside('m1', stored, 'other');
    keepAside('m1', mine, 'mine');
    expect(readAside('m1').map((a) => a.map.title)).toEqual(['Mine', 'Lines']);
  });

  it('knows which revisions were saved here', () => {
    noteSavedHere('m1', 4);
    expect(savedFrom('m1', 4)).toMatch(/^this /);
    expect(savedFrom('m1', 3)).toBeNull();
  });
});
