import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import OverlayEditor from './OverlayEditor.svelte';
import type { DiveMapAnnotation, SiteMapOut } from '#lib/core/dive/sitemap.js';
import { placeOverlay } from '#lib/core/dive/overlay.js';
import type { OverlayHelp } from '#lib/core/dive/types.js';
import type { Act, Hit } from '#lib/core/map/act.js';
import { CAVE, LAKE, drag, drawn, node, tap } from './__fixtures__/overlay.js';

const lake: SiteMapOut = { ...LAKE, id: 'lake', title: 'Lake' };

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const mounted: (() => void)[] = [];

afterEach(() => {
  mounted.splice(0).forEach((destroy) => destroy());
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

type Props = Partial<{
  value: DiveMapAnnotation | null;
  saves: boolean;
  number: number;
  siteId: string;
  saved: DiveMapAnnotation | null;
  help: OverlayHelp | null;
  oldMap: SiteMapOut | null;
  placeNew: boolean;
}>;

function editor(maps: SiteMapOut[], props: Props = {}) {
  const state = $state({ open: true, value: props.value ?? null, saved: props.saved });
  const onchange = vi.fn((a: DiveMapAnnotation | null) => (state.value = a));
  const onsaved = vi.fn();
  const onclose = vi.fn(() => (state.open = false));
  const target = document.createElement('div');
  document.body.append(target);
  const app = mount(OverlayEditor, {
    target,
    props: {
      maps,
      siteId: props.siteId ?? 'site',
      get saved() {
        return state.saved;
      },
      saves: props.saves ?? false,
      help: props.help ?? null,
      oldMap: props.oldMap ?? null,
      placeNew: props.placeNew ?? false,
      number: props.number ?? null,
      get open() {
        return state.open;
      },
      get value() {
        return state.value;
      },
      onchange,
      onsaved,
      onclose,
    },
  });
  flushSync();
  let gone = false;
  const destroy = () => {
    if (gone) return;
    gone = true;
    unmount(app);
  };
  mounted.push(destroy);
  const dialog = () => target.querySelector('dialog')!;
  const button = (name: string) =>
    [...dialog().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
    )!;
  const press = (name: string) => {
    button(name).click();
    flushSync();
  };
  const field = (label: string) =>
    [...dialog().querySelectorAll('label')]
      .find((l) => l.textContent?.trim().endsWith(label))!
      .querySelector('input')!;
  const write = (input: HTMLInputElement, text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };
  return {
    target,
    onchange,
    onsaved,
    onclose,
    dialog,
    button,
    press,
    field,
    write,
    act: (act: Act) => {
      const taken = app.act(act);
      flushSync();
      return taken;
    },
    at: (x: number, y: number, hit?: Hit, under?: Hit[]) => {
      app.act(tap(x, y, hit, under));
      flushSync();
    },
    current: () => state.value,
    set: (value: DiveMapAnnotation | null, open: boolean) => {
      state.value = value;
      state.open = open;
      flushSync();
    },
    /** The form around the editor hears what is stored now. */
    store: (saved: DiveMapAnnotation | null) => {
      state.saved = saved;
      flushSync();
    },
    hint: () => dialog().querySelector('.hint')?.textContent?.replace(/\s+/g, ' ').trim(),
    destroy,
  };
}

const places = (a: DiveMapAnnotation | null) =>
  a?.parts?.[0]?.points.map((p) => [Math.round(p.x), Math.round(p.y)]);

function key(k: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  document.body.dispatchEvent(event);
  flushSync();
  return event;
}

describe('OverlayEditor on a site map', () => {
  it('draws a free route tap by tap and dims nothing', () => {
    const ed = editor([lake]);
    expect(ed.dialog().getAttribute('aria-label')).toBe('Overlay editor');
    expect(ed.hint()).toBe('Click along the way you swam, or hold and draw.');
    ed.at(0, 0);
    ed.at(40, 0);
    expect(places(ed.current())).toEqual([
      [0, 0],
      [40, 0],
    ]);
    expect(ed.hint()).toBe('40 m. Click on.');
    ed.at(40, 30);
    expect(ed.hint()).toBe('70 m. Click on. Click the start to close the round.');
    expect(ed.dialog().querySelector('svg.sitemap')!.classList.contains('routed')).toBe(false);
    ed.destroy();
  });

  it('takes back taps, a turn and a clear with Undo, and gives them again', () => {
    const ed = editor([lake]);
    ed.at(0, 0);
    ed.at(20, 0);
    ed.at(20, 20);
    ed.press('Turned here');
    expect(ed.current()?.turned?.point).toBe(2);
    ed.press('Clear');
    expect(ed.current()).toBeNull();
    ed.press('Undo');
    expect(places(ed.current())).toHaveLength(3);
    ed.press('Undo');
    expect(ed.current()?.turned).toBeUndefined();
    ed.press('Undo');
    expect(places(ed.current())).toHaveLength(2);
    ed.press('Redo');
    ed.press('Redo');
    expect(ed.current()?.turned?.point).toBe(2);
    ed.destroy();
  });

  it('keeps the steps while "What happened" is written, as one step', () => {
    const ed = editor([lake]);
    ed.at(0, 0);
    ed.press('More');
    ed.write(ed.field('What happened'), 'Turned');
    ed.write(ed.field('What happened'), 'Turned at the wreck');
    expect(ed.current()?.note).toBe('Turned at the wreck');
    ed.press('Undo');
    expect(ed.current()?.note).toBe('');
    expect(places(ed.current())).toHaveLength(1);
    ed.press('Undo');
    expect(ed.current()).toBeNull();
    ed.destroy();
  });

  it('starts without steps when it is opened again on a route changed elsewhere', () => {
    const ed = editor([lake]);
    ed.at(0, 0);
    expect(ed.button('Undo').disabled).toBe(false);
    const changed = ed.current();
    ed.set(changed, false);
    ed.set({ ...changed!, parts: [{ id: '1', points: [{ x: 5, y: 5 }] }] }, true);
    expect(ed.button('Undo').disabled).toBe(true);
    ed.destroy();
  });

  it('takes back a mark and the route in the order they were made', () => {
    const ed = editor([lake]);
    ed.at(0, 0);
    ed.press('Mark');
    ed.at(10, 10);
    ed.press('Undo');
    expect(ed.current()?.pins).toEqual([]);
    expect(places(ed.current())).toHaveLength(1);
    ed.press('Undo');
    expect(ed.current()).toBeNull();
    ed.destroy();
  });

  it('has the text before the choices of what was seen, so a phone does not push it off', () => {
    const ed = editor([lake]);
    ed.press('Mark');
    ed.press('Seen');
    ed.at(10, 10);
    const strip = ed.dialog().querySelector('.overlay-strip')!;
    expect(strip.firstElementChild!.contains(ed.field('1. Text'))).toBe(true);
    expect(strip.querySelectorAll('.dl-chip').length).toBeGreaterThan(3);
    ed.destroy();
  });

  it('offers first what is seen most, within reach of a phone', () => {
    const ed = editor([lake]);
    ed.press('Mark');
    ed.press('Seen');
    ed.at(10, 10);
    const chips = [...ed.dialog().querySelectorAll('.overlay-strip .dl-chip')];
    expect(chips.slice(0, 3).map((c) => c.textContent?.trim())).toEqual(['Pike', 'Fish', 'Eel']);
  });

  it('has first under More what it was opened for: the maps, or the dives to copy', async () => {
    const ed = editor([lake, { ...lake, id: 'two', title: 'Two' }]);
    ed.press('Lake');
    const heads = () => [...ed.dialog().querySelectorAll('.more h3')].map((h) => h.textContent);
    ed.press('More');
    expect(heads()).toEqual(['Maps of this site', 'Copy from a dive']);
    ed.press('Close more');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 })),
    );
    ed.press('Select');
    ed.press('Copy from a dive');
    await vi.waitFor(() => expect(ed.dialog().textContent).toContain('No other dive is drawn'));
    flushSync();
    expect(heads()).toEqual(['Copy from a dive', 'Maps of this site']);
  });

  it('writes a mark note as it is typed, with the keyboard in the field at once', () => {
    const ed = editor([lake]);
    ed.press('Mark');
    ed.at(10, 10);
    const note = ed.field('1. Text');
    expect(document.activeElement).toBe(note);
    ed.write(note, 'found the bus');
    expect(ed.current()?.pins[0].note).toBe('found the bus');
    ed.destroy();
  });

  it('has a sign with "All" that can be seen', () => {
    const ed = editor([lake]);
    ed.press('Mark');
    const dots = ed.dialog().querySelector('[aria-label="Kind of mark"] button:last-child path');
    expect(dots?.getAttribute('stroke-linecap')).toBe('round');
    ed.destroy();
  });

  it('makes a sign of a note that says a scooter was left, and picks it up at the next tap', () => {
    const ed = editor([lake]);
    ed.press('Mark');
    expect(ed.hint()).toBe('Pick a sign, then click where it was.');
    ed.at(10, 10);
    ed.write(ed.field('1. Text'), 'scooters left');
    ed.press('Scooter left');
    expect(ed.current()?.pins[0]).toMatchObject({ kind: 'scooter_left', note: '' });
    ed.at(40, 10);
    expect(ed.current()?.pins.map((p) => p.kind)).toEqual(['scooter_left', 'scooter_picked_up']);
    ed.destroy();
  });

  it('cuts a free route off at the point chosen with End here, and gives it back', () => {
    const ed = editor([lake]);
    for (const x of [0, 30, 60]) ed.at(x, 0);
    ed.press('Turned here');
    ed.press('Select');
    ed.at(30, 0, { on: 'point', of: 'extra', id: 'dot:1:1', index: 0 });
    ed.press('End here');
    expect(places(ed.current())).toEqual([
      [0, 0],
      [30, 0],
    ]);
    expect(ed.current()?.turned).toBeUndefined();
    ed.press('Undo');
    expect(places(ed.current())).toHaveLength(3);
    expect(ed.current()?.turned?.point).toBe(2);
    ed.destroy();
  });

  it('moves a mark with a finger, as one step', () => {
    const ed = editor([lake]);
    ed.press('Mark');
    ed.at(10, 10);
    ed.press('Select');
    const pin = { on: 'pin', id: ed.current()!.pins[0].id } as const;
    ed.act(drag('start', pin, 10, 10));
    ed.act(drag('move', pin, 40, 20, 30, 10));
    ed.act(drag('end', pin, 70, 30, 60, 20));
    expect(ed.current()?.pins[0]).toMatchObject({ x: 70, y: 30 });
    ed.press('Undo');
    expect(ed.current()?.pins[0]).toMatchObject({ x: 10, y: 10 });
    ed.destroy();
  });

  it('has the route back after another map was chosen by mistake', () => {
    const other = { ...drawn({ s: [0, 0] }, [], 'sitemap'), id: 'other', title: 'Other' };
    const ed = editor([lake, other]);
    expect(ed.hint()).toBe('Which map did you dive?');
    ed.press('Lake');
    ed.at(10, 10);
    ed.press('More');
    ed.press('Other');
    expect(ed.dialog().querySelector('svg.sitemap')!.getAttribute('aria-label')).toMatch(/^Other/);
    ed.at(1, 1);
    expect(ed.current()?.map_id).toBe('other');
    ed.press('More');
    ed.press('Lake');
    expect(places(ed.current())).toEqual([[10, 10]]);
    expect(ed.current()?.map_id).toBe('lake');
    ed.destroy();
  });

  it('stops saying that points are left out when the first map is chosen again', () => {
    const cave = { ...CAVE, id: 'cave', title: 'Cave' };
    const far = {
      ...drawn({ a: [0, 0], z: [0, -900] }, ['a-z'], 'stickmap'),
      id: 'far',
      title: 'Far',
    };
    const ed = editor([cave, far]);
    ed.press('Cave');
    ed.at(300, 0, node('d'));
    ed.press('More');
    ed.press('Far');
    expect(ed.dialog().textContent).toContain('left out');
    ed.press('More');
    ed.press('Cave');
    expect(ed.dialog().textContent).not.toContain('left out');
    ed.destroy();
  });

  it('goes to the other map of two and back with one tap each, and to the pictures of three', () => {
    const other = { ...drawn({ s: [0, 0] }, [], 'sitemap'), id: 'other', title: 'Other' };
    const ed = editor([lake, other]);
    ed.press('Lake');
    ed.at(10, 10);
    ed.press('Other map');
    expect(ed.dialog().querySelector('svg.sitemap')!.getAttribute('aria-label')).toMatch(/^Other/);
    const words = () => ed.dialog().textContent;
    expect(ed.dialog().querySelector('.map-name')!.textContent).toBe('Other');
    expect(words()).toContain('What you drew is not on this map.');
    ed.press('Other map');
    expect(ed.dialog().querySelector('.map-name')!.textContent).toBe('Lake');
    expect(places(ed.current())).toEqual([[10, 10]]);
    ed.destroy();
    const three = editor([lake, other, { ...other, id: 'third', title: 'Third' }]);
    three.press('Lake');
    three.press('Other map');
    expect(three.button('Third')).toBeTruthy();
    three.destroy();
    const one = editor([lake]);
    expect(one.button('Other map')).toBeUndefined();
    one.destroy();
  });

  it('lets go of the selection with a tap on nothing and adds nothing', () => {
    const ed = editor([lake]);
    ed.press('Mark');
    ed.at(5, 5);
    ed.press('Select');
    ed.at(5, 5, { on: 'pin', id: ed.current()!.pins[0].id });
    expect(ed.hint()).toBe('1. Note. Drag it.');
    ed.at(90, 90);
    expect(ed.hint()).toBe(
      'Click the route or a mark to change it. To shorten the route, click its new end.',
    );
    expect(ed.current()?.pins).toHaveLength(1);
    ed.destroy();
  });
});

describe('OverlayEditor on a stick map', () => {
  it('follows the line on station taps and puts a mark on a tapped station', () => {
    const ed = editor([CAVE]);
    ed.at(200, 0, node('c'));
    expect(ed.current()?.route).toEqual([
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ]);
    ed.press('Mark');
    ed.at(101, 3, node('b'));
    expect(ed.current()?.pins[0]).toMatchObject({ x: 100, y: 0, node: 'b' });
    expect(ed.current()?.route).toHaveLength(2);
    ed.destroy();
  });

  it('takes the turn back before the legs that reached it', () => {
    const ed = editor([CAVE]);
    ed.at(200, 0, node('c'));
    ed.press('Turned here');
    expect(ed.current()?.turn).toBe('c');
    ed.press('Undo');
    expect(ed.current()?.turn).toBeNull();
    ed.press('Undo');
    expect(ed.current()).toBeNull();
    ed.destroy();
  });

  it('finds a station by name and draws to it with Enter', () => {
    const ed = editor([CAVE]);
    const search = ed.dialog().querySelector<HTMLInputElement>('input[type="search"]')!;
    ed.write(search, 'D');
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    flushSync();
    expect(ed.current()?.parts?.[0].points.map((p) => p.node)).toEqual(['a', 'b', 'c', 'd']);
    ed.destroy();
  });

  it('draws to a station also with a tap on the result of Find', () => {
    const ed = editor([CAVE]);
    const search = ed.dialog().querySelector<HTMLInputElement>('input[type="search"]')!;
    ed.write(search, 'D');
    ed.dialog().querySelector<HTMLElement>('[role="option"]')!.click();
    flushSync();
    expect(ed.current()?.parts?.[0].points.map((p) => p.node)).toEqual(['a', 'b', 'c', 'd']);
    ed.destroy();
  });

  it('ends or starts a route along the line at any station of it', () => {
    const ed = editor([CAVE]);
    ed.at(300, 0, node('d'));
    const stations = () => ed.current()?.parts?.[0].points.map((p) => p.node);
    expect(stations()).toEqual(['a', 'b', 'c', 'd']);
    ed.press('Select');
    const id = ed.current()!.parts![0].id;
    const nearB = () => ed.at(101, 0, { on: 'extra', id: `part:${id}`, at: 1.01 });
    nearB();
    ed.press('End here');
    expect(stations()).toEqual(['a', 'b']);
    ed.press('Undo');
    ed.press('Select');
    nearB();
    ed.press('Start here');
    expect(stations()).toEqual(['b', 'c', 'd']);
    ed.destroy();
  });

  it('offers a piece beside the line for the map, also on a route that was on it before', () => {
    const ed = editor([CAVE], { saves: true, number: 7 });
    ed.at(200, 0, node('c'));
    ed.press('Free line');
    ed.at(200, 60);
    ed.at(200, 90);
    ed.press('Select');
    const id = 'part:1';
    ed.at(200, 40, { on: 'extra', id, at: 2.6 });
    expect(ed.button('Add to the map')).toBeTruthy();
    ed.at(900, 900);
    ed.at(50, 0, { on: 'extra', id, at: 0.5 });
    expect(ed.button('Add to the map')).toBeUndefined();
    ed.destroy();
  });
});

describe('OverlayEditor keys', () => {
  it('undoes, redoes and deletes wherever the focus is', () => {
    const ed = editor([lake]);
    ed.press('Mark');
    ed.at(5, 5);
    (document.activeElement as HTMLElement).blur();
    key('z', { metaKey: true });
    expect(ed.current()).toBeNull();
    key('z', { metaKey: true, shiftKey: true });
    expect(ed.current()?.pins).toHaveLength(1);
    ed.press('Select');
    key('Delete');
    expect(ed.current()?.pins).toHaveLength(1);
    ed.at(5, 5, { on: 'pin', id: ed.current()!.pins[0].id });
    key('Backspace');
    expect(ed.current()).toBeNull();
    ed.destroy();
  });

  it('saves with Ctrl+S while open, and leaves the key alone when closed', async () => {
    const fetched = vi.fn(async () => new Response('{"map_annotation":null}', { status: 200 }));
    vi.stubGlobal('fetch', fetched);
    const ed = editor([lake], { saves: true, number: 7 });
    ed.at(0, 0);
    expect(key('s', { ctrlKey: true }).defaultPrevented).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetched).toHaveBeenCalled();
    ed.set(ed.current(), false);
    expect(key('s', { ctrlKey: true }).defaultPrevented).toBe(false);
    ed.destroy();
  });
});

describe('OverlayEditor saving', () => {
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
  };
  const status = (ed: ReturnType<typeof editor>) =>
    ed.dialog().textContent?.replace(/\s+/g, ' ') ?? '';

  it('keeps the work and says so without a connection, and gives it back', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline');
      }),
    );
    const ed = editor([lake], { saves: true, number: 7 });
    ed.at(0, 0);
    ed.press('Save');
    await settle();
    expect(status(ed)).toContain('No connection, kept on this Mac');
    ed.press('Close');
    expect(ed.onclose).toHaveBeenCalled();
    ed.destroy();
    const again = editor([lake], { saves: true, number: 7 });
    expect(status(again)).toContain('Not saved yet, from');
    expect(again.button('Save').disabled).toBe(false);
    again.press('Back to an empty one');
    expect(again.button('Save').disabled).toBe(true);
    again.destroy();
  });

  it('says Saved after a cleared drawing was saved', async () => {
    const stored = {
      map_id: 'lake',
      revision: 3,
      route: [],
      turn: null,
      pins: [{ id: 'p1', x: 1, y: 1, note: '' }],
      path: [],
      turn_at: null,
      note: '',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_: string, init?: RequestInit) =>
        answer(200, { map_annotation: init?.method === 'PUT' ? null : stored }),
      ),
    );
    const ed = editor([lake], { saves: true, number: 7, value: stored });
    ed.at(1, 1, { on: 'pin', id: 'p1' });
    key('Delete');
    ed.press('Save');
    await settle();
    expect(ed.dialog().querySelector('.bar [role="status"]')!.textContent).toBe('Saved');
    ed.destroy();
  });

  it('does not call a change still open in the dive form a change from elsewhere', () => {
    const stored = {
      map_id: 'lake',
      revision: 3,
      route: [],
      turn: null,
      pins: [{ id: 'p1', x: 1, y: 1, note: '' }],
      path: [],
      turn_at: null,
      note: '',
    };
    localStorage.setItem(
      'dl-overlay-draft:7',
      JSON.stringify({
        overlay: { ...stored, note: 'drawn' },
        base: JSON.stringify(stored),
        savedAt: 0,
      }),
    );
    const ed = editor([lake], {
      saves: true,
      number: 7,
      value: { ...stored, note: 'typed in the form' },
      saved: stored,
    });
    expect(status(ed)).not.toContain('changed elsewhere');
    expect(status(ed)).toContain('Not saved yet, from');
    ed.destroy();
  });

  it('says to log in again when signed out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer(401, { detail: 'no' })),
    );
    const ed = editor([lake], { saves: true, number: 7 });
    ed.at(0, 0);
    ed.press('Save');
    await settle();
    expect(status(ed)).toContain('Log in again to save');
    expect(ed.dialog().open).toBe(true);
    ed.destroy();
  });

  it('keeps both when the drawing was changed elsewhere', async () => {
    const theirs = {
      map_id: 'lake',
      revision: 3,
      route: [],
      turn: null,
      pins: [{ id: 'p1', x: 1, y: 1, note: 'theirs' }],
      path: [],
      turn_at: null,
      note: '',
    };
    const sent: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        if (init.method === 'PUT') sent.push(url);
        return answer(200, {
          map_annotation:
            init.method === 'PUT' ? JSON.parse(String(init.body)).map_annotation : theirs,
        });
      }),
    );
    const ed = editor([lake], { saves: true, number: 7 });
    ed.at(0, 0);
    ed.press('Save');
    await settle();
    expect(status(ed)).toContain('changed elsewhere');
    expect(sent).toEqual([]);
    ed.press('Save mine on top');
    await settle();
    expect(sent).toEqual(['/api/v1/admin/dives/7/map-annotation']);
    expect(ed.onsaved).toHaveBeenCalled();
    ed.destroy();
  });
});

describe('OverlayEditor, nothing lost', () => {
  const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
  };
  const text = (ed: ReturnType<typeof editor>) =>
    ed.dialog().textContent?.replace(/\s+/g, ' ') ?? '';
  const note = (words: string): DiveMapAnnotation => ({
    map_id: 'lake',
    revision: 3,
    route: [],
    turn: null,
    pins: [{ id: 'p1', x: 1, y: 1, note: words }],
    path: [],
    turn_at: null,
    note: '',
  });
  const draft = () => JSON.parse(localStorage.getItem('dl-overlay-draft:7') ?? 'null');
  const saves = { saves: true, number: 7 };
  /** A server with one dive and the maps of its site. */
  function server(stored: DiveMapAnnotation | null, map: SiteMapOut = lake) {
    const state = { stored, map, down: false };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const body = init.body ? JSON.parse(String(init.body)) : null;
        const answer = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
        if (url.includes('/sites/')) return answer({ maps: [{ drawn: state.map }] });
        if (url.includes('/maps/')) {
          state.map = { ...state.map, ...body.data, revision: state.map.revision + 1 };
          return answer(state.map);
        }
        if (init.method === 'PUT') {
          if (state.down) return new Response('{}', { status: 503 });
          state.stored = body.map_annotation;
        }
        return answer({ map_annotation: state.stored });
      }),
    );
    return state;
  }
  const full = () =>
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
  afterEach(() => vi.restoreAllMocks());

  it('says on closing whether the drawing is only kept in the browser', () => {
    const ed = editor([lake], saves);
    ed.at(0, 0);
    ed.press('Close');
    expect(ed.onclose).toHaveBeenLastCalledWith(true);
    const untouched = editor([lake], { saves: true, number: 8 });
    untouched.press('Close');
    expect(untouched.onclose).toHaveBeenLastCalledWith(false);
  });

  describe('the way back from recovered work', () => {
    const words = () => draft()?.overlay?.pins.map((p: { note: string }) => p.note);
    /** Closed on a second mark that was not saved, and opened again. */
    function recovered(stored: DiveMapAnnotation | null = note('saved'), props: Props = {}) {
      const mine = note('mine');
      localStorage.setItem(
        'dl-overlay-draft:7',
        JSON.stringify({ overlay: mine, base: JSON.stringify(stored), savedAt: 1 }),
      );
      return editor([lake], { ...saves, value: stored, ...props });
    }
    it('is a quiet button, and one step that Undo takes back', () => {
      const ed = recovered();
      const back = ed.button('Back to the saved one');
      expect(back.classList).not.toContain('dl-main');
      expect(ed.dialog().querySelectorAll('.message .dl-chip')).toHaveLength(1);
      ed.press('Back to the saved one');
      expect(ed.button('Save').disabled).toBe(true);
      expect(text(ed)).toContain('Undo brings yours back');
      ed.press('Undo');
      expect(ed.button('Save').disabled).toBe(false);
      expect(ed.button('Undo').disabled).toBe(true);
      expect(text(ed)).not.toContain('This is the saved drawing');
      ed.press('Close');
      expect(words()).toEqual(['mine']);
    });

    it('keeps the copy in the browser when the page goes', () => {
      const ed = recovered();
      ed.press('Back to the saved one');
      window.dispatchEvent(new Event('pagehide'));
      expect(words()).toEqual(['mine']);
      ed.destroy();
      const again = editor([lake], { ...saves, value: note('saved') });
      expect(text(again)).toContain('Not saved yet, from');
    });

    it('lets the copy go when the editor closes on the saved drawing', () => {
      const ed = recovered();
      ed.press('Back to the saved one');
      ed.press('Close');
      expect(ed.onclose).toHaveBeenLastCalledWith(false);
      expect(draft()).toBeNull();
      ed.destroy();
      const again = editor([lake], { ...saves, value: note('saved') });
      expect(text(again)).not.toContain('Not saved yet');
      expect(again.dialog().querySelector('.message')).toBeNull();
    });

    it('keeps the copy also when a step after it is undone', () => {
      const ed = recovered();
      ed.press('Back to the saved one');
      ed.press('Route');
      ed.at(20, 20);
      window.dispatchEvent(new Event('pagehide'));
      expect(words()).toEqual(['saved']);
      ed.press('Undo');
      window.dispatchEvent(new Event('pagehide'));
      expect(words()).toEqual(['mine']);
    });

    it('lets the copy go with the next save', async () => {
      const at = server(note('saved'));
      const ed = recovered();
      ed.press('Back to the saved one');
      ed.press('Route');
      ed.at(20, 20);
      ed.press('Save');
      await settle();
      expect(at.stored?.pins[0].note).toBe('saved');
      expect(draft()).toBeNull();
      ed.press('Close');
      expect(draft()).toBeNull();
    });

    it('does not call a drawing that is only in the form saved', () => {
      const ed = recovered(note('saved'), { value: note('in the form'), saved: note('saved') });
      ed.press('Back to the saved one');
      expect(ed.button('Save').disabled).toBe(false);
      window.dispatchEvent(new Event('pagehide'));
      expect(words()).toEqual(['mine']);
      ed.press('Close');
      expect(draft()).toBeNull();
    });

    const pond: SiteMapOut = { ...lake, id: 'pond', title: 'Pond' };

    it.each([
      ['on which the drawing has a place', pond],
      ['on which it has none', { ...pond, nodes: [], areas: [], lines: [], edges: [] }],
    ])('stays in reach after choosing another map %s', (_, other) => {
      const stored = note('saved');
      localStorage.setItem(
        'dl-overlay-draft:7',
        JSON.stringify({ overlay: note('mine'), base: JSON.stringify(stored), savedAt: 1 }),
      );
      const ed = editor([lake, other], { ...saves, value: stored });
      ed.press('Back to the saved one');
      ed.press('Other map');
      expect(ed.dialog().querySelector('.map-name')!.textContent).toBe('Pond');
      window.dispatchEvent(new Event('pagehide'));
      expect(words()).toEqual(['mine']);
      ed.press('Undo');
      expect(ed.dialog().querySelector('.map-name')!.textContent).toBe('Lake');
      expect(ed.button('Save').disabled).toBe(true);
      ed.press('Undo');
      expect(ed.button('Save').disabled).toBe(false);
      ed.press('Redo');
      ed.press('Redo');
      ed.press('Close');
      expect(ed.onclose).toHaveBeenLastCalledWith(true);
      expect(words()).toEqual(['mine']);
      ed.set(stored, true);
      expect(text(ed)).toContain('Not saved yet, from');
      ed.press('Back to the saved one');
      ed.press('Other map');
      ed.press('Undo');
      ed.press('Close');
      expect(ed.onclose).toHaveBeenLastCalledWith(false);
      expect(draft()).toBeNull();
    });

    it('stays on its map while a save is running', async () => {
      let answer!: () => void;
      const waiting = new Promise<void>((resolve) => (answer = resolve));
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          await waiting;
          return new Response('{}', { status: 503 });
        }),
      );
      localStorage.setItem(
        'dl-overlay-draft:7',
        JSON.stringify({ overlay: note('mine'), base: 'null', savedAt: 1 }),
      );
      const ed = editor([lake, pond], saves);
      const map = () => ed.dialog().querySelector('.map-name')!.textContent;
      ed.press('Save');
      ed.press('Other map');
      expect(map()).toBe('Lake');
      answer();
      await settle();
      ed.press('Other map');
      expect(map()).toBe('Pond');
    });

    it('is not offered while a save is running', async () => {
      let answer!: () => void;
      const waiting = new Promise<void>((resolve) => (answer = resolve));
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          await waiting;
          return new Response('{}', { status: 503 });
        }),
      );
      const ed = recovered();
      const back = ed.button('Back to the saved one');
      ed.press('Save');
      expect(ed.button('Back to the saved one')).toBeUndefined();
      back.click();
      flushSync();
      expect(text(ed)).not.toContain('This is the saved drawing');
      answer();
      await settle();
      ed.press('Hide the message');
      expect(words()).toEqual(['mine']);
      expect(ed.button('Save').disabled).toBe(false);
    });

    it('is still in the browser after "Take the other", until the editor closes', async () => {
      server(note('theirs'));
      const ed = recovered();
      ed.press('Save');
      await settle();
      ed.press('Take the other');
      window.dispatchEvent(new Event('pagehide'));
      expect(words()).toEqual(['mine']);
      ed.press('Close');
      expect(draft()).toBeNull();
    });

    it('speaks of an empty one when nothing was saved', () => {
      const ed = recovered(null);
      ed.press('Back to an empty one');
      expect(text(ed)).toContain('Nothing drawn yet');
      ed.press('Undo');
      expect(ed.button('Save').disabled).toBe(false);
    });
  });

  it.each([
    ['back and forth', ['Undo', 'Redo']],
    ['to the first map, and Undo', ['Other map', 'Undo']],
  ])('keeps a drawing that has no place on another map: %s', (_, steps) => {
    const bare = { nodes: [], areas: [], lines: [], edges: [], origin: null };
    const far = { ...lake, id: 'far', title: 'Far', ...bare };
    localStorage.setItem(
      'dl-overlay-draft:7',
      JSON.stringify({ overlay: note('mine'), base: 'null', savedAt: 1 }),
    );
    const ed = editor([lake, far], saves);
    const gone = () => window.dispatchEvent(new Event('pagehide'));
    ed.press('Other map');
    expect(ed.dialog().textContent).toContain('Not saved yet');
    for (const step of steps) {
      gone();
      ed.press(step);
    }
    gone();
    expect(draft().overlay.pins[0].note).toBe('mine');
    ed.press('Close');
    expect(ed.onclose).toHaveBeenLastCalledWith(true);
    expect(draft().overlay.pins[0].note).toBe('mine');
  });

  it('leaves the stored drawing of a map on which the work has no place', () => {
    const bare = { nodes: [], areas: [], lines: [], edges: [], origin: null };
    const far = { ...lake, id: 'far', title: 'Far', ...bare };
    const stored = note('saved');
    localStorage.setItem(
      'dl-overlay-draft:7',
      JSON.stringify({
        overlay: { ...note('mine'), map_id: 'far' },
        base: JSON.stringify(stored),
        savedAt: 1,
      }),
    );
    const ed = editor([{ ...lake, origin: null }, far], { ...saves, value: stored });
    expect(ed.dialog().querySelector('.map-name')!.textContent).toBe('Far');
    ed.press('Other map');
    expect(text(ed)).toContain('What you drew is not on this map');
    expect(ed.button('Save').disabled, 'nothing here to save').toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    expect(draft().overlay.pins[0].note).toBe('mine');
    ed.press('Close');
    expect(ed.onclose).toHaveBeenLastCalledWith(true);
    expect(draft().overlay.pins[0].note).toBe('mine');
  });

  it('does not bring back work that was undone on its own map', () => {
    const bare = { nodes: [], areas: [], lines: [], edges: [], origin: null };
    const far = { ...lake, id: 'far', title: 'Far', ...bare };
    const ed = editor([lake, far], saves);
    ed.press('Lake');
    ed.at(0, 0);
    ed.at(40, 0);
    ed.press('Other map');
    expect(text(ed)).toContain('What you drew is not on this map');
    while (!ed.button('Undo').disabled) ed.press('Undo');
    ed.press('Other map');
    ed.press('Close');
    expect(ed.onclose).toHaveBeenLastCalledWith(false);
    expect(draft()).toBeNull();
  });

  it('keeps a drawing that has no place on the map that was chosen after it', () => {
    const empty = { ...lake, id: 'far', title: 'Far', nodes: [], areas: [], lines: [], edges: [] };
    localStorage.setItem(
      'dl-overlay-draft:7',
      JSON.stringify({ overlay: note('mine'), base: 'null', savedAt: 1 }),
    );
    const ed = editor([lake, { ...empty, origin: null }], saves);
    ed.press('Other map');
    expect(text(ed)).toContain('What you drew is not on this map');
    ed.press('Close');
    expect(ed.onclose).toHaveBeenLastCalledWith(true);
    expect(draft().overlay.pins[0].note).toBe('mine');
  });

  it('asks before it closes on a drawing that the browser cannot keep', async () => {
    full();
    const ask = vi.fn(() => false);
    vi.stubGlobal('confirm', ask);
    const ed = editor([lake], saves);
    ed.at(0, 0);
    ed.press('Close');
    await settle();
    expect(ask).toHaveBeenCalledOnce();
    expect(ed.onclose).not.toHaveBeenCalled();
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    ask.mockReturnValue(true);
    ed.press('Close');
    await settle();
    expect(ed.onclose).toHaveBeenLastCalledWith(false);
  });

  it('leaves the draft of another tab alone', () => {
    const idle = editor([lake], saves);
    const busy = editor([lake], saves);
    busy.at(0, 0);
    busy.press('Close');
    expect(draft()).not.toBeNull();
    idle.press('Close');
    expect(draft()).not.toBeNull();
  });

  it('ties the drawing to the map that was stored when only the dive failed', async () => {
    const at = server(null, CAVE);
    at.down = true;
    const ed = editor([CAVE], saves);
    ed.at(200, 0, node('c'));
    ed.press('Free line');
    ed.at(200, 60);
    ed.press('Select');
    ed.at(200, 40, { on: 'extra', id: 'part:1', at: 2.6 });
    ed.press('Add to the map');
    ed.press('Save');
    await settle();
    expect(at.map.revision).toBe(4);
    expect(text(ed)).toContain('No connection');
    at.down = false;
    ed.press('Save');
    await settle();
    expect(at.map.revision).toBe(4);
    expect(text(ed)).not.toContain('could not be saved');
    expect(at.stored?.parts?.[0].points.at(-1)?.node).toBeTruthy();
    expect(at.stored?.revision).toBe(4);
  });

  it('places a kept drawing on the map that was changed since', () => {
    const before = editor([CAVE], saves);
    before.at(200, 0, node('c'));
    before.press('Close');
    before.destroy();
    const nodes = CAVE.nodes.map((n) => (n.id === 'c' ? { ...n, y: 30 } : n));
    const ed = editor([{ ...CAVE, revision: 4, nodes }], saves);
    ed.press('Close');
    expect(draft().overlay.revision).toBe(4);
    expect(draft().overlay.parts[0].points.at(-1)).toEqual({ x: 200, y: 30, node: 'c' });
  });

  it('copies the route of a dive on an older map as it lies on this one', async () => {
    const before = drawn({ a: [0, 0], b: [100, 0], m: [150, 0], c: [200, 0] }, [
      'a-b',
      'b-m',
      'm-c',
    ]);
    const route = ['a-b', 'b-m', 'm-c'].map((leg) => ({ from: leg[0], to: leg[2] }));
    const other = {
      number: 5,
      title: 'Earlier',
      date: '2024-01-01',
      map_annotation: { ...note(''), map_id: 'one', revision: 2, pins: [], route },
      overlay: { state: 'follows', reason: '', old_map: false, was: { ...before, revision: 2 } },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string) =>
          new Response(JSON.stringify(url.includes('/maps/') ? [other] : other), { status: 200 }),
      ),
    );
    const ed = editor([CAVE]);
    ed.press('Select');
    ed.press('Copy from a dive');
    await settle();
    ed.press('#5 Earlier');
    expect(places(ed.current())).toEqual([
      [0, 0],
      [100, 0],
      [150, 0],
      [200, 0],
    ]);
  });

  it('takes hold of the route it placed on a map drawn anew', () => {
    const value: DiveMapAnnotation = {
      ...note(''),
      map_id: 'one',
      pins: [],
      route: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
      ],
    };
    const now = { ...CAVE, revision: 4 };
    const help = { state: 'look', reason: '', old_map: true, was: CAVE } as unknown as OverlayHelp;
    const ed = editor([now], { ...saves, value, help, oldMap: CAVE });
    ed.press('Place it on the new map');
    expect(ed.dialog().querySelector('.overlay-strip [aria-label="How you went"]')).not.toBeNull();
    expect(ed.button('Save').disabled, 'it lies right at once').toBe(false);
    // Asked for in the review of the dives, it is done without another press.
    const at = editor([now], { ...saves, value, help, oldMap: CAVE, placeNew: true });
    expect(at.button('Place it on the new map')).toBeUndefined();
    expect(at.button('Save').disabled).toBe(false);
    expect(places(at.current())).toEqual(places(ed.current()));
  });

  it('stores an overlay that needs a look and looks right with one press', async () => {
    const stored: DiveMapAnnotation = {
      ...note(''),
      map_id: 'one',
      pins: [],
      route: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
      ],
    };
    const now = { ...CAVE, revision: 4, edges: CAVE.edges.filter((e) => e.to !== 'c') };
    const at = server(stored, now);
    const help = { state: 'look', reason: '', old_map: false, was: CAVE } as unknown as OverlayHelp;
    const ed = editor([now], { ...saves, value: stored, help });
    expect(ed.button('Save').disabled).toBe(true);
    ed.press('Looks right');
    await settle();
    expect(ed.dialog().querySelector('.bar [role="status"]')!.textContent).toBe('Saved');
    expect(ed.button('Looks right')).toBeUndefined();
    expect(at.stored!.revision).toBe(4);
    expect(placeOverlay(now, at.stored!).state).toBe('as-drawn');
    expect(places(at.stored)).toEqual([
      [0, 0],
      [100, 0],
      [200, 0],
    ]);
    ed.set(at.stored, false);
    ed.set(at.stored, true);
    expect(ed.button('Looks right')).toBeUndefined();
  });

  it('does not take what the form stored a moment ago for the work of another', async () => {
    const at = server(null);
    const ed = editor([lake], { ...saves, saved: note('removed with the form') });
    ed.store(null);
    ed.at(40, 40);
    ed.press('Save');
    await settle();
    expect(places(at.stored)).toEqual([[40, 40]]);
  });

  it('gives my drawing back with Undo after the other was taken', async () => {
    server(note('theirs'));
    const ed = editor([lake], saves);
    ed.at(40, 40);
    ed.press('Save');
    await settle();
    ed.press('Take the other');
    expect(ed.button('Save').disabled).toBe(true);
    ed.press('Undo');
    expect(ed.button('Save').disabled).toBe(false);
    ed.press('Close');
    expect(places(draft().overlay)).toEqual([[40, 40]]);
  });
});
