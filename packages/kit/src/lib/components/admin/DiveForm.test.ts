import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

vi.mock('$app/navigation', () => ({
  beforeNavigate: vi.fn(),
  goto: vi.fn(async () => {}),
  refreshAll: vi.fn(async () => {}),
}));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/admin/dives/7') } }));
vi.mock('#lib/core/ui/focus.js', async (actual) => {
  const real = await actual<typeof import('#lib/core/ui/focus.js')>();
  return { ...real, reveal: vi.fn(real.reveal) };
});

import { beforeNavigate, goto, refreshAll } from '$app/navigation';
import { page } from '$app/state';
import { reveal } from '#lib/core/ui/focus.js';
import { registerLiveRegion } from '#lib/core/ui/announce.js';
import { toast } from '#lib/components/stores/toast.svelte.js';
import DiveForm from './DiveForm.svelte';
import { writeFlag } from '#lib/core/admin/remembered-flag.js';
import type {
  DiveAdmin,
  DiveTemplateOut,
  GearSetup,
  PersonPrivate,
  Trip,
} from '#lib/core/dive/types.js';
import {
  backupKey,
  emptyDiveInput,
  emptyTank,
  serializeBackup,
} from '#lib/core/admin/dive-input.js';
import { drawnRef, fakeMap, fakeSite } from '#lib/testing/sharing.js';
import { fakeDiveAdmin } from './__fixtures__/dive.js';

type Call = { url: string; method: string; body: Record<string, unknown> | undefined };

/** A backend that answers by path; anything unscripted gets the stored dive back. */
function fakeFetch(routes: Record<string, () => Response> = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      calls.push({
        url,
        method,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      const route = routes[`${method} ${url}`] ?? routes[url];
      if (route) return route();
      return new Response(JSON.stringify(fakeDiveAdmin()), { status: 200 });
    }),
  );
  return calls;
}

const json =
  (body: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(body), { status });

const anna = {
  id: 'anna',
  slug: 'anna',
  name: 'Anna',
  first_name: 'Anna',
  last_name: null,
  aliases: [],
} as unknown as PersonPrivate;

type Props = {
  dive: DiveAdmin | null;
  template?: DiveTemplateOut | null;
  sites?: ReturnType<typeof fakeSite>[];
  trips?: Trip[];
  setups?: GearSetup[];
  drafts?: number[];
  prefill?: { site?: string; date?: string; person?: string; trip?: string } | null;
  people?: PersonPrivate[];
};

/** Mount the editor on a dive the test can swap, the way a reload hands the page a new one. */
function render({
  dive,
  template = null,
  sites,
  trips = [],
  setups = [],
  drafts = [],
  prefill = null,
  people = [anna],
  onSavedNew,
}: Props & { onSavedNew?: () => void }) {
  let current = dive;
  const target = document.createElement('div');
  document.body.append(target);
  const props = {
    get dive() {
      return current;
    },
    nextNumber: 8,
    sites: sites ?? [fakeSite()],
    trips,
    people,
    setups,
    regions: [],
    template,
    drafts,
    prefill,
    onSavedNew,
  };
  const app = mount(DiveForm, { target, props });
  flushSync();
  return {
    target,
    app,
    swap(next: DiveAdmin) {
      current = next;
    },
  };
}

async function settle() {
  for (let i = 0; i < 5; i++) await tick();
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
}

const saveButton = (target: HTMLElement) =>
  target.querySelector<HTMLButtonElement>('.save-bar button[type="submit"]')!;

const button = (target: HTMLElement, text: string) =>
  [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

/** The control a `<label for>` with this text points at. */
const control = (target: HTMLElement, text: string) => {
  const label = [...target.querySelectorAll('label')].find(
    (l) => l.textContent?.replace('*', '').trim() === text,
  );
  return (
    label?.htmlFor ? document.getElementById(label.htmlFor) : null
  ) as HTMLInputElement | null;
};

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

function key(el: Element, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(event);
  return event;
}

const sectionOpen = (target: HTMLElement, name: string) =>
  [...target.querySelectorAll('details')].find((d) =>
    d.querySelector('summary')?.textContent?.trim().startsWith(name),
  )?.open;

function template(overrides: Partial<DiveTemplateOut> = {}): DiveTemplateOut {
  return {
    date: '2026-02-08',
    next_number: 8,
    previous: {
      ...emptyDiveInput(6),
      date: '2026-02-08',
      time_in: '08:00',
      time_out: '08:50',
      duration_min: 50,
      max_depth_m: 20,
      site_id: 'mex-tortuga',
      section: 'upstream',
      people_ids: ['anna'],
      suit: '3 mm',
      mode: 'sidemount',
      profile: null,
    } as unknown as DiveTemplateOut['previous'],
    at_site: null,
    recent_sites: [],
    frequent_people: [{ id: 'anna', slug: 'anna', name: 'Anna', dives: 12 }],
    trip_for_date: null,
    ...overrides,
  };
}

/** A `Storage` in memory; the test DOM has no session storage of its own. */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => data.get(k) ?? null,
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('localStorage', memoryStorage());
  vi.mocked(goto).mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('DiveForm save', () => {
  it('keeps a cover set after the form opened, and the stored flags', async () => {
    const calls = fakeFetch();
    const { target, app, swap } = render({ dive: fakeDiveAdmin() });
    swap(fakeDiveAdmin({ cover_attachment_id: 'p2', private: { flags: ['late'] } as never }));

    saveButton(target).click();
    await settle();

    const puts = calls.filter((c) => c.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0].body?.cover_attachment_id).toBe('p2');
    expect(puts[0].body?.flags).toEqual(['late']);
    expect(puts[0].body).not.toHaveProperty('gas');
    expect(puts[0].body).not.toHaveProperty('o2_pct');
    expect(target.querySelector('.save-bar .saved')?.textContent).toMatch(/^Saved \d\d:\d\d$/);
    unmount(app);
  });

  it('saves with Ctrl-S and Cmd-S', async () => {
    const calls = fakeFetch();
    const { app } = render({ dive: fakeDiveAdmin() });
    const ctrl = key(window.document.body, { key: 's', ctrlKey: true });
    await settle();
    expect(ctrl.defaultPrevented).toBe(true);
    key(window.document.body, { key: 'S', metaKey: true });
    await settle();
    expect(calls.map((c) => c.method)).toEqual(['PUT', 'PUT']);
    unmount(app);
  });

  it('labels every control, the publish state apart from the visibility in metres', () => {
    const { target, app } = render({ dive: fakeDiveAdmin() });
    expect(control(target, 'Published as')?.tagName).toBe('SELECT');
    expect(control(target, 'Water temp (°C)')).not.toBeNull();
    expect(control(target, 'Surface water (°C)')).not.toBeNull();
    expect(control(target, 'Visibility (m)')).not.toBeNull();
    expect(control(target, 'Site')?.getAttribute('role')).toBe('combobox');
    expect(control(target, 'Buddies')?.getAttribute('role')).toBe('combobox');
    const fields = target.querySelectorAll(
      'form.dive-form input:not([type=hidden]), form.dive-form select, form.dive-form textarea',
    );
    const unlabelled = [...fields]
      .filter((el) => !el.closest('.route-editor'))
      .filter(
        (el) =>
          !el.getAttribute('aria-label') &&
          ![...target.querySelectorAll('label')].some((l) => l.htmlFor === el.id) &&
          !el.closest('label'),
      );
    expect(unlabelled).toEqual([]);
    unmount(app);
  });

  it('asks for the missing essentials instead of sending a half-filled dive', async () => {
    const calls = fakeFetch();
    const { target, app } = render({ dive: null });
    saveButton(target).click();
    await settle();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    const duration = control(target, 'Duration (min)')!;
    expect(duration.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(duration);
    const errorId = duration.getAttribute('aria-describedby')!.split(' ')[0];
    expect(document.getElementById(errorId)?.textContent).toContain('how long');
    expect(control(target, 'Max depth (m)')!.getAttribute('aria-invalid')).toBe('true');
    unmount(app);
  });

  it('shows a 422 at its field and opens the section it is in', async () => {
    fakeFetch({
      'PUT /api/v1/admin/dives/7': json(
        {
          detail: [
            { loc: ['body', 'tanks', 0, 'o2_pct'], msg: 'Input should be at most 100' },
            { loc: ['body', 'rating'], msg: 'Input should be at most 5' },
          ],
        },
        422,
      ),
    });
    const dive = fakeDiveAdmin({
      tanks: [
        {
          cylinder: 'D12',
          volume_l: 24,
          gas: 'nitrox',
          o2_pct: 32,
          o2_measured_pct: null,
          he_pct: null,
          pressure_in_bar: null,
          pressure_out_bar: null,
          role: 'back',
        },
      ],
    });
    const { target, app } = render({ dive });
    saveButton(target).click();
    await settle();
    const o2 = target.querySelector<HTMLInputElement>('#dl-dive-tanks-0-o2_pct')!;
    expect(o2.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(o2);
    expect(target.querySelector('#dl-dive-rating')?.getAttribute('aria-invalid')).toBe('true');
    expect(target.querySelector('.save-bar .error')?.textContent).toContain('did not accept');
    unmount(app);
  });

  it('says at the O₂ field that it takes a whole number, before and after sending', async () => {
    const calls = fakeFetch({
      'PUT /api/v1/admin/dives/7': json(
        {
          detail: [
            {
              loc: ['body', 'rating'],
              type: 'int_from_float',
              msg: 'Input should be a valid integer, got a number with a fractional part',
            },
          ],
        },
        422,
      ),
    });
    const tank = { ...emptyTank(), cylinder: 'D12', gas: 'nitrox' as const, o2_pct: 32 };
    const { target, app } = render({ dive: fakeDiveAdmin({ tanks: [tank] }) });
    const o2 = target.querySelector<HTMLInputElement>('#dl-dive-tanks-0-o2_pct')!;
    const said = () =>
      document.getElementById(o2.getAttribute('aria-describedby')!.split(' ')[0]!)?.textContent;
    type(o2, '21.5');
    saveButton(target).click();
    await settle();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    expect(said()).toContain('Enter a whole number; a measured value goes in Measured O₂ %');
    type(o2, '21');
    saveButton(target).click();
    await settle();
    const rating = target.querySelector('#dl-dive-rating')!;
    const id = rating.getAttribute('aria-describedby')!.split(' ')[0]!;
    expect(document.getElementById(id)?.textContent).toContain('Enter a whole number');
    expect(target.textContent).not.toContain('valid integer');
    unmount(app);
  });

  it('saves and opens a new dive on the same day with Save & new', async () => {
    const calls = fakeFetch({ 'POST /api/v1/admin/dives': json(fakeDiveAdmin({ number: 8 })) });
    const { target, app } = render({ dive: null, prefill: { date: '2026-02-08' } });
    type(control(target, 'Duration (min)')!, '45');
    type(control(target, 'Max depth (m)')!, '18');
    button(target, 'Save & new').click();
    await settle();
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({
      number: 8,
      duration_min: 45,
      max_depth_m: 18,
      date: '2026-02-08',
    });
    expect(goto).toHaveBeenCalledWith('/admin/dives/new?date=2026-02-08', { refreshAll: true });
    unmount(app);
  });

  it('offers Save & next draft on a draft and goes there', async () => {
    fakeFetch();
    const { target, app } = render({
      dive: fakeDiveAdmin({ visibility: 'draft' }),
      drafts: [5, 7, 9],
    });
    expect(target.querySelector('.save-bar a[href="/admin/dives/5"]')?.textContent).toContain(
      'Previous draft',
    );
    button(target, 'Save & next draft').click();
    await settle();
    expect(goto).toHaveBeenCalledWith('/admin/dives/9');
    unmount(app);
  });

  it('saves as a draft from the publishing section', async () => {
    const calls = fakeFetch();
    const { target, app } = render({ dive: fakeDiveAdmin() });
    button(target, 'Save as draft').click();
    await settle();
    expect(calls.find((c) => c.method === 'PUT')?.body?.visibility).toBe('draft');
    unmount(app);
  });
});

describe('DiveForm Enter', () => {
  it('does not submit from a one-line field', async () => {
    const calls = fakeFetch();
    const { target, app } = render({ dive: fakeDiveAdmin() });
    const title = control(target, 'Title')!;
    expect(key(title, { key: 'Enter' }).defaultPrevented).toBe(true);
    const story = target.querySelector('textarea')!;
    expect(key(story, { key: 'Enter' }).defaultPrevented).toBe(false);
    await settle();
    expect(calls).toHaveLength(0);
    unmount(app);
  });

  it('picks the first matching site with Enter, without submitting', async () => {
    const calls = fakeFetch();
    const sites = [
      fakeSite({ id: 'mex-tortuga', slug: 'tortuga', name: 'Cenote Tortuga' }),
      fakeSite({ id: 'mex-taj-mahal', slug: 'taj-mahal', name: 'Taj Mahal' }),
    ];
    const { target, app } = render({ dive: fakeDiveAdmin(), sites });
    const search = control(target, 'Site')!;
    type(search, 'taj');
    expect(key(search, { key: 'Enter' }).defaultPrevented).toBe(true);
    flushSync();
    expect(search.value).toBe('Taj Mahal');
    expect(target.querySelector('a[href="/dive/sites/taj-mahal"]')).not.toBeNull();
    await settle();
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
    unmount(app);
  });
});

describe('DiveForm on a new dive', () => {
  it('starts without a made-up depth, duration or gas, with the first two sections open', () => {
    fakeFetch();
    const { target, app } = render({ dive: null });
    expect(control(target, 'Duration (min)')!.value).toBe('');
    expect(control(target, 'Max depth (m)')!.value).toBe('');
    expect(sectionOpen(target, 'Essentials')).toBe(true);
    expect(sectionOpen(target, 'Gas & kit')).toBe(true);
    expect(sectionOpen(target, 'Conditions')).toBe(false);
    expect(sectionOpen(target, 'Private')).toBe(false);
    expect(sectionOpen(target, 'Transcription')).toBe(false);
    unmount(app);
  });

  it('starts from the prefilled site, buddy and date', () => {
    fakeFetch();
    const sites = [fakeSite({ id: 'mex-tortuga', name: 'Cenote Tortuga' })];
    const { target, app } = render({
      dive: null,
      sites,
      prefill: { site: 'mex-tortuga', person: 'anna', date: '2026-01-02' },
    });
    expect(control(target, 'Site')!.value).toBe('Cenote Tortuga');
    expect(control(target, 'Date')!.value).toBe('2026-01-02');
    expect(target.querySelector('.dl-combobox-chip')?.textContent).toContain('Anna');
    unmount(app);
  });

  it('derives the duration from the times until it is typed over', () => {
    fakeFetch();
    const { target, app } = render({ dive: null });
    type(control(target, 'Time in')!, '09:30');
    type(control(target, 'Time out')!, '10:22');
    const duration = control(target, 'Duration (min)')!;
    expect(duration.value).toBe('52');
    expect(target.textContent).toContain('from time in and out');
    type(duration, '50');
    type(control(target, 'Time out')!, '10:40');
    expect(duration.value).toBe('50');
    expect(button(target, 'Use 70 from times')).toBeDefined();
    unmount(app);
  });

  it('fills the blanks from the previous dive and the surface interval from its time out', () => {
    fakeFetch();
    const sites = [fakeSite({ id: 'mex-tortuga', name: 'Cenote Tortuga' })];
    const { target, app } = render({
      dive: null,
      sites,
      template: template(),
      prefill: { date: '2026-02-08' },
    });
    type(control(target, 'Suit')!, 'drysuit');
    button(target, 'Same as previous dive').click();
    flushSync();
    expect(control(target, 'Site')!.value).toBe('Cenote Tortuga');
    expect(control(target, 'Section / line')!.value).toBe('upstream');
    expect(control(target, 'Suit')!.value).toBe('drysuit');
    expect((control(target, 'Mode') as unknown as HTMLSelectElement).value).toBe('sidemount');
    type(control(target, 'Time in')!, '10:05');
    expect(control(target, 'Surface interval')!.value).toBe('1:15');
    expect(target.textContent).toContain("from #6's time out");
    expect(button(target, 'Same as previous dive').disabled).toBe(true);
    unmount(app);
  });

  it('takes the water temperature from the last dive at the site', () => {
    fakeFetch();
    const sites = [fakeSite({ id: 'mex-tortuga', name: 'Cenote Tortuga' })];
    const { target, app } = render({
      dive: null,
      sites,
      prefill: { site: 'mex-tortuga' },
      template: template({
        at_site: {
          number: 4,
          date: '2026-01-02',
          section: 'downstream',
          map_id: null,
          water_temp_c: 25.5,
          surface_temp_c: null,
          air_temp_c: null,
          visibility_m: null,
        },
      }),
    });
    expect(control(target, 'Water temp (°C)')!.value).toBe('25.5');
    expect(target.textContent).toContain('from #4, the last dive here');
    expect(target.textContent).toContain('last time: downstream');
    unmount(app);
  });

  it('fills tanks, suit and weights from a gear setup', () => {
    fakeFetch();
    const setups = [
      {
        id: 'sm',
        slug: 'sm',
        name: 'Sidemount',
        description_md: '',
        description_html: '',
        sort: 0,
        items: [],
        dive_count: 0,
        tanks: [
          {
            cylinder: 'AL80',
            volume_l: 11.1,
            gas: 'nitrox',
            o2_pct: 32,
            o2_measured_pct: null,
            he_pct: null,
            pressure_in_bar: null,
            pressure_out_bar: null,
            role: 'back',
          },
        ],
        suit: '3 mm',
        weights_kg: 1,
      },
    ] as GearSetup[];
    const { target, app } = render({ dive: null, setups });
    const select = control(target, 'Gear setup') as unknown as HTMLSelectElement;
    select.value = select.options[1].value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(target.querySelector<HTMLInputElement>('#dl-dive-tanks-0-cylinder')?.value).toBe('AL80');
    expect(control(target, 'Suit')!.value).toBe('3 mm');
    expect(control(target, 'Weights (kg)')!.value).toBe('1');
    unmount(app);
  });

  it('queues files chosen before the first save and uploads them after it', async () => {
    const calls = fakeFetch({ 'POST /api/v1/admin/dives': json(fakeDiveAdmin({ number: 8 })) });
    const { target, app } = render({ dive: null });
    const input = target.querySelector<HTMLInputElement>('.photos input[type=file]')!;
    const file = new File(['x'], 'reef.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(target.querySelector('.queued')?.textContent).toContain('reef.jpg');
    type(control(target, 'Duration (min)')!, '45');
    type(control(target, 'Max depth (m)')!, '18');
    saveButton(target).click();
    await settle();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url.split('?')[0]}`)).toEqual([
      'POST /api/v1/admin/dives',
      'POST /api/v1/admin/dives/8/attachments',
    ]);
    expect(goto).toHaveBeenCalledWith('/admin/dives/8', { refreshAll: true });
    unmount(app);
  });

  it('says so when the dive was saved elsewhere since the backup was made', async () => {
    fakeFetch();
    const dive = fakeDiveAdmin();
    const mine = { ...emptyDiveInput(dive.number), title: 'On the phone' };
    localStorage.setItem(backupKey(dive.number), serializeBackup(mine, '', new Date(), 'older'));
    const { target, app } = render({ dive });
    await settle();
    expect(target.querySelector('.notice')?.textContent).toContain('saved elsewhere since then');
    unmount(app);
  });

  it('restores an unsaved backup with a notice, and can discard it', async () => {
    fakeFetch();
    const backup = { ...emptyDiveInput(8), title: 'Half typed', max_depth_m: 12 };
    localStorage.setItem(backupKey(null), serializeBackup(backup, ''));
    const { target, app } = render({ dive: null });
    await settle();
    expect(control(target, 'Title')!.value).toBe('Half typed');
    expect(target.querySelector('.notice')?.textContent).toContain('were restored');
    button(target, 'Discard them').click();
    flushSync();
    expect(control(target, 'Title')!.value).toBe('');
    expect(localStorage.getItem(backupKey(null))).toBeNull();
    unmount(app);
  });
});

describe('DiveForm map', () => {
  it('draws on the map from beside the site while "On the map" is closed', () => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    fakeFetch();
    const map = fakeMap({ id: 'm1', title: 'Main line' });
    const site = fakeSite({ id: 'mex-tortuga', maps: [drawnRef(map)] });
    const { target, app } = render({
      dive: fakeDiveAdmin({ site_id: 'mex-tortuga' }),
      sites: [site],
    });
    const beside = target.querySelector<HTMLButtonElement>('.picker .draw')!;
    expect(beside.textContent!.trim()).toBe('Draw on the map');
    const section = target.querySelector('#map')!.closest('details')!;
    section.open = false;
    section.dispatchEvent(new Event('toggle'));
    beside.click();
    flushSync();
    expect(target.querySelector('dialog.map-frame svg.sitemap')).not.toBeNull();
    expect(section.open, 'in a closed section the editor is there but not seen').toBe(true);
    unmount(app);
  });

  it('opens "On the map" when this browser kept a drawing that is not stored', async () => {
    fakeFetch();
    const map = fakeMap({ id: 'm1', title: 'Main line' });
    const site = fakeSite({ id: 'mex-tortuga', maps: [drawnRef(map)] });
    localStorage.setItem('dl-disclosure:dive-form-map', '0');
    const kept = {
      map_id: 'm1',
      revision: 2,
      route: [],
      turn: null,
      pins: [],
      path: [],
      note: 'x',
    };
    localStorage.setItem(
      'dl-overlay-draft:7',
      JSON.stringify({ overlay: kept, base: 'null', savedAt: 5 }),
    );
    const { target, app } = render({
      dive: fakeDiveAdmin({ site_id: 'mex-tortuga' }),
      sites: [site],
    });
    await tick();
    flushSync();
    expect(target.querySelector('#map')!.closest('details')!.open).toBe(true);
    expect(target.querySelector('#map')!.textContent).toContain('not saved yet');
    unmount(app);
    localStorage.clear();
  });

  it('picks the only drawn map of the site', () => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    fakeFetch();
    const map = fakeMap({ id: 'm1', title: 'Main line' });
    const site = fakeSite({ id: 'mex-tortuga', maps: [drawnRef(map)] });
    const { target, app } = render({
      dive: fakeDiveAdmin({ site_id: 'mex-tortuga' }),
      sites: [site],
    });
    button(target, 'Draw on the map').click();
    flushSync();
    expect(
      target.querySelector('dialog.map-frame svg.sitemap')?.getAttribute('aria-label'),
    ).toMatch(/^Main line/);
    unmount(app);
  });
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const tortuga = () => fakeSite({ id: 'mex-tortuga', slug: 'tortuga', name: 'Cenote Tortuga' });
const hemmoor = () =>
  fakeSite({ id: 'deu-hemmoor', slug: 'hemmoor', name: 'Kreidesee Hemmoor', country: 'DEU' });

const atTortuga = (water: number) =>
  template({
    at_site: {
      number: 4,
      date: '2026-01-02',
      section: 'downstream',
      map_id: null,
      water_temp_c: water,
      surface_temp_c: null,
      air_temp_c: null,
      visibility_m: null,
    },
  });

const trip = (slug: string) =>
  ({ slug, name: slug, start_date: '2026-02-01', end_date: '2026-02-14' }) as unknown as Trip;

function pickSite(target: HTMLElement, text: string) {
  const search = control(target, 'Site')!;
  type(search, text);
  key(search, { key: 'Enter' });
  flushSync();
}

describe('DiveForm derivations', () => {
  it('leaves a published dive as stored: no guessed interval or water, nothing unsaved', async () => {
    const calls = fakeFetch();
    const dive = fakeDiveAdmin({
      site_id: 'mex-tortuga',
      surface_interval: null,
      water_temp_c: null,
      time_in: '10:05',
    });
    const { target, app } = render({ dive, sites: [tortuga()], template: atTortuga(25.5) });
    await settle();
    expect(control(target, 'Surface interval')!.value).toBe('');
    expect(control(target, 'Water temp (°C)')!.value).toBe('');
    expect(target.querySelector('.save-bar .unsaved')).toBeNull();
    saveButton(target).click();
    await settle();
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body?.surface_interval).toBeNull();
    expect(put.body?.water_temp_c).toBeNull();
    unmount(app);
  });

  it('clears a derived interval and water temperature when their source goes away', () => {
    fakeFetch();
    const { target, app } = render({
      dive: null,
      sites: [tortuga(), hemmoor()],
      template: atTortuga(25.5),
      prefill: { site: 'mex-tortuga', date: '2026-02-08' },
    });
    type(control(target, 'Time in')!, '10:05');
    expect(control(target, 'Surface interval')!.value).toBe('1:15');
    type(control(target, 'Time in')!, '');
    expect(control(target, 'Surface interval')!.value).toBe('');
    expect(control(target, 'Water temp (°C)')!.value).toBe('25.5');
    pickSite(target, 'Hemmoor');
    expect(control(target, 'Water temp (°C)')!.value).toBe('');
    unmount(app);
  });

  it('calls a draft that is only opened unchanged, with what it derives filled in', async () => {
    fakeFetch();
    const dive = fakeDiveAdmin({
      visibility: 'draft',
      site_id: 'mex-tortuga',
      surface_interval: null,
      water_temp_c: null,
      time_in: '10:05',
    });
    const { target, app } = render({ dive, sites: [tortuga()], template: atTortuga(25.5) });
    await settle();
    expect(control(target, 'Surface interval')!.value).not.toBe('');
    expect(target.querySelector('.save-bar .unsaved')).toBeNull();
    unmount(app);
  });

  it('lets a derived duration be typed over, key by key, and derives again when left empty', async () => {
    fakeFetch();
    const { target, app } = render({ dive: null, prefill: { date: '2026-02-08' } });
    type(control(target, 'Time in')!, '10:00');
    type(control(target, 'Time out')!, '10:40');
    const duration = control(target, 'Duration (min)')! as HTMLInputElement;
    expect(duration.value).toBe('40');
    for (const text of ['', '5', '55']) {
      duration.value = text;
      // As in a browser: what is waiting runs between the listeners of one event.
      duration.addEventListener('input', () => flushSync(), { once: true });
      duration.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
      expect(duration.value).toBe(text);
    }
    duration.value = '';
    duration.dispatchEvent(new Event('input', { bubbles: true }));
    duration.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(duration.value).toBe('40');
    unmount(app);
  });

  it('keeps the values of a restored backup instead of deriving over them', async () => {
    fakeFetch();
    const backup = {
      ...emptyDiveInput(8),
      date: '2026-02-08',
      site_id: 'mex-tortuga',
      time_in: '10:05',
      water_temp_c: 18,
      surface_interval: '0:30',
    };
    localStorage.setItem(backupKey(null), serializeBackup(backup, ''));
    const { target, app } = render({
      dive: null,
      sites: [tortuga()],
      template: atTortuga(25.5),
      prefill: { site: 'mex-tortuga', date: '2026-02-08' },
    });
    await settle();
    expect(control(target, 'Water temp (°C)')!.value).toBe('18');
    expect(control(target, 'Surface interval')!.value).toBe('0:30');
    expect(button(target, 'Use 1:15')).toBeDefined();
    unmount(app);
  });

  it('follows the trip of the date, and drops it when the date leaves the trip', async () => {
    fakeFetch({
      'GET /api/v1/admin/dives/template?date=2026-03-01': json(template({ trip_for_date: null })),
    });
    const { target, app } = render({
      dive: null,
      trips: [trip('mexico')],
      template: template({ trip_for_date: trip('mexico') }),
      prefill: { date: '2026-02-08' },
    });
    expect(control(target, 'Trip')!.value).toBe('mexico');
    expect(target.textContent).toContain('from the date');
    type(control(target, 'Date')!, '2026-03-01');
    await wait(300);
    await settle();
    expect(control(target, 'Trip')!.value).toBe('');
    unmount(app);
  });

  it('keeps a trip given in the link when the date leaves it', async () => {
    fakeFetch({
      'GET /api/v1/admin/dives/template?date=2026-03-01': json(template({ trip_for_date: null })),
    });
    const { target, app } = render({
      dive: null,
      trips: [trip('mexico')],
      template: template({ trip_for_date: trip('mexico') }),
      prefill: { date: '2026-02-08', trip: 'mexico' },
    });
    type(control(target, 'Date')!, '2026-03-01');
    await wait(300);
    await settle();
    expect(control(target, 'Trip')!.value).toBe('mexico');
    unmount(app);
  });

  it('ignores a template answer that arrives after a newer one', async () => {
    let answerSlow: (r: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => (answerSlow = resolve));
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.endsWith('date=2026-02-10')) return slow;
        return new Response(JSON.stringify(template({ trip_for_date: null })), { status: 200 });
      }),
    );
    const { target, app } = render({
      dive: null,
      trips: [trip('mexico'), trip('stale')],
      template: template({ trip_for_date: trip('mexico') }),
      prefill: { date: '2026-02-08' },
    });
    type(control(target, 'Date')!, '2026-02-10');
    await wait(300);
    type(control(target, 'Date')!, '2026-03-01');
    await wait(300);
    await settle();
    expect(control(target, 'Trip')!.value).toBe('');
    answerSlow(new Response(JSON.stringify(template({ trip_for_date: trip('stale') }))));
    await settle();
    expect(control(target, 'Trip')!.value).toBe('');
    expect(calls).toHaveLength(2);
    unmount(app);
  });
});

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function chooseFile(target: HTMLElement, name: string) {
  const input = target.querySelector<HTMLInputElement>('.photos input[type=file]')!;
  const file = new File(['x'], name, { type: 'image/jpeg' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  flushSync();
}

describe('DiveForm save flow', () => {
  it('tells the page after Save & new reloaded the new-dive page', async () => {
    fakeFetch({ 'POST /api/v1/admin/dives': json(fakeDiveAdmin({ number: 8 })) });
    const onSavedNew = vi.fn();
    const { target, app } = render({ dive: null, onSavedNew });
    type(control(target, 'Duration (min)')!, '45');
    type(control(target, 'Max depth (m)')!, '18');
    button(target, 'Save & new').click();
    await settle();
    expect(onSavedNew).toHaveBeenCalledOnce();
    unmount(app);
  });

  it('keeps edits typed during the upload after a create, under the new dive', async () => {
    const upload = deferred<Response>();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.includes('/attachments')
          ? upload.promise
          : new Response(JSON.stringify(fakeDiveAdmin({ number: 8 })), { status: 200 }),
      ),
    );
    const { target, app } = render({ dive: null });
    chooseFile(target, 'reef.jpg');
    type(control(target, 'Duration (min)')!, '45');
    type(control(target, 'Max depth (m)')!, '18');
    saveButton(target).click();
    await settle();
    type(control(target, 'Title')!, 'Typed while uploading');
    upload.resolve(new Response('{}', { status: 200 }));
    await settle();
    expect(goto).toHaveBeenCalledWith('/admin/dives/8', { refreshAll: true });
    expect(localStorage.getItem(backupKey(null))).toBeNull();
    expect(JSON.parse(localStorage.getItem(backupKey(8))!).form.title).toBe(
      'Typed while uploading',
    );
    unmount(app);
  });

  it('keeps the visibility when a Save as draft does not go through', async () => {
    const calls = fakeFetch();
    const { target, app } = render({ dive: null });
    button(target, 'Save as draft').click();
    await settle();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect((control(target, 'Published as') as unknown as HTMLSelectElement).value).toBe('public');
    unmount(app);
  });

  it('disables Delete while a save runs', async () => {
    const put = deferred<Response>();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => put.promise),
    );
    const { target, app } = render({ dive: fakeDiveAdmin() });
    saveButton(target).click();
    await settle();
    expect(button(target, 'Delete').disabled).toBe(true);
    put.resolve(new Response(JSON.stringify(fakeDiveAdmin()), { status: 200 }));
    await settle();
    expect(button(target, 'Delete').disabled).toBe(false);
    unmount(app);
  });

  it('saves the drawing alone and leaves the other edits of the form open', async () => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const map = fakeMap({ id: 'm1', revision: 2 });
    const site = fakeSite({ id: 'mex-tortuga', maps: [drawnRef(map)] });
    const stored = fakeDiveAdmin({ site_id: 'mex-tortuga' });
    const kept = { map_id: 'm1', revision: 2, route: [], turn: null, pins: [], path: [] };
    const calls = fakeFetch({
      'GET /api/v1/admin/dives/7': json(stored),
      'PUT /api/v1/admin/dives/7/map-annotation': json({ ...stored, map_annotation: kept }),
    });
    const { target, app } = render({ dive: stored, sites: [site] });
    type(control(target, 'Title')!, 'Not ready yet');
    button(target, 'Draw on the map').click();
    flushSync();
    const frame = () => target.querySelector('dialog.map-frame')!;
    button(frame() as HTMLElement, 'More').click();
    flushSync();
    type(frame().querySelector<HTMLInputElement>('.more input')!, 'Cold');
    button(frame() as HTMLElement, 'Save').click();
    await settle();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.url)).toEqual([
      '/api/v1/admin/dives/7/map-annotation',
    ]);
    expect(target.querySelector('.save-bar .unsaved')).not.toBeNull();
    expect(frame().querySelector('header a')!.getAttribute('href')).toMatch(/#dive-map$/);
    unmount(app);
    localStorage.clear();
  });

  it('fetches the site again for a drawing on a map that its list does not have yet', async () => {
    const map = fakeMap({ id: 'm1', revision: 2, title: 'Practice line' });
    const old = fakeSite({ id: 'mex-tortuga', maps: [] });
    const parts = [
      {
        id: 'r1',
        points: [
          { x: 0, y: 0 },
          { x: 5, y: 0 },
        ],
        stretches: [],
      },
    ];
    const drawn = {
      map_id: 'm1',
      revision: 2,
      route: [],
      turn: null,
      pins: [],
      path: [],
      turn_at: null,
      note: '',
      parts,
    };
    const calls = fakeFetch({
      'GET /api/v1/admin/sites/mex-tortuga': json({ ...old, maps: [drawnRef(map)] }),
    });
    const { target, app } = render({
      dive: fakeDiveAdmin({ site_id: 'mex-tortuga', map_annotation: drawn }),
      sites: [old],
    });
    expect(button(target, 'Remove route')).toBeDefined();
    await settle();
    expect(calls.filter((c) => c.url === '/api/v1/admin/sites/mex-tortuga')).toHaveLength(1);
    expect(target.querySelector('.route-editor .caption')?.textContent).toBe('Practice line');
    unmount(app);
  });

  it('draws again after the drawing was removed with the form, without a false conflict', async () => {
    const map = fakeMap({ id: 'm1', revision: 2 });
    const site = fakeSite({ id: 'mex-tortuga', maps: [drawnRef(map)] });
    const drawn = {
      map_id: 'm1',
      revision: 2,
      route: [],
      turn: null,
      pins: [{ id: 'p1', x: 0, y: 0, note: 'Old' }],
      path: [],
      turn_at: null,
      note: '',
    };
    const without = fakeDiveAdmin({ site_id: 'mex-tortuga', map_annotation: null });
    const calls = fakeFetch({
      'GET /api/v1/admin/dives/7': json(without),
      'PUT /api/v1/admin/dives/7': json(without),
      'PUT /api/v1/admin/dives/7/map-annotation': json(without),
    });
    const { target, app } = render({
      dive: fakeDiveAdmin({ site_id: 'mex-tortuga', map_annotation: drawn }),
      sites: [site],
    });
    button(target, 'Remove route').click();
    flushSync();
    saveButton(target).click();
    await settle();
    button(target, 'Draw on the map').click();
    flushSync();
    const frame = () => target.querySelector('dialog.map-frame') as HTMLElement;
    button(frame(), 'More').click();
    flushSync();
    type(frame().querySelector<HTMLInputElement>('.more input')!, 'Cold');
    button(frame(), 'Save').click();
    await settle();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.url)).toEqual([
      '/api/v1/admin/dives/7',
      '/api/v1/admin/dives/7/map-annotation',
    ]);
    unmount(app);
    localStorage.clear();
  });

  it('does not ask on a shallow navigation', () => {
    fakeFetch();
    vi.mocked(beforeNavigate).mockClear();
    const { target, app } = render({ dive: fakeDiveAdmin() });
    type(control(target, 'Title')!, 'Unsaved');
    const guard = vi.mocked(beforeNavigate).mock.calls[0][0];
    const cancel = vi.fn();
    guard({
      type: 'goto',
      shallow: true,
      to: { url: new URL('http://localhost/admin/dives') },
      cancel,
    } as never);
    expect(cancel).not.toHaveBeenCalled();
    unmount(app);
  });

  it('leaves on the back button by going back, not by adding a history entry', async () => {
    fakeFetch();
    vi.mocked(beforeNavigate).mockClear();
    vi.stubGlobal('confirm', () => true);
    const back = vi.spyOn(history, 'go').mockImplementation(() => {});
    const { target, app } = render({ dive: fakeDiveAdmin() });
    type(control(target, 'Title')!, 'Unsaved');
    const guard = vi.mocked(beforeNavigate).mock.calls[0][0];
    const cancel = vi.fn();
    guard({
      type: 'popstate',
      delta: -1,
      to: { url: new URL('http://localhost/admin/dives') },
      cancel,
    } as never);
    await settle();
    expect(cancel).toHaveBeenCalled();
    expect(back).toHaveBeenCalledWith(-1);
    expect(goto).not.toHaveBeenCalled();
    back.mockRestore();
    unmount(app);
  });

  it('writes no backup after the owner chose Leave', async () => {
    fakeFetch();
    vi.mocked(beforeNavigate).mockClear();
    vi.stubGlobal('confirm', () => true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
    const { target, app } = render({ dive: fakeDiveAdmin() });
    type(control(target, 'Title')!, 'Thrown away');
    vi.mocked(beforeNavigate).mock.calls[0][0]({
      type: 'link',
      willUnload: false,
      to: { url: new URL('http://localhost/admin/sites') },
      cancel: vi.fn(),
    } as never);
    await vi.waitFor(() => expect(goto).toHaveBeenCalled());
    vi.advanceTimersByTime(1000);
    expect(localStorage.getItem(backupKey(7))).toBeNull();
    unmount(app);
  });

  it('writes the backup at once when the page is hidden or left', () => {
    fakeFetch();
    const { target, app } = render({ dive: fakeDiveAdmin() });
    type(control(target, 'Title')!, 'Before the lock screen');
    expect(localStorage.getItem(backupKey(7))).toBeNull();
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(JSON.parse(localStorage.getItem(backupKey(7))!).form.title).toBe(
      'Before the lock screen',
    );
    state.mockRestore();
    type(control(target, 'Title')!, 'Before leaving');
    window.dispatchEvent(new Event('pagehide'));
    expect(JSON.parse(localStorage.getItem(backupKey(7))!).form.title).toBe('Before leaving');
    unmount(app);
  });
});

/** A button in the list footer of a combobox, after typing `query` into it. */
function footerButton(target: HTMLElement, label: string, query: string, text: string) {
  const search = control(target, label)!;
  search.focus();
  type(search, query);
  return [...target.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    b.textContent?.trim().startsWith(text),
  )!;
}

const openDialog = () => document.querySelector<HTMLDialogElement>('dialog[open]');

describe('DiveForm dialogs', () => {
  it('opens the new-site dialog like the site in the form: name, country, type and water', async () => {
    fakeFetch();
    const like = fakeSite({
      id: 'deu-hemmoor',
      name: 'Kreidesee Hemmoor',
      country: 'DEU',
      country_name: 'Germany',
      region: 'niedersachsen',
      site_type: 'quarry lake',
      water: 'fresh',
    });
    const { target, app } = render({
      dive: null,
      sites: [like],
      prefill: { site: 'deu-hemmoor' },
    });
    footerButton(target, 'Site', 'Hemmoor Nord', '+ New site').click();
    await settle();
    const dialog = openDialog()!;
    expect(dialog.querySelector('h2')?.textContent).toBe('New site');
    const select = (label: string) =>
      [...dialog.querySelectorAll('label')].find(
        (l) => l.textContent?.replace('*', '').trim() === label,
      )?.htmlFor;
    const value = (label: string) =>
      (document.getElementById(select(label)!) as HTMLInputElement | HTMLSelectElement).value;
    expect(value('Name')).toBe('Hemmoor Nord');
    expect(value('Country')).toBe('DEU');
    expect(value('Type')).toBe('quarry lake');
    expect(value('Water')).toBe('fresh');
    unmount(app);
  });

  it('starts a new site as a sea site when there is nothing to go by', async () => {
    fakeFetch();
    const { target, app } = render({ dive: null, sites: [] });
    footerButton(target, 'Site', 'Somewhere', '+ New site').click();
    await settle();
    const dialog = openDialog()!;
    const type = dialog.querySelector<HTMLSelectElement>('select[id$="-type"]')!;
    const water = dialog.querySelector<HTMLSelectElement>('select[id$="-water"]')!;
    expect(type.value).toBe('sea');
    expect(water.value).toBe('salt');
    unmount(app);
  });

  it('does not save with Ctrl-S while a dialog is open, and closes the dialog with Escape', async () => {
    const calls = fakeFetch();
    const { target, app } = render({ dive: fakeDiveAdmin() });
    footerButton(target, 'Site', 'Hemmoor', '+ New site').click();
    await settle();
    expect(openDialog()).not.toBeNull();
    key(document.body, { key: 's', ctrlKey: true });
    await settle();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    key(openDialog()!, { key: 'Escape' });
    await settle();
    expect(openDialog()).toBeNull();
    unmount(app);
  });

  it('opens the new-trip dialog prefilled with the name and the day of the dive', async () => {
    fakeFetch();
    const { target, app } = render({ dive: null, prefill: { date: '2026-02-08' } });
    footerButton(target, 'Trip', 'Hemmoor weekend', '+ New trip').click();
    await settle();
    const dialog = openDialog()!;
    expect(dialog.querySelector('h2')?.textContent).toBe('New trip');
    const [name, start, end] = [...dialog.querySelectorAll<HTMLInputElement>('input')];
    expect(name.value).toBe('Hemmoor weekend');
    expect(start.value).toBe('2026-02-08');
    expect(end.value).toBe('2026-02-08');
    expect(document.activeElement).toBe(name);
    button(dialog as unknown as HTMLElement, 'Cancel').click();
    await settle();
    expect(openDialog()).toBeNull();
    unmount(app);
  });
});

describe('DiveForm on a phone', () => {
  it('opens the keypad that fits each number, and a full keyboard where a minus is needed', () => {
    fakeFetch();
    const { target, app } = render({ dive: null });
    target.querySelector<HTMLButtonElement>('.tank-actions button')!.click();
    flushSync();
    const mode = (label: string) => control(target, label)!.getAttribute('inputmode');
    const tank = (field: string) =>
      target.querySelector(`#dl-dive-tanks-0-${field}`)!.getAttribute('inputmode');
    expect(mode('Number')).toBe('numeric');
    expect(mode('Duration (min)')).toBe('numeric');
    expect(mode('Max depth (m)')).toBe('decimal');
    expect(mode('Weights (kg)')).toBe('decimal');
    expect(mode('Safety stop (min)')).toBe('numeric');
    expect(mode('Thermocline (m)')).toBe('decimal');
    expect(mode('Visibility (m)')).toBe('numeric');
    expect(mode('Rating (1–5)')).toBe('numeric');
    expect(tank('volume_l')).toBe('decimal');
    expect(tank('o2_pct')).toBe('numeric');
    expect(tank('o2_measured_pct')).toBe('decimal');
    expect(tank('pressure_in_bar')).toBe('numeric');
    expect(mode('Air temp (°C)')).toBeNull();
    expect(mode('Water temp (°C)')).toBeNull();
    expect(mode('Surface interval')).toBeNull();
    unmount(app);
  });

  it('writes a surface interval typed as 1.15 as 1:15', () => {
    fakeFetch();
    const { target, app } = render({ dive: null });
    const interval = control(target, 'Surface interval')!;
    type(interval, '1.15');
    interval.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(interval.value).toBe('1:15');
    unmount(app);
  });

  it('offers the camera for photos and any file for other kinds', () => {
    fakeFetch();
    const { target, app } = render({ dive: null });
    const inputs = () => [...target.querySelectorAll<HTMLInputElement>('.photos input[type=file]')];
    expect(inputs().map((i) => [i.accept, i.getAttribute('capture')])).toEqual([
      ['image/jpeg,image/png,image/webp', null],
      ['image/jpeg,image/png,image/webp', 'environment'],
    ]);
    const kind = target.querySelector<HTMLSelectElement>('#dl-dive-queue-kind')!;
    kind.value = 'scan';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(inputs().map((i) => [i.accept, i.getAttribute('capture')])).toEqual([['', null]]);
    unmount(app);
  });
});

describe('DiveForm errors and site changes', () => {
  it('lists an error without a control of its own and focuses its section', async () => {
    fakeFetch({
      'PUT /api/v1/admin/dives/7': json(
        { detail: [{ loc: ['body', 'tags', 0], msg: 'Unknown tag' }] },
        422,
      ),
    });
    const { target, app } = render({ dive: fakeDiveAdmin() });
    saveButton(target).click();
    await settle();
    expect(sectionOpen(target, 'Conditions')).toBe(true);
    expect(document.activeElement?.tagName).toBe('SUMMARY');
    expect(document.activeElement?.textContent).toContain('Conditions');
    expect(target.querySelector('.save-bar')?.textContent).toContain('tags.0: Unknown tag');
    unmount(app);
  });

  it('asks for the cylinder of a filled tank row and drops a blank one', async () => {
    const calls = fakeFetch();
    const filled = { ...emptyTank('back'), cylinder: '', pressure_in_bar: 200 };
    const blank = { ...emptyTank('stage'), cylinder: '', volume_l: null };
    const { target, app } = render({ dive: fakeDiveAdmin({ tanks: [blank, filled] }) });
    saveButton(target).click();
    await settle();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
    expect(target.querySelectorAll('fieldset.tank')).toHaveLength(1);
    const cylinder = target.querySelector<HTMLInputElement>('#dl-dive-tanks-0-cylinder')!;
    expect(cylinder.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(cylinder);
    expect(target.textContent).toContain('Cylinder required');
    unmount(app);
  });

  it('drops the section and the route of the old site when another site is picked', async () => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const calls = fakeFetch();
    const map = fakeMap({ id: 'm1' });
    const sites = [
      fakeSite({
        id: 'mex-tortuga',
        slug: 'tortuga',
        name: 'Cenote Tortuga',
        maps: [drawnRef(map)],
      }),
      hemmoor(),
    ];
    const annotation = {
      map_id: 'm1',
      revision: 1,
      route: [{ from: 'a', to: 'b' }],
      turn: null,
      pins: [],
      path: [],
      turn_at: null,
      note: '',
    };
    const dive = fakeDiveAdmin({
      site_id: 'mex-tortuga',
      section: 'upstream',
      map_annotation: annotation,
    });
    const { target, app } = render({ dive, sites });
    pickSite(target, 'Hemmoor');
    expect(control(target, 'Section / line')!.value).toBe('');
    saveButton(target).click();
    await settle();
    const put = calls.find((c) => c.method === 'PUT')!;
    expect(put.body).toMatchObject({ site_id: 'deu-hemmoor', section: null, map_annotation: null });
    unmount(app);
  });

  it('keeps what was typed when the session has ended, and saves it after signing in', async () => {
    const answers = [json({ detail: 'Not signed in' }, 401), json({ detail: 'reached' }, 409)];
    const calls = fakeFetch({ 'POST /api/v1/admin/dives': () => answers.shift()!() });
    const { target, app } = render({
      dive: null,
      template: template(),
      prefill: { date: '2026-02-08' },
    });
    type(control(target, 'Duration (min)')!, '45');
    type(control(target, 'Max depth (m)')!, '18');
    saveButton(target).click();
    await settle();
    expect(target.textContent).toContain(
      'You are signed out. Your changes are kept in this browser. Sign in from another tab',
    );
    expect(control(target, 'Duration (min)')!.value).toBe('45');
    saveButton(target).click();
    await settle();
    const [first, second] = calls.filter((c) => c.method === 'POST');
    expect(second!.body).toEqual(first!.body);
    expect(second!.body).toMatchObject({ duration_min: 45, max_depth_m: 18 });
    unmount(app);
  });

  it.each([
    ['Dive #8 already exists', true],
    ['dives/00008.md exists already but is not in use', false],
  ])(
    'after a save without an answer, "%s" may mean that it arrived: %s',
    async (detail, arrived) => {
      const answers = [
        () => {
          throw new TypeError('Failed to fetch');
        },
        json({ detail }, 409),
      ];
      fakeFetch({ 'POST /api/v1/admin/dives': () => answers.shift()!() });
      const { target, app } = render({
        dive: null,
        template: template(),
        prefill: { date: '2026-02-08' },
      });
      type(control(target, 'Duration (min)')!, '45');
      type(control(target, 'Max depth (m)')!, '18');
      for (const said of ['No connection', detail]) {
        saveButton(target).click();
        await settle();
        expect(target.textContent).toContain(said);
      }
      expect(target.textContent?.includes('probably did arrive')).toBe(arrived);
      unmount(app);
    },
  );

  it('keeps the section the template fills in with the site', () => {
    fakeFetch();
    const { target, app } = render({
      dive: null,
      sites: [tortuga()],
      template: template(),
      prefill: { date: '2026-02-08' },
    });
    button(target, 'Same as previous dive').click();
    flushSync();
    expect(control(target, 'Section / line')!.value).toBe('upstream');
    unmount(app);
  });

  it('adds a person once, however often the button is tapped', async () => {
    const created = deferred<Response>();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push(`${init.method ?? 'GET'} ${url}`);
        return created.promise;
      }),
    );
    const { target, app } = render({ dive: null });
    const add = footerButton(target, 'Buddies', 'Jan Peters', 'Add person');
    add.click();
    flushSync();
    add.click();
    created.resolve(
      new Response(
        JSON.stringify({ ...anna, id: 'jan', slug: 'jan', name: 'Jan', first_name: 'Jan' }),
      ),
    );
    await settle();
    expect(calls.filter((c) => c.startsWith('POST'))).toHaveLength(1);
    unmount(app);
  });
});

describe('DiveForm saving while a buddy is being added', () => {
  const PEOPLE = 'POST /api/v1/admin/people';
  const jan = { ...anna, id: 'jan', slug: 'jan', name: 'Jan', first_name: 'Jan' };

  async function saveWhileAdding(save: string, answer: Response) {
    const created = deferred<Response>();
    const calls = fakeFetch({ [PEOPLE]: () => created.promise as unknown as Response });
    const { target, app } = render({ dive: fakeDiveAdmin() });
    footerButton(target, 'Buddies', 'Jan Peters', 'Add person').click();
    flushSync();
    button(target, save).click();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([PEOPLE]);
    created.resolve(answer);
    await settle();
    await settle();
    return { calls, target, app };
  }

  it.each(['Save', 'Save as draft'])('waits with %s until the buddy is there', async (save) => {
    const { calls, app } = await saveWhileAdding(save, new Response(JSON.stringify(jan)));
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PUT']);
    expect(calls[1].body!.people_ids).toEqual(['jan']);
    unmount(app);
  });

  it('does not save, and says so by the Save button, when adding failed', async () => {
    const { calls, target, app } = await saveWhileAdding(
      'Save',
      new Response('{"detail":"Person jan_peters already exists"}', { status: 409 }),
    );
    expect(calls).toHaveLength(1);
    expect(target.querySelector('.save-bar .error')!.textContent).toBe(
      'Dive not saved: Jan Peters could not be added (Person jan_peters already exists). Add them again, or save without them.',
    );
    saveButton(target).click();
    await settle();
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PUT']);
    unmount(app);
  });
});

describe('DiveForm asks buddies to sign', () => {
  const kim = {
    ...anna,
    id: 'kim_de_boer',
    slug: 'kim',
    name: 'Kim',
    first_name: 'Kim',
    email: 'kim@example.com',
  } as PersonPrivate;
  const robin = {
    ...anna,
    id: 'robin',
    slug: 'robin',
    name: 'Robin',
    first_name: 'Robin',
    email: null,
  } as PersonPrivate;
  const people = [kim, robin];
  const SIGN = 'POST /api/v1/admin/dives/7/sign-requests';
  const signRequest = (person: string, state: string, sent_at: string | null = null) => ({
    person,
    state,
    sent_at,
    expires_at: sent_at ? '2026-11-01T10:00:00Z' : null,
    signed_at: null,
  });
  const askBox = (target: HTMLElement) =>
    [...target.querySelectorAll<HTMLLabelElement>('.save-bar label')]
      .find((l) => l.textContent?.trim() === 'E-mail buddies to sign')
      ?.querySelector('input') ?? null;
  const tick = (input: HTMLInputElement) => {
    input.click();
    flushSync();
  };

  it('offers the box only with buddies and not on a draft', () => {
    const none = render({ dive: fakeDiveAdmin(), people });
    expect(askBox(none.target)).toBeNull();
    unmount(none.app);
    const draft = render({
      dive: fakeDiveAdmin({ people_ids: ['kim_de_boer'], visibility: 'draft' }),
      people,
    });
    expect(askBox(draft.target)).toBeNull();
    unmount(draft.app);
    const { target, app } = render({
      dive: fakeDiveAdmin({ people_ids: ['kim_de_boer'] }),
      people,
    });
    expect(askBox(target)).not.toBeNull();
    expect(askBox(target)!.checked).toBe(false);
    unmount(app);
  });

  it('remembers the box for new dives in localStorage', async () => {
    const first = render({ dive: null, prefill: { person: 'kim' }, people });
    tick(askBox(first.target)!);
    expect(localStorage.getItem('dl-dive-ask-buddies')).toBe('1');
    unmount(first.app);
    const again = render({ dive: null, prefill: { person: 'kim' }, people });
    await settle();
    expect(askBox(again.target)!.checked).toBe(true);
    tick(askBox(again.target)!);
    expect(localStorage.getItem('dl-dive-ask-buddies')).toBe('0');
    unmount(again.app);
  });

  it('mails nobody when an old dive is corrected, whatever is remembered for new dives', async () => {
    localStorage.setItem('dl-dive-ask-buddies', '1');
    const calls = fakeFetch();
    const { target, app } = render({
      dive: fakeDiveAdmin({ people_ids: ['kim_de_boer'], date: '2022-05-01' }),
      people,
    });
    await settle();
    expect(askBox(target)!.checked).toBe(false);
    type(control(target, 'Title')!, 'Spelling corrected');
    saveButton(target).click();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['PUT /api/v1/admin/dives/7']);
    unmount(app);
  });

  it('leaves what is remembered alone when the box is switched on an existing dive', async () => {
    for (const remembered of ['0', '1']) {
      localStorage.setItem('dl-dive-ask-buddies', remembered);
      const { target, app } = render({
        dive: fakeDiveAdmin({ people_ids: ['kim_de_boer'] }),
        people,
      });
      await settle();
      tick(askBox(target)!);
      expect(askBox(target)!.checked).toBe(true);
      expect(localStorage.getItem('dl-dive-ask-buddies')).toBe(remembered);
      tick(askBox(target)!);
      expect(localStorage.getItem('dl-dive-ask-buddies')).toBe(remembered);
      unmount(app);
    }
  });

  it('names the buddies without an e-mail address, with only the button to add one', () => {
    const { target, app } = render({
      dive: fakeDiveAdmin({ people_ids: ['kim_de_boer', 'robin'] }),
      people,
    });
    tick(askBox(target)!);
    const hint = target.querySelector('#dl-dive-ask-hint')!;
    expect(hint.textContent?.replace(/\s+/g, ' ')).toBe(
      'No e-mail address for Robin, so not asked.',
    );
    expect(target.querySelector('.save-bar a[href^="/admin/people"]')).toBeNull();
    expect(button(target, 'Add address for Robin')).toBeDefined();
    expect(askBox(target)!.getAttribute('aria-describedby')).toBe('dl-dive-ask-hint');
    unmount(app);
  });

  it('asks after creating a dive with the box ticked, and says whom it mailed', async () => {
    localStorage.setItem('dl-dive-ask-buddies', '1');
    const show = vi.spyOn(toast, 'show');
    const calls = fakeFetch({
      [SIGN]: json({
        sent: ['kim'],
        skipped: [],
        sign_requests: [signRequest('kim', 'open', '2026-10-25T10:00:00Z')],
      }),
    });
    const { target, app } = render({ dive: null, prefill: { person: 'kim' }, people });
    await settle();
    type(control(target, 'Duration (min)')!, '45');
    type(control(target, 'Max depth (m)')!, '18');
    saveButton(target).click();
    await settle();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST /api/v1/admin/dives', SIGN]);
    expect(calls[0].body).toMatchObject({ people_ids: ['kim_de_boer'], buddy_notes: [] });
    expect(calls[1].body).toEqual({ people: null, resend: false });
    expect(show).toHaveBeenCalledWith({ kind: 'success', message: 'Sent to Kim' });
    expect(goto).toHaveBeenCalledWith('/admin/dives/7', { refreshAll: true });
    show.mockRestore();
    unmount(app);
  });

  it('mails nobody already asked on a later save', async () => {
    const show = vi.spyOn(toast, 'show');
    const calls = fakeFetch({
      [SIGN]: json({
        sent: [],
        skipped: [{ person: 'kim', reason: 'open' }],
        sign_requests: [signRequest('kim', 'open', '2026-10-25T10:00:00Z')],
      }),
    });
    const { target, app } = render({
      dive: fakeDiveAdmin({ people_ids: ['kim_de_boer'] }),
      people,
    });
    await settle();
    tick(askBox(target)!);
    saveButton(target).click();
    await settle();
    expect(calls.filter((c) => `${c.method} ${c.url}` === SIGN)).toHaveLength(1);
    expect(show).toHaveBeenCalledWith({
      kind: 'info',
      message: 'Nobody new to ask; Kim was already asked',
    });
    show.mockRestore();
    unmount(app);
  });

  it('asks nobody without the box', async () => {
    const calls = fakeFetch();
    const { target, app } = render({
      dive: fakeDiveAdmin({ people_ids: ['kim_de_boer'] }),
      people,
    });
    await settle();
    saveButton(target).click();
    await settle();
    expect(calls.map((c) => c.method)).toEqual(['PUT']);
    unmount(app);
  });

  it('asks before Save & new leaves for the next dive', async () => {
    const calls = fakeFetch({
      [SIGN]: json({ sent: ['kim'], skipped: [], sign_requests: [] }),
    });
    const { target, app } = render({
      dive: fakeDiveAdmin({ people_ids: ['kim_de_boer'] }),
      people,
    });
    await settle();
    tick(askBox(target)!);
    button(target, 'Save & new').click();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['PUT /api/v1/admin/dives/7', SIGN]);
    expect(goto).toHaveBeenCalledWith('/admin/dives/new?date=2026-02-08', { refreshAll: true });
    unmount(app);
  });

  describe('when the browser blocks storage', () => {
    const blockedStorage = (): Storage => {
      const denied = () => {
        throw new DOMException('blocked', 'SecurityError');
      };
      return {
        get length(): number {
          return denied();
        },
        clear: denied,
        getItem: denied,
        key: denied,
        removeItem: denied,
        setItem: denied,
      };
    };

    beforeEach(() => {
      vi.stubGlobal('localStorage', blockedStorage());
      writeFlag('dl-dive-ask-buddies', false);
    });

    it('shows the box unticked, lets it be ticked and still asks', async () => {
      const calls = fakeFetch({ [SIGN]: json({ sent: ['kim'], skipped: [], sign_requests: [] }) });
      const { target, app } = render({
        dive: fakeDiveAdmin({ people_ids: ['kim_de_boer'] }),
        people,
      });
      await settle();
      expect(askBox(target)!.checked).toBe(false);
      tick(askBox(target)!);
      expect(askBox(target)!.checked).toBe(true);
      saveButton(target).click();
      await settle();
      expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['PUT /api/v1/admin/dives/7', SIGN]);
      unmount(app);
    });

    it('keeps the choice for the next form of the session, as after Save & new', async () => {
      const first = render({ dive: null, prefill: { person: 'kim' }, people });
      await settle();
      tick(askBox(first.target)!);
      unmount(first.app);
      const next = render({ dive: null, prefill: { person: 'kim' }, people });
      await settle();
      expect(askBox(next.target)!.checked).toBe(true);
      unmount(next.app);
    });
  });

  it('is unticked in a form opened after the box was switched off', async () => {
    localStorage.setItem('dl-dive-ask-buddies', '1');
    const first = render({ dive: null, prefill: { person: 'kim' }, people });
    await settle();
    tick(askBox(first.target)!);
    unmount(first.app);
    const next = render({ dive: null, prefill: { person: 'kim' }, people });
    await settle();
    expect(askBox(next.target)!.checked).toBe(false);
    unmount(next.app);
  });

  it('does not ask when the dive is saved as a draft', async () => {
    const calls = fakeFetch();
    const { target, app } = render({
      dive: fakeDiveAdmin({ people_ids: ['kim_de_boer'] }),
      people,
    });
    await settle();
    tick(askBox(target)!);
    button(target, 'Save as draft').click();
    await settle();
    expect(calls.map((c) => c.method)).toEqual(['PUT']);
    unmount(app);
  });
});

describe('DiveForm buddy notes section', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-28T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  const kim = {
    ...anna,
    id: 'kim_de_boer',
    slug: 'kim',
    name: 'Kim',
    first_name: 'Kim',
    email: 'kim@example.com',
  } as PersonPrivate;
  const alex = {
    ...anna,
    id: 'alex',
    slug: 'alex',
    name: 'Alex',
    first_name: 'Alex',
    email: 'alex@example.com',
  } as PersonPrivate;
  const note = {
    person: 'kim',
    comment: 'Cold feet',
    strokes: [
      [
        [10, 10],
        [40, 30],
      ],
    ],
    signed_at: '2026-10-27T19:40:00+02:00',
    public: true,
  };
  const signed = () =>
    fakeDiveAdmin({
      people_ids: ['kim_de_boer', 'alex'],
      buddy_notes: [note],
      sign_requests: [
        {
          person: 'kim',
          state: 'signed',
          sent_at: '2026-10-25T10:00:00Z',
          expires_at: '2026-11-01T10:00:00Z',
          signed_at: note.signed_at,
        },
        {
          person: 'alex',
          state: 'open',
          sent_at: '2026-10-25T10:00:00Z',
          expires_at: '2099-11-01T10:00:00Z',
          signed_at: null,
        },
      ],
    } as never);
  const rows = (target: HTMLElement) => [
    ...target.querySelectorAll<HTMLLIElement>('.dl-buddy-notes-panel li'),
  ];

  it('lists each buddy with the request state, the signature and the comment', () => {
    const { target, app } = render({ dive: signed(), people: [kim, alex] });
    const [first, second] = rows(target);
    expect(first.textContent).toContain('signed on 27 October');
    expect(first.querySelector('svg[aria-label="Signature of Kim"] path')!.getAttribute('d')).toBe(
      'M10 10 L40 30',
    );
    expect(first.textContent).toContain('“Cold feet”');
    expect(second.textContent).toContain('asked on 25 October, expires on 1 November 2099');
    const summary = [...target.querySelectorAll('summary')].find((s) =>
      s.textContent?.includes('Buddy notes'),
    )!;
    expect(summary.textContent).toContain('1');
    unmount(app);
  });

  it('saves the public switch with the form, by slug', async () => {
    const calls = fakeFetch();
    const { target, app } = render({ dive: signed(), people: [kim, alex] });
    const toggle = rows(target)[0].querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(toggle.checked).toBe(true);
    toggle.click();
    flushSync();
    expect(target.querySelector('.save-bar .unsaved')).not.toBeNull();
    saveButton(target).click();
    await settle();
    expect(calls.find((c) => c.method === 'PUT')!.body!.buddy_notes).toEqual([
      { person: 'kim', public: false },
    ]);
    unmount(app);
  });

  it('sends no notes on a save that leaves them alone', async () => {
    const calls = fakeFetch();
    const { target, app } = render({ dive: signed(), people: [kim, alex] });
    saveButton(target).click();
    await settle();
    expect(calls.find((c) => c.method === 'PUT')!.body!.buddy_notes).toBeNull();
    unmount(app);
  });

  it('deletes a note through its endpoint without leaving unsaved changes', async () => {
    vi.stubGlobal('confirm', () => true);
    vi.mocked(refreshAll).mockClear();
    const calls = fakeFetch({
      'DELETE /api/v1/admin/dives/7/buddy-notes/kim': () => new Response(null, { status: 204 }),
    });
    const { target, app } = render({ dive: signed(), people: [kim, alex] });
    button(rows(target)[0], "Delete Kim's note").click();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'DELETE /api/v1/admin/dives/7/buddy-notes/kim',
    ]);
    expect(rows(target)[0].querySelector('svg')).toBeNull();
    expect(rows(target)[0].textContent).toContain('asked on 25 October');
    expect(target.querySelector('.save-bar .unsaved')).toBeNull();
    expect(refreshAll).toHaveBeenCalled();
    saveButton(target).click();
    await settle();
    expect(calls.find((c) => c.method === 'PUT')!.body!.buddy_notes).toBeNull();
    unmount(app);
  });

  it('resends a new link to one buddy', async () => {
    const show = vi.spyOn(toast, 'show');
    const calls = fakeFetch({
      'POST /api/v1/admin/dives/7/sign-requests': json({
        sent: ['alex'],
        skipped: [],
        sign_requests: [
          {
            person: 'alex',
            state: 'open',
            sent_at: '2026-10-28T10:00:00Z',
            expires_at: '2099-11-04T10:00:00Z',
            signed_at: null,
          },
        ],
      }),
    });
    const { target, app } = render({ dive: signed(), people: [kim, alex] });
    button(rows(target)[1], 'Resend to Alex').click();
    await settle();
    expect(calls[0].body).toEqual({ people: ['alex'], resend: true });
    expect(rows(target)[1].textContent).toContain('asked on 28 October');
    expect(show).toHaveBeenCalledWith({ kind: 'success', message: 'Sent to Alex again' });
    show.mockRestore();
    unmount(app);
  });

  it('withdraws an open request', async () => {
    vi.stubGlobal('confirm', () => true);
    const calls = fakeFetch({
      'DELETE /api/v1/admin/dives/7/sign-requests/alex': () => new Response(null, { status: 204 }),
    });
    const { target, app } = render({ dive: signed(), people: [kim, alex] });
    vi.mocked(refreshAll).mockClear();
    button(rows(target)[1], 'Withdraw the request to Alex').click();
    await settle();
    expect(refreshAll).toHaveBeenCalledOnce();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'DELETE /api/v1/admin/dives/7/sign-requests/alex',
    ]);
    expect(rows(target)[1].textContent).toContain('not asked');
    expect(button(rows(target)[1], 'Resend to Alex')).toBeUndefined();
    unmount(app);
  });

  it('is not there on a new dive or a dive without buddies', () => {
    const fresh = render({ dive: null, prefill: { person: 'kim' }, people: [kim] });
    expect(fresh.target.querySelector('.dl-buddy-notes-panel')).toBeNull();
    unmount(fresh.app);
    const alone = render({ dive: fakeDiveAdmin(), people: [kim] });
    expect(alone.target.querySelector('.dl-buddy-notes-panel')).toBeNull();
    unmount(alone.app);
  });
});

describe('DiveForm e-mail address of a buddy', () => {
  const robin = {
    ...anna,
    id: 'robin_smit',
    slug: 'robin',
    name: 'Rob',
    first_name: 'Robin',
    last_name: 'Smit',
    alias: 'Rob',
    aliases: ['R. Smit'],
    email: null,
    display: 'full',
    notes: 'old note',
    avatar_url: null,
    dives: 1,
  } as PersonPrivate;
  const PAGE = 'GET /api/v1/dive/people/robin';
  const PUT = 'PUT /api/v1/admin/people/robin_smit';
  const stored = {
    person: { bio_md: 'Loves *wrecks*.', private: { ...robin, notes: 'new note' } },
  };
  const saved = { ...robin, notes: 'new note', email: 'robin@example.com' };
  const routes = { [PAGE]: json(stored), [PUT]: json(saved) };
  const dive = (overrides = {}) =>
    fakeDiveAdmin({
      people_ids: ['robin_smit'],
      sign_requests: [
        { person: 'robin', state: 'no_email', sent_at: null, expires_at: null, signed_at: null },
      ],
      ...overrides,
    } as never);
  const panel = (target: HTMLElement) =>
    target.querySelector<HTMLElement>('.dl-buddy-notes-panel')!;
  const input = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[type="email"]')!;
  const enter = (el: HTMLElement) =>
    el.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );

  beforeEach(() => localStorage.setItem('dl-dive-ask-buddies', '1'));
  afterEach(() => vi.restoreAllMocks());

  it('saves it from the panel with every other field as stored now, and mails nobody', async () => {
    const calls = fakeFetch(routes);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    type(control(target, 'Title')!, 'Not saved yet');
    const field = input(panel(target));
    expect(field.autocomplete).toBe('off');
    expect(field.labels![0].textContent?.trim()).toBe('E-mail address for Robin');
    field.focus();
    type(field, 'robin@example.com');
    button(panel(target), 'Save address for Robin').click();
    await settle();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([PAGE, PUT]);
    expect(calls[1].body).toEqual({
      first_name: 'Robin',
      last_name: 'Smit',
      alias: 'Rob',
      aliases: ['R. Smit'],
      email: 'robin@example.com',
      display: 'full',
      notes: 'new note',
      bio_md: 'Loves *wrecks*.',
    });
    expect(input(target)).toBeNull();
    expect(panel(target).textContent).toContain('not asked');
    expect(document.activeElement).toBe(button(panel(target), 'Ask Robin to sign'));
    expect(target.querySelector('#dl-dive-ask-hint')).toBeNull();
    expect(control(target, 'Title')!.value).toBe('Not saved yet');
    expect(target.querySelector('.save-bar .unsaved')).not.toBeNull();
    unmount(app);
  });

  it('saves it from the hint of a new dive with Enter, without saving the dive', async () => {
    const calls = fakeFetch(routes);
    const { target, app } = render({ dive: null, prefill: { person: 'robin' }, people: [robin] });
    await settle();
    button(target, 'Add address for Robin').click();
    await settle();
    const field = input(target.querySelector<HTMLElement>('.save-bar')!);
    expect(document.activeElement).toBe(field);
    type(field, 'robin@example.com');
    enter(field);
    await settle();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([PAGE, PUT]);
    expect(target.querySelector('#dl-dive-ask-hint')).toBeNull();
    expect(document.activeElement).toBe(target.querySelector('.save-bar .ask input'));
    unmount(app);
  });

  it('gives the focus back when the hint is cancelled', async () => {
    const { target, app } = render({ dive: null, prefill: { person: 'robin' }, people: [robin] });
    await settle();
    button(target, 'Add address for Robin').click();
    await settle();
    button(target, 'Cancel').click();
    await settle();
    expect(document.activeElement).toBe(button(target, 'Add address for Robin'));
    unmount(app);
  });

  it('refuses an empty or malformed address without a request', async () => {
    const calls = fakeFetch(routes);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    const field = input(panel(target));
    enter(field);
    await settle();
    expect(panel(target).querySelector('.dl-field-error')!.textContent).toContain(
      'Type an e-mail address',
    );
    type(field, 'robin at home');
    enter(field);
    await settle();
    expect(panel(target).querySelector('.dl-field-error')!.textContent).toContain(
      'This is not an e-mail address',
    );
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field);
    expect(calls).toEqual([]);
    unmount(app);
  });

  it("shows the server's error at the field and keeps what was typed", async () => {
    fakeFetch({
      ...routes,
      [PUT]: json({ detail: [{ loc: ['body', 'email'], msg: 'Too long' }] }, 422),
    });
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    const field = input(panel(target));
    type(field, 'robin@example.com');
    button(panel(target), 'Save address for Robin').click();
    await settle();
    await settle();
    expect(panel(target).querySelector('.dl-field-error')!.textContent).toContain('Too long');
    expect(field.value).toBe('robin@example.com');
    unmount(app);
  });

  it('writes nothing when the page answers as to a visitor', async () => {
    const calls = fakeFetch({
      ...routes,
      [PAGE]: json({ person: { bio_md: '', private: null } }),
    });
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    type(input(panel(target)), 'robin@example.com');
    button(panel(target), 'Save address for Robin').click();
    await settle();
    await settle();
    expect(calls.map((c) => c.method)).toEqual(['GET']);
    expect(panel(target).querySelector('.dl-field-error')!.textContent).toContain(
      'You are signed out',
    );
    unmount(app);
  });

  const sam = {
    ...robin,
    id: 'sam',
    slug: 'sam',
    name: 'Sam',
    first_name: 'Sam',
  } as PersonPrivate;
  const SIGN = 'POST /api/v1/admin/dives/7/sign-requests';
  const asked = (slug = 'robin') => ({
    person: slug,
    state: 'open',
    sent_at: '2026-10-25T10:00:00Z',
    expires_at: '2099-11-01T10:00:00Z',
    signed_at: null,
  });
  const sent = json({ sent: ['robin'], skipped: [], sign_requests: [asked()] });
  const bar = (target: HTMLElement) => target.querySelector<HTMLElement>('.save-bar')!;
  const askBox = (target: HTMLElement) =>
    bar(target).querySelector<HTMLInputElement>('.ask input')!;
  const named = (calls: Call[]) => calls.map((c) => `${c.method} ${c.url}`);
  const newDive = (people = [robin]) =>
    render({ dive: null, prefill: { person: 'robin' }, people });
  const leaves = () => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return !e.defaultPrevented;
  };

  it('saves a typed address with the dive: address, dive, then the mail', async () => {
    const calls = fakeFetch({ ...routes, [SIGN]: sent });
    const { target, app } = newDive();
    await settle();
    type(control(target, 'Duration (min)')!, '45');
    type(control(target, 'Max depth (m)')!, '18');
    button(target, 'Add address for Robin').click();
    type(input(bar(target)), 'robin@example.com');
    saveButton(target).click();
    for (let i = 0; i < 4; i++) await settle();
    expect(named(calls)).toEqual([PAGE, PUT, 'POST /api/v1/admin/dives', SIGN]);
    unmount(app);
  });

  it('saves a typed address before Save as draft hides its field', async () => {
    const calls = fakeFetch(routes);
    const { target, app } = newDive();
    await settle();
    type(control(target, 'Duration (min)')!, '45');
    type(control(target, 'Max depth (m)')!, '18');
    button(target, 'Add address for Robin').click();
    type(input(bar(target)), 'robin@example.com');
    button(target, 'Save as draft').click();
    for (let i = 0; i < 4; i++) await settle();
    expect(named(calls)).toEqual([PAGE, PUT, 'POST /api/v1/admin/dives']);
    unmount(app);
  });

  it('waits for an address that is being saved, and saves it once', async () => {
    let answer: (response: Response) => void = () => {};
    const calls = fakeFetch({
      ...routes,
      [PUT]: () => new Promise<Response>((done) => (answer = done)) as unknown as Response,
    });
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    type(input(panel(target)), 'robin@example.com');
    button(panel(target), 'Save address for Robin').click();
    await settle();
    saveButton(target).click();
    await settle();
    expect(named(calls)).toEqual([PAGE, PUT]);
    answer(json(saved)());
    await settle();
    await settle();
    expect(named(calls)).toEqual([PAGE, PUT, 'PUT /api/v1/admin/dives/7']);
    unmount(app);
  });

  it('does not save the dive with a malformed address, and shows the field in a closed panel', async () => {
    const calls = fakeFetch(routes);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    const field = input(panel(target));
    type(field, 'robin at home');
    expect(panel(target).closest('details')!.open).toBe(false);
    saveButton(target).click();
    await settle();
    await settle();
    expect(calls).toEqual([]);
    expect(panel(target).closest('details')!.open).toBe(true);
    expect(panel(target).querySelector('.dl-field-error')!.textContent).toContain(
      'This is not an e-mail address',
    );
    expect(document.activeElement).toBe(field);
    expect(bar(target).querySelector('.error')!.textContent).toBe(
      'Dive not saved: check the e-mail address for Robin.',
    );
    expect(saveButton(target).disabled).toBe(false);
    type(field, 'robin@example.com');
    saveButton(target).click();
    for (let i = 0; i < 4; i++) await settle();
    expect(named(calls)).toEqual([PAGE, PUT, 'PUT /api/v1/admin/dives/7']);
    expect(bar(target).querySelector('.error')).toBeNull();
    unmount(app);
  });

  it('saves the dive when a buddy leaves it while another address is being saved', async () => {
    let answer: (response: Response) => void = () => {};
    const calls = fakeFetch({
      ...routes,
      [PUT]: () => new Promise<Response>((done) => (answer = done)) as unknown as Response,
    });
    const { target, app } = render({
      dive: { ...dive(), people_ids: ['robin_smit', 'sam'] },
      people: [robin, sam],
    });
    await settle();
    const fields = [...panel(target).querySelectorAll<HTMLInputElement>('input[type="email"]')];
    expect(fields).toHaveLength(2);
    type(fields[0], 'robin@example.com');
    type(fields[1], 'sam at home');
    saveButton(target).click();
    await settle();
    expect(named(calls)).toEqual([PAGE, PUT]);
    target.querySelector<HTMLButtonElement>('button[aria-label="Remove Sam"]')!.click();
    await settle();
    answer(json(saved)());
    for (let i = 0; i < 4; i++) await settle();
    expect(named(calls)).toEqual([PAGE, PUT, 'PUT /api/v1/admin/dives/7']);
    unmount(app);
  });

  it('does not save the dive when the server refuses the address', async () => {
    const calls = fakeFetch({ ...routes, [PUT]: json({ detail: 'No such mailbox' }, 422) });
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    type(input(panel(target)), 'robin@example.com');
    saveButton(target).click();
    for (let i = 0; i < 3; i++) await settle();
    expect(named(calls)).toEqual([PAGE, PUT]);
    expect(panel(target).querySelector('.dl-field-error')!.textContent).toContain(
      'No such mailbox',
    );
    unmount(app);
  });

  it('counts a typed address as an unsaved change, but keeps it out of the backup', async () => {
    fakeFetch(routes);
    vi.mocked(beforeNavigate).mockClear();
    vi.stubGlobal('confirm', () => false);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    expect(leaves()).toBe(true);
    const field = input(panel(target));
    type(field, 'robin@example.com');
    expect(target.querySelector('.save-bar .unsaved')).not.toBeNull();
    expect(leaves()).toBe(false);
    const cancel = vi.fn();
    vi.mocked(beforeNavigate).mock.calls[0][0]({
      type: 'link',
      to: { url: new URL('http://localhost/admin/dives') },
      cancel,
    } as never);
    expect(cancel).toHaveBeenCalled();
    window.dispatchEvent(new Event('pagehide'));
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('robin@');
    type(field, '');
    expect(target.querySelector('.save-bar .unsaved')).toBeNull();
    unmount(app);
  });

  it('keeps a half-typed address when another field is opened, each focused in the tap', async () => {
    const { target, app } = render({
      dive: dive({ people_ids: ['robin_smit', 'sam'], sign_requests: [] }),
      people: [robin, sam],
    });
    await settle();
    askBox(target).click();
    flushSync();
    button(target, 'Add address for Robin').click();
    const first = input(bar(target));
    expect(document.activeElement).toBe(first);
    type(first, 'robin@exa');
    button(target, 'Add address for Sam').click();
    const fields = [...bar(target).querySelectorAll<HTMLInputElement>('input[type="email"]')];
    expect(fields.map((f) => f.value)).toEqual(['robin@exa', '']);
    expect(document.activeElement).toBe(fields[1]);
    unmount(app);
  });

  it('forgets what was typed on Cancel', async () => {
    const { target, app } = newDive();
    await settle();
    button(target, 'Add address for Robin').click();
    type(input(bar(target)), 'robin@exa');
    button(target, 'Cancel').click();
    await settle();
    button(target, 'Add address for Robin').click();
    expect(input(bar(target)).value).toBe('');
    unmount(app);
  });

  it('keeps the request of a buddy whose slug changes with the save', async () => {
    fakeFetch({ ...routes, [PUT]: json({ ...saved, slug: 'rob' }) });
    const { target, app } = render({ dive: dive({ sign_requests: [asked()] }), people: [robin] });
    await settle();
    type(input(panel(target)), 'robin@example.com');
    button(panel(target), 'Save address for Robin').click();
    await settle();
    await settle();
    expect(input(panel(target))).toBeNull();
    expect(panel(target).textContent).toContain('asked on 25 October');
    unmount(app);
  });

  it('writes nothing when the page is of another person by now', async () => {
    const calls = fakeFetch({
      ...routes,
      [PAGE]: json({ person: { bio_md: '', private: { ...robin, id: 'robin_other' } } }),
    });
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    type(input(panel(target)), 'robin@example.com');
    button(panel(target), 'Save address for Robin').click();
    await settle();
    await settle();
    expect(named(calls)).toEqual([PAGE]);
    expect(panel(target).querySelector('.dl-field-error')!.textContent).toContain(
      'Robin was changed elsewhere',
    );
    unmount(app);
  });

  it('moves on to Ask on an iPhone, which leaves the focus on the page frame', async () => {
    fakeFetch(routes);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    type(input(panel(target)), 'robin@example.com');
    target.tabIndex = -1;
    target.focus();
    button(panel(target), 'Save address for Robin').click();
    await settle();
    await settle();
    expect(document.activeElement).toBe(button(panel(target), 'Ask Robin to sign'));
    unmount(app);
  });

  it('leaves the focus in the field the owner went on to', async () => {
    fakeFetch(routes);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    type(input(panel(target)), 'robin@example.com');
    button(panel(target), 'Save address for Robin').click();
    control(target, 'Title')!.focus();
    await settle();
    await settle();
    expect(input(panel(target))).toBeNull();
    expect(document.activeElement).toBe(control(target, 'Title'));
    unmount(app);
  });

  it('brings a refused address in the panel in sight above the save bar', async () => {
    fakeFetch(routes);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    const field = input(panel(target));
    type(field, 'robin at home');
    vi.mocked(reveal).mockClear();
    saveButton(target).click();
    await settle();
    expect(reveal).toHaveBeenCalledWith(field.closest('.dl-field'), bar(target));
    unmount(app);
  });

  it('brings a refused address by the Save button in sight, with the message there already', async () => {
    fakeFetch(routes);
    const { target, app } = newDive();
    await settle();
    button(target, 'Add address for Robin').click();
    const field = input(bar(target));
    type(field, 'robin at home');
    let message = '';
    vi.mocked(reveal).mockClear();
    vi.mocked(reveal).mockImplementationOnce(() => {
      message = bar(target).querySelector(':scope > .error')?.textContent ?? '';
    });
    saveButton(target).click();
    await settle();
    expect(reveal).toHaveBeenCalledWith(field.closest('.dl-field'), null);
    expect(message).toBe('Dive not saved: check the e-mail address for Robin.');
    unmount(app);
  });

  it('opens the panel for the link in the mail about a signature', async () => {
    const url = page.url;
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this.id);
    };
    Object.assign(page, { url: new URL('http://localhost/admin/dives/7#buddy-notes') });
    localStorage.setItem('dl-disclosure:dive-form-buddy-notes', '0');
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    expect(panel(target).closest('details')!.open).toBe(true);
    expect(scrolled).toEqual(['buddy-notes']);
    Object.assign(page, { url });
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    unmount(app);
  });

  it('moves on without scrolling after a save, and scrolls to an error', async () => {
    fakeFetch(routes);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    const field = input(panel(target));
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    enter(field);
    await settle();
    expect(focus.mock.calls).toEqual([[]]);
    focus.mockClear();
    type(field, 'robin@example.com');
    enter(field);
    await settle();
    await settle();
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    unmount(app);
  });

  it('opens the panel when the tick box really sent a request, now and on the next visit', async () => {
    const closed = 'dl-buddy-notes-closed:7';
    const mailable = { ...robin, email: 'robin@example.com' };
    for (const [answer, opens] of [
      [json({ sent: [], skipped: [], sign_requests: [] }), false],
      [sent, true],
    ] as const) {
      sessionStorage.setItem(closed, '1');
      fakeFetch({ [SIGN]: answer });
      const { target, app } = render({ dive: dive(), people: [mailable] });
      await settle();
      expect(panel(target).closest('details')!.open).toBe(false);
      askBox(target).click();
      flushSync();
      saveButton(target).click();
      await settle();
      await settle();
      expect(panel(target).closest('details')!.open).toBe(opens);
      expect(sessionStorage.getItem(closed)).toBe(opens ? null : '1');
      unmount(app);
    }
  });

  it('does not ask from a dive stored as a draft', async () => {
    const drafted = render({ dive: dive({ visibility: 'draft' }), people: [saved] });
    await settle();
    expect(button(panel(drafted.target), 'Ask Robin to sign')).toBeUndefined();
    expect(panel(drafted.target).textContent).toContain('saved as a draft');
    unmount(drafted.app);
  });
});

describe('DiveForm sign link to pass on', () => {
  const LINK_URL = 'https://log.example.com/dive/7?sign=token-a';
  const robin = {
    ...anna,
    id: 'robin_smit',
    slug: 'robin',
    name: 'Robin',
    first_name: 'Robin',
    email: null,
  } as PersonPrivate;
  const LINK = 'POST /api/v1/admin/dives/7/sign-requests/robin/link';
  const request = (state: string, sent_at: string | null) => ({
    person: 'robin',
    state,
    sent_at,
    expires_at: sent_at ? '2099-11-04T10:00:00Z' : null,
    signed_at: null,
  });
  const made = json({
    url: LINK_URL,
    expires_at: '2099-11-04T10:00:00Z',
    sign_requests: [request('open', '2026-10-28T10:00:00Z')],
  });
  const dive = (state = 'no_email', overrides = {}) =>
    fakeDiveAdmin({
      people_ids: ['robin_smit'],
      sign_requests: [request(state, state === 'no_email' ? null : '2026-10-25T10:00:00Z')],
      ...overrides,
    } as never);
  const panel = (target: HTMLElement) =>
    target.querySelector<HTMLElement>('.dl-buddy-notes-panel')!;
  const linkField = (target: HTMLElement) =>
    panel(target).querySelector<HTMLInputElement>('input[readonly]');
  const copyButton = (target: HTMLElement) => button(panel(target), 'Copy link for Robin');

  class FakeItem {
    constructor(public data: Record<string, Promise<Blob>>) {}
  }
  function clipboard(write: (items: FakeItem[]) => Promise<void>, writeText = async () => {}) {
    vi.stubGlobal('ClipboardItem', FakeItem);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write, writeText },
    });
  }
  let show: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    show = vi.spyOn(toast, 'show');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'clipboard');
  });
  const expectKeptPrivate = () => {
    expect(JSON.stringify(show.mock.calls)).not.toContain('token-a');
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('token-a');
  };

  it('hands the clipboard the link within the tap, for a buddy without an address', async () => {
    const said: string[] = [];
    const silence = registerLiveRegion(({ text }) => said.push(text));
    const calls = fakeFetch({ [LINK]: made });
    const write = vi.fn(async (items: FakeItem[]) => void (await items[0].data['text/plain']));
    clipboard(write);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    copyButton(target).click();
    expect(write).toHaveBeenCalledOnce();
    await settle();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([LINK]);
    expect((await write.mock.calls[0][0][0].data['text/plain']).size).toBe(LINK_URL.length);
    expect(linkField(target)!.value).toBe(LINK_URL);
    expect(reveal).toHaveBeenLastCalledWith(
      linkField(target)!.closest('.link'),
      target.querySelector('.save-bar'),
    );
    expect(panel(target).textContent).toContain('Copied. Send it to Robin yourself.');
    expect(said).toEqual(['Link for Robin copied; no mail was sent']);
    expect(show).not.toHaveBeenCalled();
    silence();
    expect(target.querySelector('.save-bar .unsaved')).toBeNull();
    expectKeptPrivate();
    unmount(app);
  });

  it('keeps the link in sight, selected, when the browser refuses to copy', async () => {
    fakeFetch({ [LINK]: made });
    const writeText = vi.fn(async () => {});
    clipboard(async () => {
      throw new DOMException('refused', 'NotAllowedError');
    }, writeText);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    copyButton(target).click();
    await settle();
    await settle();
    expect(linkField(target)!.value).toBe(LINK_URL);
    expect(document.activeElement).toBe(linkField(target));
    expect(panel(target).textContent).toContain('Copy it and send it to Robin yourself.');
    button(panel(target), 'Copy the sign link for Robin').click();
    await settle();
    expect(writeText).toHaveBeenCalledWith(LINK_URL);
    expect(panel(target).textContent).toContain('Copied. Send it to Robin yourself.');
    expectKeptPrivate();
    unmount(app);
  });

  it('asks first when an earlier link still works', async () => {
    const confirm = vi.fn<(text: string) => boolean>(() => false);
    vi.stubGlobal('confirm', confirm);
    clipboard(async () => {});
    const calls = fakeFetch({ [LINK]: made });
    const { target, app } = render({ dive: dive('open'), people: [robin] });
    await settle();
    copyButton(target).click();
    await settle();
    expect(confirm.mock.calls[0][0]).toContain('stops working');
    expect(calls).toEqual([]);
    confirm.mockReturnValue(true);
    copyButton(target).click();
    await settle();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([LINK]);
    expect(linkField(target)).not.toBeNull();
    unmount(app);
  });

  it('puts the link away once the request is withdrawn', async () => {
    vi.stubGlobal('confirm', () => true);
    clipboard(async () => {});
    fakeFetch({
      [LINK]: made,
      'DELETE /api/v1/admin/dives/7/sign-requests/robin': () => new Response(null, { status: 204 }),
    });
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    copyButton(target).click();
    await settle();
    await settle();
    expect(linkField(target)).not.toBeNull();
    button(panel(target), 'Withdraw the request to Robin').click();
    await settle();
    expect(linkField(target)).toBeNull();
    unmount(app);
  });

  it('says why no link was made', async () => {
    clipboard(async (items) => void (await items[0].data['text/plain']));
    fakeFetch({ [LINK]: json({ detail: 'Robin signed this dive already' }, 409) });
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    copyButton(target).click();
    await settle();
    await settle();
    expect(show).toHaveBeenCalledWith({
      kind: 'error',
      message: 'Making a link failed: Robin signed this dive already',
    });
    expect(linkField(target)).toBeNull();
    unmount(app);
  });

  it('puts the link away once a later mail replaced it', async () => {
    clipboard(async () => {});
    fakeFetch({
      [LINK]: made,
      'POST /api/v1/admin/dives/7/sign-requests': json({
        sent: ['robin'],
        skipped: [],
        sign_requests: [request('open', '2026-10-28T11:00:00Z')],
      }),
    });
    const { target, app } = render({
      dive: dive(),
      people: [{ ...robin, email: 'robin@example.com' }],
    });
    await settle();
    copyButton(target).click();
    await settle();
    await settle();
    expect(linkField(target)).not.toBeNull();
    button(panel(target), 'Resend to Robin').click();
    await settle();
    expect(linkField(target)).toBeNull();
    unmount(app);
  });

  it('copies in a browser without ClipboardItem', async () => {
    fakeFetch({ [LINK]: made });
    const writeText = vi.fn(async () => {});
    clipboard(async () => {}, writeText);
    vi.stubGlobal('ClipboardItem', undefined);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    copyButton(target).click();
    await settle();
    await settle();
    expect(writeText).toHaveBeenCalledWith(LINK_URL);
    expect(panel(target).textContent).toContain('Copied. Send it to Robin yourself.');
    unmount(app);
  });

  it('says to copy by hand when Copy is refused too', async () => {
    const refuse = async () => {
      throw new DOMException('refused', 'NotAllowedError');
    };
    fakeFetch({ [LINK]: made });
    clipboard(refuse, refuse);
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    copyButton(target).click();
    await settle();
    await settle();
    show.mockClear();
    button(panel(target), 'Copy the sign link for Robin').click();
    await settle();
    expect(show.mock.calls).toEqual([
      [
        {
          kind: 'error',
          message: 'The browser did not copy it. The link is selected: copy it by hand.',
        },
      ],
    ]);
    expect(document.activeElement).toBe(linkField(target));
    expectKeptPrivate();
    unmount(app);
  });

  it('reads the requests again when making a link failed', async () => {
    clipboard(async () => {});
    const calls = fakeFetch({
      [LINK]: json({ detail: 'broken' }, 500),
      'GET /api/v1/admin/dives/7': json({
        sign_requests: [request('open', '2026-10-28T10:00:00Z')],
      }),
    });
    const { target, app } = render({ dive: dive(), people: [robin] });
    await settle();
    copyButton(target).click();
    await settle();
    await settle();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([LINK, 'GET /api/v1/admin/dives/7']);
    expect(panel(target).textContent).toContain('asked on 28 October');
    unmount(app);
  });

  it('offers no link on a draft', async () => {
    const { target, app } = render({
      dive: dive('no_email', { visibility: 'draft' }),
      people: [robin],
    });
    await settle();
    expect(copyButton(target)).toBeUndefined();
    unmount(app);
  });
});

describe('DiveForm and what visitors see', () => {
  it('files the guide and the computer records outside the private section', () => {
    fakeFetch();
    const { target, app } = render({ dive: fakeDiveAdmin() });
    const section = (name: string) => target.querySelector(`[data-section="${name}"]`)!;
    expect(section('private').querySelector('#dl-dive-guide, #dl-dive-computer')).toBeNull();
    expect(section('story').querySelector('#dl-dive-guide')).not.toBeNull();
    expect(section('gas').querySelector('#dl-dive-computer')).not.toBeNull();
    unmount(app);
  });

  it('starts a queued video private', async () => {
    const calls = fakeFetch({ 'POST /api/v1/admin/dives': json(fakeDiveAdmin({ number: 8 })) });
    const { target, app } = render({ dive: null });
    const kind = target.querySelector<HTMLSelectElement>('#dl-dive-queue-kind')!;
    kind.value = 'video';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    chooseFile(target, 'clip.mp4');
    type(control(target, 'Duration (min)')!, '45');
    type(control(target, 'Max depth (m)')!, '18');
    saveButton(target).click();
    await settle();
    await settle();
    expect(calls.at(-1)!.url).toBe('/api/v1/admin/dives/8/attachments?kind=video&public=false');
    unmount(app);
  });

  it('writes no hidden name into the diary, and an alias where there is one', async () => {
    fakeFetch();
    const person = (id: string, extra: Partial<PersonPrivate>) =>
      ({ ...anna, id, slug: id, ...extra }) as PersonPrivate;
    const { target, app } = render({
      dive: fakeDiveAdmin({ people_ids: ['h', 'a'], body_md: '' }),
      people: [
        person('h', { first_name: 'Hidde', display: 'hidden', alias: null }),
        person('a', { first_name: 'Arend', display: 'first', alias: 'Eagle' }),
      ],
    });
    button(target, 'Dive facts').click();
    await settle();
    const diary = target.querySelector<HTMLTextAreaElement>('#dl-dive-body_md')!;
    expect(diary.value).toContain('Eagle');
    expect(diary.value).not.toMatch(/Hidde|Arend/);
    unmount(app);
  });
});
