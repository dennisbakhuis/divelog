import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import MapVersions from './MapVersions.svelte';
import OverlayLook from './OverlayLook.svelte';
import { lookSentence } from './look-sentence.js';
import { AdminApiError } from '#lib/core/admin/client.js';
import type { MapClient } from '#lib/core/admin/map-save.js';
import { overlayView } from '#lib/core/dive/overlay-view.js';
import type { DiveMapAnnotation } from '#lib/core/dive/sitemap.js';
import { render, settle } from '#lib/components/ui/__fixtures__/test-utils.js';
import { drawnRef, fakeMap, fakeSite } from '#lib/testing/sharing.js';

const old = fakeMap({ id: 'm1', revision: 1 });
const now = { ...old, revision: 2, edges: old.edges.filter((e) => e.to !== 'c') };
const annotation: DiveMapAnnotation = {
  map_id: 'm1',
  revision: 1,
  route: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
  turn: 'c',
  pins: [],
  path: [],
  turn_at: null,
  note: '',
};
const was = {
  known: true,
  size: old.nodes.length,
  renamed: {},
  nodes: old.nodes,
  edges: old.edges,
  lines: [],
  areas: [],
};
const dive = (number: number) => ({
  number,
  date: '2024-03-14',
  site_id: 'nld-example',
  map_annotation: annotation,
  map: now,
  overlay: { state: 'look', reason: '', was, old_map: false },
});

function fakeClient(answers: Record<string, unknown>) {
  const asked: string[] = [];
  const client = (async (path: string) => {
    asked.push(path);
    if (!(path in answers)) throw new AdminApiError(404, 'Not found');
    return structuredClone(answers[path]);
  }) as MapClient;
  return { client, asked };
}

const LOOK = {
  '/admin/dives/612': dive(612),
  '/admin/dives/640': dive(640),
  '/admin/sites/nld-example': fakeSite({ maps: [drawnRef(now)] }),
  '/admin/maps/m1/versions/1': old,
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const named = (target: Element, name: string) =>
  [...target.querySelectorAll<HTMLElement>('button, a')].find(
    (b) => b.textContent?.trim() === name,
  );

describe('the look after a map changed', () => {
  async function open(width: 'phone' | 'wide', answers: Record<string, unknown> = LOOK) {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: width === 'wide' && query.includes('900'),
      addEventListener() {},
      removeEventListener() {},
    }));
    const { client, asked } = fakeClient(answers);
    const view = render(OverlayLook, { dives: [612, 640], onclose: () => {}, client });
    await settle();
    await settle();
    return { ...view, asked };
  }

  it('shows after first on a phone, with one switch to before', async () => {
    const { target, destroy } = await open('phone');
    const shown = () => [...target.querySelectorAll('figure')].map((f) => f.dataset.side);
    expect(shown()).toEqual(['after']);
    expect(target.querySelector('.kept line')).not.toBeNull();
    named(target, 'Before')!.click();
    await settle();
    expect(shown()).toEqual(['before']);
    expect(target.querySelector('.kept line')).toBeNull();
    destroy();
  });

  it('shows both side by side on a wide screen, framed alike', async () => {
    const { target, destroy } = await open('wide');
    const boxes = [...target.querySelectorAll('figure svg.sitemap')].map((s) =>
      s.getAttribute('viewBox'),
    );
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toBe(boxes[1]);
    expect(named(target, 'Before')).toBeUndefined();
    destroy();
  });

  it('says what is wrong, opens the dive and goes to the next', async () => {
    const { target, asked, destroy } = await open('phone');
    expect(target.textContent).toContain('2 dives need a look');
    const sentence = () => target.querySelector('.sentence')!.textContent!.replace(/\s+/g, ' ');
    expect(sentence()).toContain('Dive 612, ');
    expect(sentence()).toContain(
      'The line between B and C is gone, so that piece keeps the shape you drew.',
    );
    expect(named(target, 'Open the dive')?.getAttribute('href')).toBe('/admin/dives/612#map');
    named(target, 'Next')!.click();
    await settle();
    await settle();
    expect(asked).toContain('/admin/dives/640');
    expect(named(target, 'Next')).toBeUndefined();
    destroy();
  });

  it('stores a dive that looks right as it shows, and goes to the next', async () => {
    const stored: DiveMapAnnotation[] = [];
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const { client: read } = fakeClient(LOOK);
    const client = (async (path: string, method?: string, body?: unknown) => {
      if (method !== 'PUT') return read(path);
      expect(path).toBe(`/admin/dives/${stored.length ? 640 : 612}/map-annotation`);
      stored.push((body as { map_annotation: DiveMapAnnotation }).map_annotation);
      return { map_annotation: stored.at(-1) };
    }) as MapClient;
    const onclose = vi.fn();
    const { target, destroy } = render(OverlayLook, { dives: [612, 640], onclose, client });
    await settle();
    await settle();
    named(target, 'Looks right')!.click();
    await settle();
    await settle();
    expect(stored[0].revision).toBe(2);
    expect(overlayView(now, stored[0]).placed.state).toBe('as-drawn');
    expect(target.querySelector('.sentence')!.textContent).toContain('Dive 640');
    named(target, 'Looks right')!.click();
    await settle();
    await settle();
    expect(onclose).toHaveBeenCalledOnce();
    destroy();
  });

  it('puts a dive on a map that was drawn anew, or keeps it as drawn', async () => {
    const anew = { ...dive(612), map: old };
    anew.overlay = { ...anew.overlay, old_map: true };
    const { target, destroy } = await open('phone', { ...LOOK, '/admin/dives/612': anew });
    expect(named(target, 'Place it on the new map')?.getAttribute('href')).toBe(
      '/admin/dives/612/map?place=new',
    );
    expect(named(target, 'Keep it as drawn')).toBeDefined();
    expect(named(target, 'Looks right')).toBeUndefined();
    destroy();
  });

  it('still shows the dive when the old map is gone', async () => {
    const noVersion = Object.fromEntries(
      Object.entries(LOOK).filter(([path]) => !path.includes('/versions/')),
    );
    const { target, destroy } = await open('wide', noVersion);
    expect(target.textContent).toContain('The map as it was is not there any more.');
    expect(target.querySelectorAll('figure svg.sitemap')).toHaveLength(1);
    destroy();
  });

  it('offers to try again when the dive cannot be loaded', async () => {
    const { target, destroy } = await open('phone', {});
    expect(target.querySelector('[role="alert"]')?.textContent).toContain('Not found');
    expect(named(target, 'Try again')).toBeDefined();
    destroy();
  });

  it('names no line where the ends have no name', () => {
    const bare = { ...old, nodes: old.nodes.map((n) => ({ ...n, label: '' })) };
    const placed = overlayView({ ...bare, edges: now.edges, revision: 2 }, annotation, was).placed;
    expect(lookSentence(bare, placed)).toBe(
      'A piece of the line of this dive is gone, so it keeps the shape you drew.',
    );
  });
});

describe('earlier versions of a map', () => {
  const list = [
    { revision: 2, date: '2026-12-02', author: null, note: 'Second sump', current: true },
    { revision: 1, date: '2026-12-01', author: null, note: 'Created', current: false },
  ];
  const answers = {
    '/admin/maps/m1/versions': list,
    '/admin/maps/m1/versions/2': now,
    '/admin/maps/m1/versions/1': old,
  };

  async function open(given: Record<string, unknown>, onversion = vi.fn()) {
    const { client } = fakeClient(given);
    const view = render(MapVersions, { mapId: 'm1', onversion, client });
    await settle();
    await settle();
    return view;
  }

  it('lists date, note, picture and the device it knows', async () => {
    localStorage.setItem('dl-map-saved-here:m1', JSON.stringify({ 1: 'this iPhone' }));
    const { target, destroy } = await open(answers);
    const rows = [...target.querySelectorAll('li')].map((li) => li.textContent);
    expect(rows[0]).toContain('2026');
    expect(rows[0]).toContain('Second sump');
    expect(rows[0]).toContain('In use');
    expect(rows[1]).toContain('From this iPhone');
    expect(target.querySelectorAll('li svg')).toHaveLength(2);
    destroy();
  });

  it('shows a note without the words the server puts before it', async () => {
    const notes = ['Update map m1: Second sump', 'Add map m1: Created', 'Add map m9: Kept'];
    const { target, destroy } = await open({
      ...answers,
      '/admin/maps/m1/versions': notes.map((note, i) => ({ ...list[1], revision: 3 - i, note })),
    });
    const shown = [...target.querySelectorAll('li strong + span')].map((s) => s.textContent);
    expect(shown).toEqual(['Second sump', 'Created', 'Add map m9: Kept']);
    destroy();
  });

  it('shows one large and brings it back; the one in use cannot be', async () => {
    const back = vi.fn();
    const { target, destroy } = await open(answers, back);
    const rows = target.querySelectorAll<HTMLButtonElement>('li button');
    rows[0].click();
    await settle();
    expect(named(target, 'Bring back')).toBeUndefined();
    target.querySelector<HTMLButtonElement>('.dl-dialog-close')!.click();
    await settle();
    rows[1].click();
    await settle();
    expect(target.querySelector('dialog svg.sitemap')).not.toBeNull();
    named(target, 'Bring back')!.click();
    await settle();
    expect(back).toHaveBeenCalledWith(expect.objectContaining({ kind: 'stickmap' }), 1);
    expect(target.querySelector('dialog')).toBeNull();
    destroy();
  });

  it('offers the drawing that is kept in the browser', async () => {
    localStorage.setItem(
      'dl-map-aside:m1',
      JSON.stringify([{ map: old, whose: 'mine', savedAt: 1 }]),
    );
    const { target, destroy } = await open(answers);
    expect(target.querySelector('li')?.textContent).toContain('Yours, not saved');
    destroy();
  });

  it('says when it cannot load and tries again', async () => {
    const given: Record<string, unknown> = {};
    const { target, destroy } = await open(given);
    expect(target.textContent).toContain('Could not load the earlier versions. Not found');
    Object.assign(given, answers);
    named(target, 'Try again')!.click();
    await settle();
    await settle();
    expect(target.querySelectorAll('li')).toHaveLength(2);
    destroy();
  });
});
