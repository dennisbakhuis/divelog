import { afterEach, describe, expect, it, vi } from 'vitest';
import { sameStored, saveOverlay } from './overlay-save.js';
import type { DiveMapAnnotation, SiteMapOut } from '#lib/core/dive/sitemap.js';
import { CAVE } from '#lib/components/overlay/__fixtures__/overlay.js';

const overlay: DiveMapAnnotation = {
  map_id: 'one',
  revision: 3,
  route: [],
  turn: null,
  pins: [],
  path: [],
  turn_at: null,
  note: '',
  parts: [
    {
      id: '1',
      points: [
        { x: 1, y: 2, node: 'new' },
        { x: 3, y: 4 },
      ],
    },
  ],
};

const withStation: SiteMapOut = {
  ...CAVE,
  nodes: [...CAVE.nodes, { ...CAVE.nodes[0], id: 'new', x: 1, y: 2 }],
};

afterEach(() => vi.unstubAllGlobals());

function server(stored: number, mapStatus = 200) {
  const calls: { url: string; body: Record<string, unknown> | null }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const body = init.body ? JSON.parse(String(init.body)) : null;
      if (init.method === 'PUT') calls.push({ url, body });
      const answer = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), { status });
      if (url.includes('/sites/'))
        return answer({ maps: [{ drawn: { ...CAVE, revision: stored } }] });
      if (url.includes('/maps/'))
        return answer(
          mapStatus === 200 ? { ...withStation, revision: 4 } : { detail: 'no' },
          mapStatus,
        );
      return answer({ map_annotation: body?.map_annotation ?? null });
    }),
  );
  return calls;
}

const save = () =>
  saveOverlay({
    number: 7,
    siteId: 'site',
    base: null,
    overlay,
    map: withStation,
    added: ['new'],
  });

describe('saveOverlay with something added to the map', () => {
  it('stores the map first, then the overlay on its new revision', async () => {
    const calls = server(3);
    const out = await save();
    expect(calls.map((c) => c.url)).toEqual([
      '/api/v1/admin/maps/one',
      '/api/v1/admin/dives/7/map-annotation',
    ]);
    expect(calls[1].body!.map_annotation).toMatchObject({ revision: 4 });
    expect(out).toMatchObject({ type: 'saved', mapFailed: false });
  });

  it.each([
    ['the map was changed since', 5, 200],
    ['the server does not take the map', 3, 422],
  ])('leaves the part free when %s', async (_, stored, status) => {
    const calls = server(stored, status);
    const out = await save();
    const sent = calls.at(-1)!.body!.map_annotation as DiveMapAnnotation;
    expect(sent.parts![0].points[0]).toEqual({ x: 1, y: 2 });
    expect(sent.revision).toBe(3);
    expect(out).toMatchObject({ type: 'saved', mapFailed: true, map: null });
  });
});

describe('sameStored', () => {
  it('does not mind the order of keys or what is left out when empty', () => {
    expect(sameStored({ a: 1, b: [], c: null, d: '' }, { a: 1 })).toBe(true);
    expect(sameStored({ a: 1 }, { a: 2 })).toBe(false);
  });
});
