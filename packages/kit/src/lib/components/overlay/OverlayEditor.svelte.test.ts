import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import OverlayEditor from './OverlayEditor.svelte';
import type { DiveMapAnnotation, SiteMapOut } from '#lib/core/dive/sitemap.js';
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
}>;

function editor(maps: SiteMapOut[], props: Props = {}) {
  const state = $state({ open: true, value: props.value ?? null });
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
      saved: props.saved,
      saves: props.saves ?? false,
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
    expect(ed.hint()).toBe('40 m. Click on. Click the start to close the round.');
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
    ed.press('Other map');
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
    expect(ed.hint()).toBe('Click the route or a mark to change it.');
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
    again.press('Discard');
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
