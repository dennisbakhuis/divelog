import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync } from 'svelte';
import Frame, { frameLayout } from './Frame.svelte';
import { key, render, settle } from '../../ui/__fixtures__/test-utils.js';

const part = (html: string) => createRawSnippet(() => ({ render: () => html }));

const view = () => ({
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  fit: vi.fn(),
  turnBy: vi.fn(),
  panBy: vi.fn(),
});

const tools = [
  { value: 'select', label: 'Select', icon: 'M0 0' },
  { value: 'station', label: 'Station', icon: 'M0 0' },
  { value: 'line', label: 'Line', icon: 'M0 0' },
  { value: 'area', label: 'Area', icon: 'M0 0' },
  { value: 'object', label: 'Object', icon: 'M0 0' },
];

function props(more: Record<string, unknown> = {}) {
  return {
    open: true,
    label: 'Map editor',
    status: 'Saved',
    tools,
    tool: 'select',
    ontool: vi.fn(),
    canUndo: true,
    canRedo: true,
    canSave: true,
    onundo: vi.fn(),
    onredo: vi.fn(),
    onsave: vi.fn(),
    onclose: vi.fn(),
    children: part('<svg class="sitemap" tabindex="0"></svg>'),
    hint: part('<span>Tap</span>'),
    strip: part('<label><input /></label>'),
    ...more,
  };
}

function size(width: number, height: number) {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
}

let done: (() => void)[] = [];

function frame(more: Record<string, unknown> = {}) {
  const given = props(more);
  const mounted = render(Frame, given);
  done.push(mounted.destroy);
  const q = <T extends Element = HTMLElement>(selector: string) =>
    mounted.target.querySelector<T>(selector);
  const named = (name: string) => q<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  const button = (text: string) =>
    [...mounted.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const press = (k: string, init: KeyboardEventInit = {}, at: Element = document.body) =>
    key(at, k, init);
  return { ...mounted, given, q, named, button, press };
}

beforeEach(() => size(1440, 900));

afterEach(() => {
  done.reverse().forEach((destroy) => destroy());
  done = [];
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  Reflect.deleteProperty(document.documentElement, 'clientHeight');
});

describe('frameLayout', () => {
  it('chooses by size', () => {
    expect(frameLayout(393, 695)).toBe('stacked');
    expect(frameLayout(680, 800)).toBe('stacked');
    expect(frameLayout(852, 393)).toBe('side');
    expect(frameLayout(1440, 420)).toBe('side');
    expect(frameLayout(500, 400)).toBe('stacked');
    expect(frameLayout(900, 500)).toBe('wide');
    expect(frameLayout(899, 900)).toBe('stacked');
  });
});

describe('Frame', () => {
  it('names its buttons and puts the focus on the drawing', () => {
    const { q, named } = frame({ view: view(), onruler: () => {}, viewHref: '/maps/one' });
    for (const name of ['Close', 'Undo', 'Redo', 'Ruler', 'Zoom out', 'Zoom in', 'Whole map'])
      expect(named(name)).not.toBeNull();
    expect(q('dialog')!.getAttribute('aria-label')).toBe('Map editor');
    expect(q<HTMLAnchorElement>('a')!.getAttribute('href')).toBe('/maps/one');
    expect(document.activeElement).toBe(q('svg.sitemap'));
  });

  it('has Turn left and right on a wide screen only', () => {
    expect(frame({ view: view() }).named('Turn left')).not.toBeNull();
    size(393, 695);
    expect(frame({ view: view() }).named('Turn left')).toBeNull();
  });

  it('is one tab stop for the tools, with arrows inside', () => {
    const { target, button, given } = frame();
    const stops = () =>
      [...target.querySelectorAll('.tool')].map((b) => b.getAttribute('tabindex'));
    expect(stops()).toEqual(['0', '-1', '-1', '-1', '-1']);
    button('Select').focus();
    key(button('Select'), 'ArrowRight');
    expect(document.activeElement).toBe(button('Station'));
    expect(given.ontool).not.toHaveBeenCalled();
    button('Line').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(given.ontool).toHaveBeenCalledWith('line');
    expect(document.activeElement?.matches('svg.sitemap')).toBe(true);
  });

  it('shows no tool as pressed while the ruler is on', () => {
    const tools = [{ value: 'select', label: 'Select', icon: '' }];
    const on = frame({ tools, tool: 'select', ruler: true });
    expect(on.button('Select').getAttribute('aria-pressed')).toBe('false');
    const off = frame({ tools, tool: 'select', ruler: false });
    expect(off.button('Select').getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps More as a tool that opens', () => {
    const onmore = vi.fn();
    const { button } = frame({ more: true, onmore });
    button('More').click();
    expect(onmore).toHaveBeenCalled();
  });

  it('draws the actions as words or icons, and shows them in the menu', () => {
    const onclick = vi.fn();
    const onmenuclose = vi.fn();
    const actions = [
      { id: 'connect', label: 'Connect', main: true, onclick: () => {} },
      { id: 'delete', label: 'Delete', icon: 'M0 0', onclick },
    ];
    const { q, named, button } = frame({ actions, menu: { x: 10, y: 20 }, onmenuclose });
    expect(button('Connect')).not.toBeUndefined();
    expect(named('Delete')).not.toBeNull();
    const items = q('[role="menu"]')!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    expect([...items].map((i) => i.textContent?.trim())).toEqual(['Connect', 'Delete']);
    expect(document.activeElement).toBe(items[0]);
    items[1].click();
    expect(onclick).toHaveBeenCalled();
    expect(onmenuclose).toHaveBeenCalled();
  });

  it('puts the hint in the bar and the actions in the strip on a phone on its side', () => {
    size(852, 393);
    const { q } = frame({ actions: [{ id: 'a', label: 'Several', onclick: () => {} }] });
    expect(q('dialog')!.classList.contains('side')).toBe(true);
    expect(q('.bar .said')!.textContent).toContain('Tap');
    expect(q('.strip .actions button')).not.toBeNull();
    expect(q('.hint')).toBeNull();
  });
});

describe('Frame and the keys', () => {
  it('runs what the editor leaves', () => {
    const v = view();
    const onruler = vi.fn();
    const { press, given } = frame({ view: v, onruler, oncommand: () => false });
    press('z', { metaKey: true });
    press('z', { metaKey: true, shiftKey: true });
    press('s', { metaKey: true });
    press('+');
    press('-');
    press('0');
    press(']');
    press('ArrowRight', { shiftKey: true });
    press('a');
    press('r');
    press('m');
    expect(given.onundo).toHaveBeenCalledOnce();
    expect(given.onredo).toHaveBeenCalledOnce();
    expect(given.onsave).toHaveBeenCalledOnce();
    expect(v.zoomIn).toHaveBeenCalled();
    expect(v.zoomOut).toHaveBeenCalled();
    expect(v.fit).toHaveBeenCalledOnce();
    expect(v.turnBy).toHaveBeenCalledWith(15);
    expect(v.panBy).toHaveBeenCalledWith(120, 0);
    expect(given.ontool).toHaveBeenNthCalledWith(1, 'station');
    expect(given.ontool).toHaveBeenNthCalledWith(2, 'area');
    expect(onruler).toHaveBeenCalled();
  });

  it('asks the editor first, and prevents only what was taken', () => {
    const oncommand = vi.fn((command: { type: string }) => command.type === 'delete');
    const v = view();
    const { press } = frame({ oncommand, view: v });
    expect(press('Delete').defaultPrevented).toBe(true);
    expect(press('d', { metaKey: true }).defaultPrevented).toBe(false);
    expect(oncommand).toHaveBeenCalledWith({ type: 'duplicate' });
    press('5');
    expect(oncommand).toHaveBeenCalledWith({ type: 'digit', digit: '5' });
  });

  it('sends a tap of the space bar, not a space held for dragging', () => {
    const oncommand = vi.fn(() => true);
    frame({ oncommand });
    const up = () => window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }));
    key(document.body, ' ');
    up();
    expect(oncommand).toHaveBeenCalledExactlyOnceWith({ type: 'space' });
    key(document.body, ' ');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    up();
    expect(oncommand).toHaveBeenCalledOnce();
  });

  it('undoes from a field until something is typed in it', () => {
    const { press, q, given } = frame();
    const field = q<HTMLInputElement>('.strip input')!;
    field.focus();
    press('z', { metaKey: true }, field);
    expect(given.onundo).toHaveBeenCalledOnce();
    field.dispatchEvent(new Event('input', { bubbles: true }));
    press('z', { metaKey: true }, field);
    expect(given.onundo).toHaveBeenCalledOnce();
  });

  it('leaves the keys to another dialog', () => {
    const { press, given } = frame();
    const other = document.createElement('dialog');
    other.setAttribute('open', '');
    document.body.append(other);
    press('z', { metaKey: true });
    expect(given.onundo).not.toHaveBeenCalled();
    other.remove();
  });

  it('shows the list of keys under ?, where letters can be switched off', () => {
    const { press, q, given } = frame();
    press('?');
    expect(q('section[aria-label="Keys"]')!.textContent).toContain('V A L R O');
    q<HTMLInputElement>('section input[type="checkbox"]')!.click();
    flushSync();
    press('Escape');
    expect(q('section')).toBeNull();
    press('a');
    expect(given.ontool).not.toHaveBeenCalled();
    expect(localStorage.getItem('divelog.editor.letters')).toBe('off');
  });
});

describe('Frame and Escape', () => {
  it('goes back one level at a time and never closes', () => {
    const state = $state({ tool: 'line', menu: null as null | { x: number; y: number } });
    let shape = true;
    const onclose = vi.fn();
    const panelclose = vi.fn();
    const onmenuclose = vi.fn(() => (state.menu = null));
    const ontool = vi.fn();
    const panel = $state({
      now: null as null | { title: string; content: unknown; onclose: () => void },
    });
    const given = props({ onclose, ontool, onmenuclose });
    Object.defineProperties(given, {
      tool: { get: () => state.tool, enumerable: true },
    });
    const { target, destroy } = render(Frame, {
      ...given,
      get tool() {
        return state.tool;
      },
      get menu() {
        return state.menu;
      },
      get panel() {
        return panel.now;
      },
      actions: [{ id: 'a', label: 'Delete', onclick: () => {} }],
      oncommand: () => {
        const taken = shape;
        shape = false;
        return taken;
      },
    } as never);
    done.push(destroy);
    const field = target.querySelector<HTMLInputElement>('.strip input')!;
    const escape = () => key(document.activeElement ?? document.body, 'Escape');

    panel.now = {
      title: 'Details',
      content: part('<p>x</p>'),
      onclose: () => {
        panelclose();
        panel.now = null;
      },
    };
    flushSync();
    field.focus();
    state.menu = { x: 1, y: 1 };
    flushSync();
    field.focus();
    expect(escape().defaultPrevented).toBe(true);
    expect(onmenuclose).toHaveBeenCalled();
    escape();
    expect(panelclose).toHaveBeenCalled();
    field.focus();
    escape();
    expect(document.activeElement).not.toBe(field);
    expect(shape).toBe(true);
    escape();
    expect(shape).toBe(false);
    expect(ontool).not.toHaveBeenCalled();
    escape();
    expect(ontool).toHaveBeenCalledWith('select');
    target.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(onclose).not.toHaveBeenCalled();
  });
});

describe('Frame with the keyboard of an iPhone', () => {
  function keyboard(width: number, screen: number, left: number) {
    size(width, screen);
    const visual = Object.assign(new EventTarget(), { height: screen, offsetTop: 0 });
    vi.stubGlobal('visualViewport', visual);
    Object.defineProperty(document.documentElement, 'clientHeight', {
      configurable: true,
      value: screen,
    });
    const { q } = frame();
    q<HTMLInputElement>('.strip input')!.focus();
    // Safari shrinks both.
    vi.stubGlobal('innerHeight', left);
    visual.height = left;
    visual.dispatchEvent(new Event('resize'));
    flushSync();
    return q('dialog')!;
  }

  it('makes room for the drawing though the window shrinks along', () => {
    const dialog = keyboard(393, 695, 391);
    expect(dialog.classList.contains('keyboard')).toBe(true);
    expect(dialog.classList.contains('stacked')).toBe(true);
    expect(dialog.classList.contains('only-field')).toBe(false);
    expect(dialog.style.height).toBe('391px');
  });

  it('keeps the bar on a phone on its side while there is room to draw', () => {
    expect(keyboard(852, 393, 170).classList.contains('only-field')).toBe(false);
  });

  it('leaves only the field when there is not', () => {
    const dialog = keyboard(852, 393, 60);
    expect(dialog.classList.contains('side')).toBe(true);
    expect(dialog.classList.contains('only-field')).toBe(true);
  });

  it('holds the page behind in place while it is open', () => {
    const state = $state({ open: true });
    const given = props();
    const { destroy } = render(Frame, {
      ...given,
      get open() {
        return state.open;
      },
    });
    done.push(destroy);
    expect(document.body.style.position).toBe('fixed');
    state.open = false;
    flushSync();
    expect(document.body.style.position).toBe('');
  });

  it('leaves the list that opened it ready to be tapped again', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    const list = document.createElement('select');
    document.body.append(list);
    const state = $state({ open: true });
    const given = props();
    const { destroy } = render(Frame, {
      ...given,
      get open() {
        return state.open;
      },
    });
    done.push(destroy);
    list.focus();
    state.open = false;
    flushSync();
    expect(document.activeElement).toBe(document.body);
    list.remove();
  });
});

describe('Frame with a sheet and Find', () => {
  it('closes the open sheet when Find is tapped, so the results are seen', async () => {
    size(393, 695);
    const find = { items: [{ id: '1', name: 'Bus', about: '' }], onpick: vi.fn() };
    const onclose = vi.fn();
    const panel = { title: 'Details', content: part('<p>Kind</p>'), onclose };
    const { named } = frame({ find, panel });
    named('Find').click();
    await settle();
    expect(onclose).toHaveBeenCalledOnce();
  });

  const items = [
    { id: 'a', name: 'Alpha', about: 'Station, 5 m' },
    { id: 'b', name: 'Bus', about: 'Bus, 10 m', words: ['autobus'] },
  ];

  it('turns the bar into a field on a phone and picks with Enter', async () => {
    size(393, 695);
    const onpick = vi.fn();
    const { named, q, target } = frame({ find: { items, onpick } });
    named('Find').click();
    await settle();
    const field = q<HTMLInputElement>('input[aria-label="Find"]')!;
    expect(document.activeElement).toBe(field);
    expect(q('dialog')!.classList.contains('finding')).toBe(true);
    expect(target.querySelectorAll('[role="option"]')).toHaveLength(2);
    field.value = 'autob';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(target.querySelectorAll('[role="option"]')).toHaveLength(1);
    key(field, 'Enter');
    expect(onpick).toHaveBeenCalledWith(items[1], { enter: true });
    expect(q('section')).toBeNull();
    expect(document.activeElement).toBe(q('svg.sitemap'));
  });

  it('is a field in the bar on a wide screen, opened by Cmd+F', async () => {
    const onpick = vi.fn();
    const { press, q, target } = frame({ find: { items, onpick } });
    expect(q('input[aria-label="Find"]')).not.toBeNull();
    expect(q('section')).toBeNull();
    expect(press('f', { metaKey: true }).defaultPrevented).toBe(true);
    await settle();
    expect(document.activeElement).toBe(q('input[aria-label="Find"]'));
    target.querySelectorAll<HTMLElement>('[role="option"]')[0].click();
    flushSync();
    expect(onpick).toHaveBeenCalledWith(items[0], { enter: false });
  });

  it('keeps the button in the corner where it is, with a message under it', () => {
    size(393, 695);
    const corner = part('<button>Other map</button>');
    const message = { kind: 'status' as const, text: 'Nothing is on this map.' };
    expect(frame({ corner, message }).q('.message')!.classList).toContain('below');
    expect(frame({ message }).q('.message')!.classList).not.toContain('below');
  });

  it('closes a sheet on a tap on the drawing, and keeps the tap from it', () => {
    size(393, 695);
    const onclose = vi.fn();
    const seen = vi.fn();
    const { q } = frame({ panel: { title: 'Details', content: part('<p>x</p>'), onclose } });
    const drawing = q('svg.sitemap')!;
    drawing.addEventListener('pointerdown', seen);
    const at = (type: string) =>
      drawing.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 5, clientY: 5 }));
    at('pointerdown');
    at('pointerup');
    expect(seen).not.toHaveBeenCalled();
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('leaves the drawing usable beside a panel at the right', () => {
    const onclose = vi.fn();
    const seen = vi.fn();
    const { q } = frame({ panel: { title: 'Details', content: part('<p>x</p>'), onclose } });
    q('svg.sitemap')!.addEventListener('pointerdown', seen);
    q('svg.sitemap')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(seen).toHaveBeenCalled();
    q<HTMLButtonElement>('button[aria-label="Close details"]')!.click();
    expect(onclose).toHaveBeenCalled();
  });
});
