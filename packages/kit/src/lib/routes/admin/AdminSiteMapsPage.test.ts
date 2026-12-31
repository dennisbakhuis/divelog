import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';

const navigation = vi.hoisted(() => ({
  goto: vi.fn(async () => {}),
  afterNavigate: vi.fn(),
  refreshAll: vi.fn(async () => {}),
  beforeNavigate: vi.fn(),
}));
vi.mock('$app/navigation', () => navigation);

import AdminSiteMapsPage from './AdminSiteMapsPage.svelte';
import { toast } from '#lib/components/stores/toast.svelte.js';
import { registerConfirmHost, type ConfirmRequest } from '#lib/core/ui/confirm.js';
import { drawnRef, fakeMap, fakeSite } from '#lib/testing/sharing.js';
import { render, settle } from '#lib/components/ui/__fixtures__/test-utils.js';
import type { Site } from '#lib/core/dive/types.js';
import type { SiteMapOut, SiteMapSeedOut } from '#lib/core/dive/sitemap.js';

type Call = { url: string; method: string; body: unknown };

const SEED: SiteMapSeedOut = {
  source: 'osm',
  radius_m: 400,
  elements: 3,
  map: {
    version: 3,
    kind: 'sitemap',
    title: 'Example Quarry',
    north: 0,
    to_scale: true,
    nodes: [],
    edges: [],
    areas: [],
    lines: [
      {
        id: 'shore',
        kind: 'shoreline',
        label: '',
        depth: null,
        closed: true,
        points: [
          { x: -50, y: -40 },
          { x: 60, y: -30 },
          { x: 10, y: 70 },
        ],
      },
    ],
    notes: 'From OpenStreetMap',
    origin: { lat: 52.09, lon: 5.12 },
    underlay: null,
  },
};

function created(data: unknown): SiteMapOut {
  return fakeMap({ ...(data as object), id: 'nld-example-1a2b3c', site_id: 'nld-example' });
}

function fakeFetch(routes: Record<string, (body: unknown) => [number, unknown]>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method, body });
      const route = routes[`${method} ${url}`];
      const [status, payload] = route ? route(body) : [404, { detail: 'Not found' }];
      return new Response(JSON.stringify(payload), { status });
    }),
  );
  return calls;
}

const POST_MAP = 'POST /api/v1/admin/sites/nld-example/maps';
const POST_SEED = 'POST /api/v1/admin/sites/nld-example/maps/seed';

function mountPage(site: Site = fakeSite()) {
  const view = render(AdminSiteMapsPage, { site });
  const button = (name: string) =>
    [...view.target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
    );
  return { ...view, button };
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  vi.stubGlobal(
    'confirm',
    vi.fn(() => true),
  );
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  toast.items.splice(0);
  document.body.innerHTML = '';
});

describe('AdminSiteMapsPage drafts', () => {
  it('opens a blank site map at the site and stores it only on Save', async () => {
    const calls = fakeFetch({
      [POST_MAP]: (body) => [200, created((body as { data: unknown }).data)],
    });
    const { target, button, destroy } = mountPage();
    button('Blank site map')!.click();
    await settle();
    expect(calls).toEqual([]);
    expect(target.querySelector('.editor')).not.toBeNull();
    expect(target.textContent).toContain('new · not saved yet');
    const save = button('Save map')!;
    expect(save.disabled).toBe(false);
    save.click();
    await settle();
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('POST');
    const sent = calls[0].body as {
      data: { kind: string; origin: unknown; north: number };
      note: string;
    };
    expect(sent.data.kind).toBe('sitemap');
    expect(sent.data.origin).toEqual({ lat: 52.09, lon: 5.12 });
    expect(sent.data.north).toBe(0);
    expect(sent.note).toBe('Created');
    expect(navigation.refreshAll).toHaveBeenCalled();
    expect(target.textContent).not.toContain('not saved yet');
    expect(button('Save map')!.disabled).toBe(true);
    expect(target.textContent).toContain('Revision 1');
    destroy();
  });

  it('starts from OpenStreetMap as an unsaved draft, then saves it once', async () => {
    const calls = fakeFetch({
      [POST_SEED]: () => [200, SEED],
      [POST_MAP]: (body) => [200, created((body as { data: unknown }).data)],
    });
    const { target, button, destroy } = mountPage();
    button('Start from OpenStreetMap')!.click();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([POST_SEED]);
    expect(calls[0].body).toEqual({ source: 'osm' });
    expect(target.querySelector('.line.shoreline')).not.toBeNull();
    expect(toast.items.at(-1)?.message).toContain('3 OpenStreetMap features within 400 m');
    const note = target.querySelector<HTMLInputElement>('input[aria-label="What changed"]')!;
    note.value = 'Shore from OSM';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    button('Save map')!.click();
    await settle();
    expect(calls).toHaveLength(2);
    const sent = calls[1].body as { data: typeof SEED.map; note: string };
    expect(sent.note).toBe('Shore from OSM');
    expect(sent.data.lines[0].id).toBe('shore');
    expect(sent.data.origin).toEqual({ lat: 52.09, lon: 5.12 });
    destroy();
  });

  it('shows the server reason when OpenStreetMap does not answer', async () => {
    fakeFetch({ [POST_SEED]: () => [503, { detail: 'Overpass timed out after 15 s' }] });
    const { target, button, destroy } = mountPage();
    const start = button('Start from OpenStreetMap')!;
    start.click();
    flushSync();
    expect(start.textContent).toContain('Fetching from OpenStreetMap');
    expect(start.getAttribute('aria-busy')).toBe('true');
    await settle();
    expect(target.querySelector('.editor')).toBeNull();
    const last = toast.items.at(-1)!;
    expect(last.kind).toBe('error');
    expect(last.message).toContain('Overpass timed out after 15 s');
    expect(button('Start from OpenStreetMap')!.disabled).toBe(false);
    destroy();
  });

  it('needs coordinates to start from OpenStreetMap', () => {
    fakeFetch({});
    const { target, button, destroy } = mountPage(fakeSite({ lat: null, lon: null }));
    const start = button('Start from OpenStreetMap')!;
    expect(start.disabled).toBe(true);
    const why = document.getElementById(start.getAttribute('aria-describedby')!)!;
    expect(why.textContent).toContain('no coordinates');
    button('Blank stick map')!.click();
    flushSync();
    expect(target.querySelector('.editor')).not.toBeNull();
    destroy();
  });

  it('replaces an untouched blank map without asking', async () => {
    fakeFetch({ [POST_SEED]: () => [200, SEED] });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const { target, button, destroy } = mountPage();
    button('Blank site map')!.click();
    await settle();
    button('Start from OpenStreetMap')!.click();
    await settle();
    expect(confirm).not.toHaveBeenCalled();
    expect(target.querySelector('.line.shoreline')).not.toBeNull();
    destroy();
  });

  it('opens a blank map straight away for ?draft=stickmap and tidies the address', async () => {
    fakeFetch({});
    window.history.replaceState({}, '', '/admin/sites/nld-example/maps?draft=stickmap');
    const { target, destroy } = mountPage();
    await settle();
    expect(target.querySelector('.map-row.open .badge')?.textContent).toBe('Stick map');
    expect(navigation.goto).not.toHaveBeenCalled();
    const arrived = navigation.afterNavigate.mock.lastCall![0];
    arrived({ type: 'enter', shallow: false });
    expect(navigation.goto).toHaveBeenCalledWith('/admin/sites/nld-example/maps', {
      shallow: true,
      replace: true,
    });
    window.history.replaceState({}, '', '/');
    destroy();
  });

  it('asks before throwing away an unsaved draft', async () => {
    fakeFetch({ [POST_SEED]: () => [200, SEED] });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const { target, button, destroy } = mountPage();
    button('Start from OpenStreetMap')!.click();
    await settle();
    button('Blank stick map')!.click();
    await settle();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(target.querySelector('.map-row.open .badge')?.textContent).toBe('Site map');
    confirm.mockReturnValue(true);
    button('Discard')!.click();
    await settle();
    expect(target.querySelector('.editor')).toBeNull();
    destroy();
  });
});

/** Leave the full-screen editor, so the page and its toasts are seen again. */
function closeEditor(target: Element) {
  target.querySelector<HTMLButtonElement>('.editor button.close')!.click();
  flushSync();
}

describe('AdminSiteMapsPage list', () => {
  const first = fakeMap({ id: 'm1', title: 'Shore' });
  const second = fakeMap({ id: 'm2', title: 'Wreck' });
  const site = () =>
    fakeSite({ maps: [drawnRef(first), drawnRef(second)], default_map: 'drawn:m1' });

  it('shows "shown first" as a radio group and changes it', async () => {
    const calls = fakeFetch({ 'PATCH /api/v1/admin/sites/nld-example': () => [200, {}] });
    const { target, destroy } = mountPage(site());
    const radios = [...target.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => r.checked)).toEqual([true, false]);
    expect(radios[0].closest('label')?.textContent?.trim()).toBe('Shown first');
    radios[1].click();
    await settle();
    expect(calls[0]).toMatchObject({ method: 'PATCH', body: { default_map: 'drawn:m2' } });
    destroy();
  });

  it('labels the reorder buttons and disables the ends', async () => {
    const calls = fakeFetch({ 'PUT /api/v1/admin/sites/nld-example/maps/order': () => [200, {}] });
    const { button, destroy } = mountPage(
      fakeSite({ maps: [drawnRef(first), drawnRef(second)], default_map: null }),
    );
    expect(button('Move Shore up')!.disabled).toBe(true);
    expect(button('Move Wreck down')!.disabled).toBe(true);
    button('Move Shore down')!.click();
    await settle();
    expect(calls[0].body).toEqual(['m2', 'm1']);
    destroy();
  });

  it('offers no arrow that would pass the map chosen as first', () => {
    const third = fakeMap({ id: 'm3', title: 'Reef' });
    const maps = [drawnRef(first), drawnRef(second), drawnRef(third)];
    const { button, destroy } = mountPage(fakeSite({ maps, default_map: 'drawn:m1' }));
    const off = ['Shore up', 'Shore down', 'Wreck up', 'Wreck down', 'Reef up', 'Reef down'].filter(
      (name) => button(`Move ${name}`)!.disabled,
    );
    expect(off).toEqual(['Shore up', 'Shore down', 'Wreck up', 'Reef down']);
    destroy();
  });

  it('edits a stored map and saves it with PUT', async () => {
    const calls = fakeFetch({
      'PUT /api/v1/admin/maps/m1': (body) => [
        200,
        { ...first, ...(body as { data: object }).data, revision: 2 },
      ],
    });
    const { target, button, destroy } = mountPage(site());
    button('Edit Shore')!.click();
    await settle();
    const seen = [...target.querySelectorAll('dialog a')].find((l) => l.textContent === 'View');
    expect(seen?.getAttribute('href'), 'the site with this map open').toMatch(/#map-m1$/);
    expect(button('Save map')!.disabled).toBe(true);
    const title = target.querySelector<HTMLInputElement>('.editor [data-field="title"] input')!;
    title.value = 'Shore and pier';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    closeEditor(target);
    button('Save map')!.click();
    await settle();
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({
      body: { data: { title: 'Shore and pier' } },
    });
    expect(toast.items.at(-1)?.message).toBe('Map saved');
    destroy();
  });
});

it('says in the bar that there is no connection when the server cannot be reached', async () => {
  fakeFetch({});
  const answer = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') throw new TypeError('Load failed');
    return answer(url, init);
  });
  const shore = fakeMap({ id: 'm1', title: 'Shore' });
  const { target, button, destroy } = mountPage(fakeSite({ maps: [drawnRef(shore)] }));
  button('Edit Shore')!.click();
  await settle();
  const title = target.querySelector<HTMLInputElement>('.editor [data-field="title"] input')!;
  title.value = 'Shore and pier';
  title.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  button('Save')!.click();
  await settle();
  expect(target.querySelector('.bar [role="status"]')!.textContent).toContain('No connection');
  destroy();
});

describe('AdminSiteMapsPage unsaved work', () => {
  const KEY = 'dl-map-draft:nld-example';
  const stored = fakeMap({ id: 'nld-example-1', site_id: 'nld-example', title: 'Shore' });
  const site = (over: Partial<SiteMapOut> = {}) =>
    fakeSite({ maps: [drawnRef({ ...stored, ...over })] });
  let kept: Map<string, string>;

  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
  });

  function retitle(target: Element, title: string) {
    [...target.querySelectorAll<HTMLButtonElement>('.editor .tool')]
      .find((b) => b.textContent?.trim() === 'Select')!
      .click();
    flushSync();
    const field = target.querySelector<HTMLInputElement>('.editor [data-field="title"] input')!;
    field.value = title;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  }

  it('keeps a drawing when the page goes away and puts it back with a notice', async () => {
    fakeFetch({});
    const first = mountPage(site());
    first.button('Edit Shore')!.click();
    await settle();
    retitle(first.target, 'Shore and pier');
    window.dispatchEvent(new Event('pagehide'));
    expect(JSON.parse(kept.get(KEY)!)).toMatchObject({
      id: 'nld-example-1',
      map: { title: 'Shore and pier' },
    });
    first.destroy();

    const second = mountPage(site());
    await settle();
    expect(second.target.textContent).toContain('Your unsaved drawing from');
    expect(second.target.textContent).not.toContain('was saved elsewhere');
    expect(second.button('Save map')!.disabled).toBe(false);
    const notice = second.target.querySelector('.restored')!;
    const go = [...notice.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Go on drawing',
    )!;
    go.click();
    await settle();
    expect(second.target.querySelector<HTMLDialogElement>('dialog.map-frame')!.open).toBe(true);
    second.button('Discard it')!.click();
    await settle();
    expect(kept.size).toBe(0);
    second.destroy();
  });

  const title = (target: Element) =>
    target.querySelector<HTMLInputElement>('.editor [data-field="title"] input')!.value;
  const keptTitle = () => JSON.parse(kept.get(KEY) ?? 'null')?.map.title;
  const hide = () => window.dispatchEvent(new Event('pagehide'));

  /** Work on a map (or a new one) that was left behind, seen again in the open editor. */
  async function recovered(over: Partial<SiteMapOut> = {}, draft: object = {}) {
    kept.set(
      KEY,
      JSON.stringify({
        id: stored.id,
        revision: stored.revision,
        map: { ...stored, title: 'Mine' },
        note: '',
        shape: null,
        savedAt: 1,
        ...draft,
      }),
    );
    const view = mountPage(site(over));
    await settle();
    view.button('Go on drawing')!.click();
    await settle();
    [...view.target.querySelectorAll<HTMLButtonElement>('.editor .tool')]
      .find((b) => b.textContent?.trim() === 'Select')!
      .click();
    flushSync();
    return view;
  }

  it('goes back to the saved map as one quiet step that Undo takes back', async () => {
    fakeFetch({});
    const { target, button, destroy } = await recovered();
    expect(target.querySelectorAll('dialog .message .dl-chip')).toHaveLength(1);
    const back = button('Back to the saved one')!;
    expect(back.classList).not.toContain('dl-main');
    back.click();
    await settle();
    expect(title(target)).toBe('Shore');
    expect(button('Save map')!.disabled).toBe(true);
    expect(target.querySelector('dialog')!.textContent).toContain('Undo brings yours back');
    hide();
    expect(keptTitle()).toBe('Mine');
    button('Undo')!.click();
    await settle();
    expect(title(target)).toBe('Mine');
    expect(button('Save map')!.disabled).toBe(false);
    expect(button('Undo')!.disabled).toBe(true);
    hide();
    expect(keptTitle()).toBe('Mine');
    destroy();
  });

  it('keeps the copy after going back until something else is drawn or saved', async () => {
    fakeFetch({
      'PUT /api/v1/admin/maps/nld-example-1': (body) => [
        200,
        { ...stored, ...(body as { data: object }).data, revision: 2 },
      ],
    });
    const { target, button, destroy } = await recovered();
    button('Back to the saved one')!.click();
    await settle();
    retitle(target, 'Other');
    hide();
    expect(keptTitle()).toBe('Other');
    button('Undo')!.click();
    await settle();
    hide();
    expect(keptTitle(), 'a step that is undone').toBe('Mine');
    retitle(target, 'Saved');
    button('Save map')!.click();
    await settle();
    await settle();
    hide();
    expect(kept.has(KEY)).toBe(false);
    destroy();
  });

  it('lets the copy go when the editor closes on the saved map', async () => {
    fakeFetch({});
    const { target, button, destroy } = await recovered();
    button('Back to the saved one')!.click();
    await settle();
    closeEditor(target);
    await settle();
    expect(kept.has(KEY)).toBe(false);
    expect(toast.items).toHaveLength(0);
    expect(target.textContent).not.toContain('Undo brings yours back');
    expect(target.textContent).not.toContain('Not saved yet');
    expect(button('Close Shore')).toBeDefined();
    destroy();
    expect(kept.has(KEY)).toBe(false);
    const again = mountPage(site());
    await settle();
    expect(again.target.textContent).not.toContain('Your unsaved drawing');
    again.destroy();
  });

  it('keeps the copy after going back when the page goes with the editor open', async () => {
    fakeFetch({});
    const { button, destroy } = await recovered();
    button('Back to the saved one')!.click();
    await settle();
    destroy();
    expect(keptTitle()).toBe('Mine');
  });

  it('does not go back while a save is running', async () => {
    let answer!: () => void;
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    const { target, button, destroy } = await recovered();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await waiting;
        return new Response(JSON.stringify({ detail: 'Broken' }), { status: 500 });
      }),
    );
    const back = button('Back to the saved one')!;
    button('Save map')!.click();
    flushSync();
    expect(button('Back to the saved one')).toBeUndefined();
    back.click();
    flushSync();
    expect(title(target)).toBe('Mine');
    answer();
    await settle();
    await settle();
    expect(title(target)).toBe('Mine');
    destroy();
  });

  it('leaves the newer copy of another tab alone', async () => {
    fakeFetch({});
    const { target, button, destroy } = await recovered();
    button('Back to the saved one')!.click();
    await settle();
    const newer = JSON.stringify({
      ...JSON.parse(kept.get(KEY)!),
      map: { ...stored, title: 'Other tab' },
      savedAt: 99,
    });
    kept.set(KEY, newer);
    hide();
    expect(kept.get(KEY), 'hidden on the saved map').toBe(newer);
    retitle(target, 'Drawn here');
    hide();
    expect(kept.get(KEY), 'hidden with other work').toBe(newer);
    flushSync();
    expect(target.textContent).toContain('Another tab has unsaved work here');
    retitle(target, 'Drawn on');
    expect(target.textContent).toContain('Another tab has unsaved work here');
    closeEditor(target);
    expect(toast.items.at(-1)?.message).toContain('another tab has unsaved work');
    button('Discard changes to Shore')!.click();
    await settle();
    expect(kept.get(KEY), 'discarded').toBe(newer);
    destroy();
  });

  it('saves a change to the newest map after going back without a question', async () => {
    const theirs = { ...stored, title: 'Theirs', revision: 2 };
    let now: SiteMapOut = theirs;
    const calls = fakeFetch({
      'GET /api/v1/admin/sites/nld-example': () => [200, fakeSite({ maps: [drawnRef(now)] })],
      'PUT /api/v1/admin/maps/nld-example-1': (body) => {
        now = { ...now, ...(body as { data: object }).data, revision: now.revision + 1 };
        return [200, now];
      },
    });
    const { target, button, destroy } = await recovered(theirs, { note: 'My own words' });
    const puts = () => calls.filter((c) => c.method === 'PUT').map((c) => c.body);
    const noteField = () => target.querySelector<HTMLInputElement>('.save-row .note')!;
    expect(noteField().value).toBe('My own words');
    button('Back to the saved one')!.click();
    await settle();
    expect(noteField().value).toBe('');
    retitle(target, 'Better');
    button('Save map')!.click();
    await settle();
    await settle();
    expect(puts()).toMatchObject([{ data: { title: 'Better' }, note: '' }]);
    expect(target.textContent).not.toContain('changed on another device');
    button('Undo')!.click();
    button('Undo')!.click();
    await settle();
    expect(title(target)).toBe('Mine');
    expect(noteField().value).toBe('My own words');
    button('Save map')!.click();
    await settle();
    await settle();
    expect(puts(), 'the work is older than what was stored').toHaveLength(1);
    expect(target.textContent).toContain('changed on another device');
    destroy();
  });

  it('gives the keyboard a place after the editor closes and after discarding', async () => {
    fakeFetch({});
    const { target, button, destroy } = mountPage(site());
    button('Edit Shore')!.focus();
    button('Edit Shore')!.click();
    await settle();
    retitle(target, 'Mine');
    closeEditor(target);
    await settle();
    expect(document.activeElement).toBe(button('Go on drawing Shore'));
    button('Discard changes to Shore')!.focus();
    button('Discard changes to Shore')!.click();
    await settle();
    expect(document.activeElement).toBe(button('Edit Shore'));
    button('Blank site map')!.click();
    await settle();
    retitle(target, 'New');
    closeEditor(target);
    await settle();
    expect(document.activeElement).toBe(button('Go on drawing New'));
    button('Discard')!.focus();
    button('Discard')!.click();
    await settle();
    expect(target.querySelector('.head')!.contains(document.activeElement)).toBe(true);
    destroy();
  });

  it('gives a line in the making back with Undo', async () => {
    fakeFetch({});
    const points = [
      { x: 1, y: 1 },
      { x: 9, y: 1 },
    ];
    const shape = { tool: 'line', kind: 'wall', closed: false, points };
    kept.set(
      KEY,
      JSON.stringify({ id: stored.id, revision: 1, map: stored, note: '', shape, savedAt: 1 }),
    );
    const { button, destroy } = mountPage(site());
    await settle();
    button('Go on drawing')!.click();
    await settle();
    button('Back to the saved one')!.click();
    await settle();
    expect(button('Save map')!.disabled).toBe(true);
    hide();
    expect(JSON.parse(kept.get(KEY)!).shape.points).toHaveLength(2);
    button('Undo')!.click();
    await settle();
    expect(button('Save map')!.disabled).toBe(false);
    hide();
    expect(JSON.parse(kept.get(KEY)!).shape.points).toHaveLength(2);
    destroy();
  });

  it('still asks about a change from elsewhere after going back and Undo', async () => {
    const theirs = { ...stored, title: 'Theirs', revision: 2 };
    const calls = fakeFetch({
      'GET /api/v1/admin/sites/nld-example': () => [200, fakeSite({ maps: [drawnRef(theirs)] })],
    });
    const { target, button, destroy } = await recovered(theirs);
    button('Back to the saved one')!.click();
    await settle();
    expect(title(target)).toBe('Theirs');
    button('Undo')!.click();
    await settle();
    button('Save map')!.click();
    await settle();
    await settle();
    expect(calls.map((c) => c.method)).toEqual(['GET']);
    expect(target.textContent).toContain('changed on another device');
    destroy();
  });

  it('goes back to an empty map when none was saved', async () => {
    fakeFetch({});
    const { target, button, destroy } = await recovered({}, { id: '', revision: 0 });
    button('Back to an empty map')!.click();
    await settle();
    expect(button('Undo')!.disabled).toBe(false);
    hide();
    expect(keptTitle()).toBe('Mine');
    button('Undo')!.click();
    await settle();
    expect(title(target)).toBe('Mine');
    destroy();
  });

  it('says on closing that the work is not saved, and the row leads back to it', async () => {
    fakeFetch({});
    const { target, button, destroy } = mountPage(site());
    button('Edit Shore')!.click();
    await settle();
    closeEditor(target);
    expect(toast.items).toHaveLength(0);
    expect(button('Close Shore')).toBeDefined();
    target.querySelector<HTMLButtonElement>('.draw')!.click();
    await settle();
    retitle(target, 'Mine');
    closeEditor(target);
    expect(toast.items.at(-1)?.message).toBe('Not saved yet. The drawing is kept in this browser.');
    expect(keptTitle()).toBe('Mine');
    const row = target.querySelector('.map-row.open')!;
    expect(row.textContent).toContain('Not saved yet');
    expect(button('Close Shore')).toBeUndefined();
    button('Go on drawing Shore')!.click();
    await settle();
    expect(target.querySelector<HTMLDialogElement>('dialog.map-frame')!.open).toBe(true);
    expect(title(target)).toBe('Mine');
    destroy();
  });

  it('does not say that the work is kept when the browser cannot', async () => {
    fakeFetch({});
    localStorage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const { target, button, destroy } = mountPage(site());
    button('Edit Shore')!.click();
    await settle();
    retitle(target, 'Mine');
    closeEditor(target);
    expect(toast.items.at(-1)?.message).toContain('this browser cannot keep the drawing');
    destroy();
  });

  it('starts the question about discarding on the answer that loses nothing', async () => {
    fakeFetch({});
    const asked: ConfirmRequest[] = [];
    const off = registerConfirmHost((request) => asked.push(request));
    const { target, button, destroy } = mountPage(site());
    button('Edit Shore')!.click();
    await settle();
    retitle(target, 'Mine');
    closeEditor(target);
    button('Discard changes to Shore')!.click();
    await settle();
    expect(asked[0]).toMatchObject({ confirmLabel: 'Discard', danger: true });
    asked[0].resolve(false);
    await settle();
    hide();
    expect(keptTitle()).toBe('Mine');
    off();
    destroy();
  });

  it('puts back a line that was still being drawn, and saves it with the map', async () => {
    fakeFetch({});
    kept.set(
      KEY,
      JSON.stringify({
        id: stored.id,
        revision: stored.revision,
        map: stored,
        note: '',
        savedAt: 1,
        shape: {
          tool: 'line',
          kind: 'wall',
          closed: false,
          points: [
            { x: 1, y: 1 },
            { x: 9, y: 1 },
          ],
        },
      }),
    );
    const { target, button, destroy } = mountPage(site());
    await settle();
    expect(target.textContent).toContain('Unsaved changes');
    button('Save map')!.click();
    await settle();
    const put = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PUT')!;
    expect(JSON.parse(String(put[1]!.body)).data.lines.at(-1)).toMatchObject({
      kind: 'wall',
      points: [{ x: 1 }, { x: 9 }],
    });
    destroy();
  });

  it('says so when the map was saved elsewhere in the meantime', async () => {
    fakeFetch({});
    const first = mountPage(site());
    first.button('Edit Shore')!.click();
    await settle();
    retitle(first.target, 'Mine');
    first.destroy();
    const second = mountPage(site({ revision: stored.revision + 1 }));
    await settle();
    expect(second.target.textContent).toContain('was saved elsewhere');
    second.destroy();
    const third = mountPage(site({ revision: stored.revision + 1 }));
    await settle();
    expect(third.target.textContent).toContain('was saved elsewhere');
    third.destroy();
  });

  it('counts a change that is taken back as no change', async () => {
    fakeFetch({});
    const { target, button, destroy } = mountPage(site());
    button('Edit Shore')!.click();
    await settle();
    retitle(target, 'Other');
    expect(button('Save map')!.disabled).toBe(false);
    button('Undo')!.click();
    flushSync();
    expect(button('Save map')!.disabled).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    expect(kept.size).toBe(0);
    destroy();
  });

  it('leaves the map opened during a slow save alone', async () => {
    let answer!: () => void;
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    const sent: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        sent.push(`${init.method} ${url}`);
        await waiting;
        return new Response(JSON.stringify({ ...stored, id: 'new-1' }), { status: 201 });
      }),
    );
    const { target, button, destroy } = mountPage(site());
    button('Blank stick map')!.click();
    await settle();
    retitle(target, 'New');
    button('Save map')!.click();
    await settle();
    button('Edit Shore')!.click();
    await settle();
    answer();
    await settle();
    await settle();
    retitle(target, 'Shore two');
    button('Save map')!.click();
    await settle();
    expect(sent.at(-1)).toBe('PUT /api/v1/admin/maps/nld-example-1');
    destroy();
  });

  it('does not store a new map twice when only the answer was lost', async () => {
    let made: unknown = null;
    const sent: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        sent.push(`${init.method} ${url}`);
        if (init.method === 'POST') {
          made = { ...stored, ...JSON.parse(String(init.body)).data, id: 'new-1', revision: 1 };
          throw new DOMException('no answer', 'TimeoutError');
        }
        // The first look fails too, as when the session has just ended.
        if (init.method === 'GET' && sent.length === 2)
          return new Response(JSON.stringify({ detail: 'Bad gateway' }), { status: 502 });
        if (init.method === 'GET')
          return new Response(JSON.stringify({ maps: [{ collection: 'drawn', drawn: made }] }));
        return new Response(JSON.stringify(made));
      }),
    );
    const { target, button, destroy } = mountPage(site());
    button('Blank stick map')!.click();
    await settle();
    retitle(target, 'New');
    closeEditor(target);
    button('Save map')!.click();
    await settle();
    expect(toast.items.at(-1)?.message).toContain('kept in this browser');
    button('Save map')!.click();
    await settle();
    await settle();
    button('Save map')!.click();
    await settle();
    await settle();
    expect(sent).toEqual([
      'POST /api/v1/admin/sites/nld-example/maps',
      'GET /api/v1/admin/sites/nld-example',
      'GET /api/v1/admin/sites/nld-example',
      'PUT /api/v1/admin/maps/new-1',
    ]);
    destroy();
  });

  it('says so when the browser cannot keep the drawing', async () => {
    fakeFetch({ 'PUT /api/v1/admin/maps/nld-example-1': () => [500, { detail: 'Broken' }] });
    localStorage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const { target, button, destroy } = mountPage(site());
    button('Edit Shore')!.click();
    await settle();
    retitle(target, 'Lost');
    window.dispatchEvent(new Event('pagehide'));
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    destroy();
  });

  it('keeps what is drawn while a save is running as unsaved', async () => {
    let answer!: () => void;
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        await waiting;
        return new Response(JSON.stringify({ ...stored, title: 'First', revision: 2 }));
      }),
    );
    const { target, button, destroy } = mountPage(site());
    button('Edit Shore')!.click();
    await settle();
    retitle(target, 'First');
    button('Save map')!.click();
    await settle();
    retitle(target, 'Second');
    answer();
    await settle();
    await settle();
    expect(button('Save map')!.disabled).toBe(false);
    expect(JSON.parse(kept.get(KEY)!).map.title).toBe('Second');
    destroy();
  });

  it('keeps the drawing when saving fails because the session ended', async () => {
    fakeFetch({ 'PUT /api/v1/admin/maps/nld-example-1': () => [401, { detail: 'Not signed in' }] });
    const { target, button, destroy } = mountPage(site());
    button('Edit Shore')!.click();
    await settle();
    retitle(target, 'Kept');
    closeEditor(target);
    button('Save map')!.click();
    await settle();
    expect(toast.items.at(-1)?.message).toContain('kept in this browser');
    expect(JSON.parse(kept.get(KEY)!).map.title).toBe('Kept');
    destroy();
  });
});

describe('AdminSiteMapsPage with a commons map', () => {
  const shared = fakeMap({ id: 'nld-example-1', title: 'Shared', from_commons: true });
  const site = fakeSite({ maps: [drawnRef(shared)] });
  const COPY = 'POST /api/v1/admin/maps/nld-example-1/copy';

  it('offers a copy instead of the editor, and no Delete', async () => {
    const calls = fakeFetch({
      [COPY]: () => [201, { ...shared, id: 'nld-example-p1', from_commons: false }],
    });
    const { target, button, destroy } = mountPage(site);
    expect(target.textContent).toContain('from the commons');
    expect(button('Delete Shared')).toBeUndefined();
    button('Edit Shared')!.click();
    await settle();
    expect(vi.mocked(globalThis.confirm).mock.calls[0][0]).toContain('belongs to the commons');
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([COPY]);
    expect(target.querySelector('.editor')).not.toBeNull();
    expect(button('Save map')!.disabled).toBe(true);
    destroy();
  });

  it('changes nothing when the copy is declined', async () => {
    const calls = fakeFetch({});
    vi.mocked(globalThis.confirm).mockReturnValue(false);
    const { target, button, destroy } = mountPage(site);
    button('Edit Shared')!.click();
    await settle();
    expect(calls).toEqual([]);
    expect(target.querySelector('.editor')).toBeNull();
    destroy();
  });
});

describe('a commons map with an odd id', () => {
  it('is copied by its own address only', async () => {
    const calls = fakeFetch({});
    const site = fakeSite({
      maps: [
        drawnRef(
          fakeMap({
            id: '..\\repo\\pull?',
            site_id: 'nld-example',
            from_commons: true,
          }),
        ),
      ],
    });
    const { target, destroy } = mountPage(site);
    target.querySelector<HTMLButtonElement>('button[aria-label^="Edit"]')!.click();
    await settle();
    expect(calls.map((c) => c.url)).toEqual(['/api/v1/admin/maps/..%5Crepo%5Cpull%3F/copy']);
    destroy();
  });
});

describe('deleting a map with an odd id', () => {
  it('asks for that map only', async () => {
    const calls = fakeFetch({});
    vi.mocked(globalThis.confirm).mockReturnValue(true);
    const site = fakeSite({
      maps: [drawnRef(fakeMap({ id: '../dives/650', site_id: 'nld-example', title: 'Mine' }))],
    });
    const { button, destroy } = mountPage(site);
    button('Delete Mine')!.click();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /api/v1/admin/maps/..%2Fdives%2F650/dives',
      'DELETE /api/v1/admin/maps/..%2Fdives%2F650',
    ]);
    destroy();
  });
});

describe('a stored map with points too far out', () => {
  const stored = fakeMap({ id: 'nld-example-1', site_id: 'nld-example', title: 'Far' });
  const withFar = fakeMap({
    id: 'nld-example-1',
    site_id: 'nld-example',
    title: 'Far',
    nodes: [...stored.nodes, { ...stored.nodes[0], id: 'z', x: 1e20 }],
  });
  const PUT = 'PUT /api/v1/admin/maps/nld-example-1';

  it('counts as changed, says so, and saves without them', async () => {
    const calls = fakeFetch({ [PUT]: () => [200, { ...stored, revision: 2 }] });
    const { target, button, destroy } = mountPage(fakeSite({ maps: [drawnRef(withFar)] }));
    button('Edit Far')!.click();
    await settle();
    expect(target.textContent).toContain('This map has 1 point too far out to show');
    expect(target.textContent).toContain('Unsaved changes');
    button('Save map')!.click();
    await settle();
    const put = calls.find((c) => c.method === 'PUT')!;
    const sent = put.body as { data: { nodes: { id: string }[] } };
    expect(sent.data.nodes.map((n) => n.id)).not.toContain('z');
    expect(target.textContent).not.toContain('too far out');
    destroy();
  });

  it('leaves a normal map saved and without a message', async () => {
    fakeFetch({});
    const { target, button, destroy } = mountPage(fakeSite({ maps: [drawnRef(stored)] }));
    button('Edit Far')!.click();
    await settle();
    expect(target.textContent).not.toContain('too far out');
    expect(target.textContent).not.toContain('Unsaved changes');
    destroy();
  });
});

describe('AdminSiteMapsPage after a save, with dives on the map', () => {
  const stored = fakeMap({ id: 'nld-example-1', site_id: 'nld-example', title: 'Shore' });
  const other = { ...stored, title: 'From the phone', revision: 2 };
  const PUT = 'PUT /api/v1/admin/maps/nld-example-1';
  const SITE = 'GET /api/v1/admin/sites/nld-example';
  const DIVES = 'GET /api/v1/admin/maps/nld-example-1/dives';
  const dive = (number: number, state: string) => ({
    number,
    title: 'Dive',
    date: '2024-03-14',
    visibility: 'public',
    state,
    reason: '',
  });
  const page = (needs_look?: number) => fakeSite({ maps: [{ ...drawnRef(stored), needs_look }] });
  let kept: Map<string, string>;

  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    });
  });

  const titleField = (target: Element) =>
    target.querySelector<HTMLInputElement>('.editor [data-field="title"] input')!;

  async function editAndSave(view: ReturnType<typeof mountPage>, title: string) {
    view.button('Edit Shore')!.click();
    await settle();
    titleField(view.target).value = title;
    titleField(view.target).dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    view.button('Save map')!.click();
    await settle();
    await settle();
  }

  const said = (target: Element) =>
    [...target.querySelectorAll('.message')].map((m) => m.textContent).join(' ');

  it('says how many dives follow, and offers to show the one that needs a look', async () => {
    fakeFetch({
      [PUT]: () => [200, { ...stored, revision: 2 }],
      [DIVES]: () => [200, [dive(612, 'look'), dive(5, 'follows'), dive(6, 'as-drawn')]],
    });
    const view = mountPage(page());
    await editAndSave(view, 'Changed');
    expect(said(view.target)).toContain('Saved. 2 dives follow, 1 needs a look.');
    expect(view.button('Show it')).toBeDefined();
    expect(
      view.button('Show it')!.closest('dialog.map-frame'),
      'the drawing stays open',
    ).not.toBeNull();
    view.destroy();
  });

  it('asks which one goes on when the map was changed elsewhere, and keeps both', async () => {
    const calls = fakeFetch({
      [SITE]: () => [200, fakeSite({ maps: [drawnRef(other)] })],
      [PUT]: () => [200, { ...stored, title: 'Mine', revision: 3 }],
    });
    const view = mountPage(page());
    await editAndSave(view, 'Mine');
    expect(calls.map((c) => c.method)).toEqual(['GET']);
    expect(said(view.target)).toContain('changed on another device');
    view.button('Save mine on top')!.click();
    await settle();
    await settle();
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({
      body: { data: { title: 'Mine' } },
    });
    expect(kept.get('dl-map-aside:nld-example-1')).toContain('From the phone');
    view.destroy();
  });

  it('takes the other one and keeps mine in the browser', async () => {
    const calls = fakeFetch({ [SITE]: () => [200, fakeSite({ maps: [drawnRef(other)] })] });
    const view = mountPage(page());
    await editAndSave(view, 'Mine');
    view.button('Take the other')!.click();
    await settle();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    expect(titleField(view.target).value).toBe('From the phone');
    expect(view.button('Save map')!.disabled).toBe(true);
    expect(kept.get('dl-map-aside:nld-example-1')).toContain('Mine');
    view.destroy();
  });

  it('brings an earlier version back as a change that Undo takes back', async () => {
    const calls = fakeFetch({
      'GET /api/v1/admin/maps/nld-example-1/versions': () => [
        200,
        [
          { revision: 2, date: '2026-12-02', author: null, note: 'Now', current: true },
          { revision: 1, date: '2026-12-01', author: null, note: 'Before', current: false },
        ],
      ],
      'GET /api/v1/admin/maps/nld-example-1/versions/1': () => [200, { ...stored, title: 'Old' }],
      'GET /api/v1/admin/maps/nld-example-1/versions/2': () => [200, stored],
      'POST /api/v1/admin/maps/nld-example-1/versions/1/restore': () => [
        200,
        { ...stored, title: 'Old', revision: 3 },
      ],
    });
    const view = mountPage(page());
    view.button('Edit Shore')!.click();
    await settle();
    const bringBack = async () => {
      view.button('More')!.click();
      await settle();
      await settle();
      view.target.querySelectorAll<HTMLButtonElement>('.versions li button')[1].click();
      await settle();
      view.button('Bring back')!.click();
      await settle();
    };
    await bringBack();
    expect(view.target.textContent).toContain('The earlier version is back');
    expect(titleField(view.target).value).toBe('Old');
    expect(view.button('Save map')!.disabled).toBe(false);
    view.button('Undo')!.click();
    await settle();
    expect(view.target.textContent).not.toContain('The earlier version is back');
    expect(titleField(view.target).value).toBe('Shore');
    expect(view.button('Save map')!.disabled).toBe(true);
    await bringBack();
    view.button('Save map')!.click();
    await settle();
    await settle();
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/versions/1/restore'))).toBe(
      true,
    );
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    view.destroy();
  });

  it('goes on with the ids that the server gave, and is saved then', async () => {
    const renamed = {
      ...stored,
      revision: 2,
      nodes: stored.nodes.map((n) => (n.id === 'd' ? { ...n, id: 'n9' } : n)),
      edges: stored.edges.map((e) => (e.to === 'd' ? { ...e, to: 'n9' } : e)),
      retired_nodes: ['d'],
    };
    const calls = fakeFetch({
      [PUT]: () => [200, renamed],
      [DIVES]: () => [200, [dive(5, 'look')]],
    });
    const view = mountPage(page());
    await editAndSave(view, 'Changed');
    expect(said(view.target)).toContain('1 dive needs a look');
    expect(view.button('Save map')!.disabled).toBe(true);
    titleField(view.target).value = 'Again';
    titleField(view.target).dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    view.button('Save map')!.click();
    await settle();
    await settle();
    const { body } = calls.findLast((c) => c.method === 'PUT') as {
      body: { data: { title: string; nodes: { id: string }[]; retired_nodes: string[] } };
    };
    expect(body.data.title).toBe('Again');
    expect(body.data.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c', 'n9']);
    expect(body.data.retired_nodes).toEqual(['d']);
    view.destroy();
  });

  it('marks a map with words and opens the look from the mark', async () => {
    const calls = fakeFetch({ [DIVES]: () => [200, [dive(612, 'look')]] });
    const view = mountPage(page(1));
    const mark = view.target.querySelector<HTMLButtonElement>('.map-row .look')!;
    expect(mark.textContent).toContain('1 dive needs a look');
    mark.click();
    await settle();
    await settle();
    expect(calls.map((c) => c.url)).toContain('/api/v1/admin/dives/612');
    view.destroy();
  });

  it('names the dives that keep a map from being deleted, and does not try', async () => {
    const calls = fakeFetch({ [DIVES]: () => [200, [dive(612, 'as-drawn')]] });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const view = mountPage(page());
    view.button('Delete Shore')!.click();
    await settle();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('#612 (14 Mar 2024)'));
    expect(calls.map((c) => c.method)).toEqual(['GET']);
    view.destroy();
  });

  it('opens the map that ?edit= names', async () => {
    fakeFetch({});
    window.history.replaceState({}, '', '/admin/sites/nld-example/maps?edit=nld-example-1');
    const view = mountPage(page());
    await settle();
    expect(view.target.querySelector('.map-row.open .map-title')?.textContent).toBe('Shore');
    expect(view.target.querySelector('.editor')).not.toBeNull();
    navigation.afterNavigate.mock.lastCall![0]({ type: 'enter', shallow: false });
    expect(navigation.goto).toHaveBeenCalledWith('/admin/sites/nld-example/maps', {
      shallow: true,
      replace: true,
    });
    window.history.replaceState({}, '', '/');
    view.destroy();
  });
});
