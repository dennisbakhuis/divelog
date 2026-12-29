import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import SiteMapEditor, { SHORTCUTS_KEY } from './SiteMapEditor.svelte';
import { LocatorImageError } from './locator-image.js';
import { key, render, settle } from '../ui/__fixtures__/test-utils.js';
import { addNode, emptySiteMap, type SiteMap } from '#lib/core/dive/sitemap.js';

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  // jsdom has no layout: a client position is the drawing position.
  const identity = { inverse: () => identity };
  Object.defineProperty(SVGElement.prototype, 'getScreenCTM', {
    configurable: true,
    value: () => identity,
  });
  globalThis.DOMPoint ??= class {
    constructor(
      public x = 0,
      public y = 0,
    ) {}
    matrixTransform() {
      return { x: this.x, y: this.y };
    }
  } as unknown as typeof DOMPoint;
});

let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal('localStorage', storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

const ORIGIN = { lat: 52.09, lon: 5.12 };

function twoStations(): SiteMap {
  let map = emptySiteMap('stickmap', ORIGIN);
  const a = addNode(map, 0, 0);
  map = addNode(a.map, 20, 0, a.id).map;
  return map;
}

function mountEditor(props: Partial<Parameters<typeof SiteMapEditor>[1]> = {}) {
  const onChange = vi.fn();
  const view = render(SiteMapEditor, { value: twoStations(), onChange, ...props });
  const canvas = view.target.querySelector<HTMLElement>('[aria-label="Drawing canvas"]')!;
  const tool = () =>
    view.target.querySelector('[role="radio"][aria-checked="true"]')?.textContent?.trim();
  const button = (name: string) =>
    [...view.target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
    );
  return { ...view, onChange, canvas, tool, button };
}

describe('SiteMapEditor shortcuts', () => {
  it('opens a map that has something on it with Select, a new one with Station', () => {
    const existing = mountEditor();
    expect(existing.tool()).toContain('Select');
    existing.destroy();
    const empty = mountEditor({ value: emptySiteMap('stickmap', ORIGIN) });
    expect(empty.tool()).toContain('Station');
    empty.destroy();
    const seeded = mountEditor({ fresh: true });
    expect(seeded.tool()).toContain('Station');
    seeded.destroy();
  });

  it('ignores single keys pressed outside the canvas', () => {
    const { tool, destroy } = mountEditor();
    key(document.body, 'c');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c' }));
    flushSync();
    expect(tool()).toContain('Select');
    destroy();
  });

  it('switches tools from the canvas and says so', () => {
    const { canvas, tool, target, destroy } = mountEditor();
    canvas.focus();
    flushSync();
    expect(target.querySelector('.focus-note')?.textContent).toContain('Shortcuts active');
    key(canvas, 'c');
    expect(tool()).toContain('Connect');
    key(canvas, 'M');
    expect(tool()).toContain('Select');
    key(canvas, 's');
    expect(tool()).toContain('Survey');
    destroy();
  });

  it('turns single-key shortcuts off with the switch and remembers it', async () => {
    const { canvas, tool, button, target, destroy } = mountEditor();
    button('Keyboard shortcuts')!.click();
    await settle();
    const toggle = target.querySelector<HTMLInputElement>('input[role="switch"]')!;
    expect(toggle.checked).toBe(true);
    expect(target.querySelector('[role="radio"] kbd')?.textContent).toBe('A');
    toggle.click();
    flushSync();
    expect(storage.getItem(SHORTCUTS_KEY)).toBe('off');
    expect(target.querySelector('[role="radio"] kbd')).toBeNull();
    expect(target.querySelector('[role="radio"]')?.hasAttribute('aria-keyshortcuts')).toBe(false);
    canvas.focus();
    key(canvas, 'c');
    expect(tool()).toContain('Select');
    destroy();

    const again = mountEditor();
    again.canvas.focus();
    key(again.canvas, 'c');
    expect(again.tool()).toContain('Select');
    again.destroy();
  });

  it('deletes with Delete or Backspace wherever the focus is, but not from a field', () => {
    const { onChange, target, destroy } = mountEditor({ fresh: true });
    key(target.querySelector('input[type="text"]')!, 'Backspace');
    expect(onChange).not.toHaveBeenCalled();
    key(document.body, 'Delete');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(1);
    destroy();
  });

  it('undoes with Ctrl-Z, but leaves text fields their own undo', () => {
    const { canvas, onChange, target, destroy } = mountEditor({ fresh: true });
    canvas.focus();
    key(canvas, 'Delete');
    const title = target.querySelector<HTMLInputElement>('input[type="text"]')!;
    key(title, 'z', { ctrlKey: true });
    expect(onChange).toHaveBeenCalledTimes(1);
    key(canvas, 'z', { metaKey: true });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(2);
    key(canvas, 'z', { metaKey: true, shiftKey: true });
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(1);
    destroy();
  });

  it('focuses the canvas on a press so shortcuts follow a click', () => {
    const { canvas, destroy } = mountEditor();
    canvas
      .querySelector('svg')!
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(document.activeElement).toBe(canvas);
    destroy();
  });
});

describe('SiteMapEditor toolbar', () => {
  it('is a radio group moved with the arrow keys, shortcuts exposed', async () => {
    const { target, tool, destroy } = mountEditor();
    const group = target.querySelector('[role="radiogroup"]')!;
    expect(group.getAttribute('aria-label')).toBe('Drawing tool');
    const station = target.querySelector<HTMLButtonElement>('[role="radio"]')!;
    expect(station.getAttribute('aria-keyshortcuts')).toBe('A');
    station.focus();
    key(station, 'ArrowRight');
    await settle();
    expect(tool()).toContain('Survey');
    expect(document.activeElement?.textContent).toContain('Survey');
    key(document.activeElement!, 'End');
    await settle();
    expect(tool()).toContain('Object');
    destroy();
  });

  it('offers no survey tool on a site map', () => {
    const { target, destroy } = mountEditor({ value: emptySiteMap('sitemap', ORIGIN) });
    const names = [...target.querySelectorAll('[role="radio"]')].map((b) => b.textContent);
    expect(names.some((n) => n?.includes('Survey'))).toBe(false);
    destroy();
  });
});

describe('SiteMapEditor underlays', () => {
  const underlays = [{ ref: 'scan:a', label: 'Scan', href: '/a.png' }];
  const withUnderlay = (): SiteMap => ({
    ...twoStations(),
    underlay: { ref: 'scan:a', scale: 0.2, dx: 0, dy: 0, rotation: 0, opacity: 0.5 },
  });

  it('warns when the picture under the map is public', () => {
    const open = mountEditor({
      value: withUnderlay(),
      underlays: [{ ...underlays[0], public: true }],
    });
    expect(open.target.textContent).toContain('Visitors can see this picture');
    open.destroy();
    const closed = mountEditor({ value: withUnderlay(), underlays });
    expect(closed.target.textContent).not.toContain('Visitors can see this picture');
    closed.destroy();
  });

  it('scales the underlay from two clicked points and a typed distance', () => {
    const { target, button, onChange, destroy } = mountEditor({
      value: withUnderlay(),
      underlays,
    });
    button('Scale by two points')!.click();
    flushSync();
    expect(target.textContent).toContain('Click 2 more points');
    const svg = target.querySelector('svg.sitemap')!;
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 0, clientY: 0 }));
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 100, clientY: 0 }));
    flushSync();
    expect(onChange).not.toHaveBeenCalled();
    const distance = target.querySelector<HTMLInputElement>('.measure input')!;
    distance.value = '50';
    distance.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    button('Apply scale')!.click();
    flushSync();
    const underlay = onChange.mock.lastCall![0].underlay;
    expect(underlay.scale).toBeCloseTo(0.1, 6);
    expect(underlay).toMatchObject({ dx: 0, dy: 0, rotation: 0 });
    destroy();
  });

  it('switches drags to the underlay in align mode', () => {
    const { button, target, destroy } = mountEditor({ value: withUnderlay(), underlays });
    const align = button('Drag to align')!;
    expect(align.getAttribute('aria-pressed')).toBe('false');
    align.click();
    flushSync();
    expect(align.getAttribute('aria-pressed')).toBe('true');
    expect(target.querySelector('svg.sitemap')?.classList.contains('aligning')).toBe(true);
    expect(target.textContent).toContain('Drag to move the underlay');
    destroy();
  });

  it('renders the locator map at the origin, not stored', async () => {
    const renderLocator = vi.fn(async () => ({
      href: 'data:image/png;base64,QQ==',
      attribution: '<a href="https://openstreetmap.org">© OpenStreetMap</a>',
    }));
    const { button, target, onChange, destroy } = mountEditor({ renderLocator });
    button('Trace over the locator map')!.click();
    await settle();
    expect(renderLocator).toHaveBeenCalledTimes(1);
    const [frame] = renderLocator.mock.calls[0] as unknown as [{ center: { lat: number } }];
    expect(frame.center.lat).toBeCloseTo(ORIGIN.lat, 4);
    const image = target.querySelector('.underlay.locator image')!;
    expect(image.getAttribute('href')).toBe('data:image/png;base64,QQ==');
    expect(image.getAttribute('transform')).toMatch(/scale\(0\.\d+\)/);
    expect(target.textContent).toContain('Basemap © OpenStreetMap');
    expect(button('Re-render the locator map')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    destroy();
  });

  it('explains when the locator map cannot be drawn', async () => {
    const renderLocator = vi.fn(async () => {
      throw new LocatorImageError('No locator tiles cover this site');
    });
    const { button, target, destroy } = mountEditor({ renderLocator });
    button('Trace over the locator map')!.click();
    await settle();
    expect(target.querySelector('[role="alert"]')?.textContent).toBe(
      'No locator tiles cover this site',
    );
    destroy();
  });

  it('offers no locator without an origin', () => {
    const { button, destroy } = mountEditor({ value: emptySiteMap('stickmap') });
    expect(button('Trace over the locator map')).toBeUndefined();
    destroy();
  });
});

describe('SiteMapEditor areas', () => {
  it('shows draggable corners for the selected area', () => {
    let map = emptySiteMap('sitemap', ORIGIN);
    map = {
      ...map,
      areas: [
        {
          id: 'a1',
          kind: 'outline',
          label: 'Pit',
          depth: null,
          points: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 5, y: 8 },
          ],
        },
      ],
    };
    const { target, destroy } = mountEditor({ value: map });
    target
      .querySelector<SVGGElement>('.area')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
    expect(target.querySelectorAll('.vertex')).toHaveLength(3);
    expect(target.textContent).toContain('Drag the corners to reshape');
    destroy();
  });
});

describe('SiteMapEditor touch', () => {
  it('opens the actions menu on a long press and deletes from it', async () => {
    vi.useFakeTimers();
    try {
      const { target, onChange, destroy } = mountEditor();
      const station = target.querySelector<SVGGElement>('.node[data-id]')!;
      station.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', button: 0 }),
      );
      vi.advanceTimersByTime(600);
      flushSync();
      const menu = target.querySelector('[role="menu"]')!;
      expect(menu).toBeTruthy();
      const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
      expect(items.map((b) => b.textContent?.trim())).toEqual(['Edit details', 'Delete', 'Cancel']);
      items[0].focus();
      key(items[0], 'ArrowDown');
      expect(document.activeElement).toBe(items[1]);
      key(items[1], 'End');
      expect(document.activeElement).toBe(items[2]);
      key(items[2], 'ArrowDown');
      expect(document.activeElement).toBe(items[0]);
      key(items[0], 'ArrowUp');
      expect(document.activeElement).toBe(items[2]);
      key(items[2], 'Home');
      expect(document.activeElement).toBe(items[0]);
      key(items[0], 'Escape');
      expect(target.querySelector('[role="menu"]')).toBeNull();
      station.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', button: 0 }),
      );
      station.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', button: 0 }),
      );
      vi.advanceTimersByTime(600);
      flushSync();
      const again = [...target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
      again[1].click();
      flushSync();
      expect(onChange.mock.lastCall![0].nodes).toHaveLength(1);
      expect(target.querySelector('[role="menu"]')).toBeNull();
      destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('long-presses only with touch or pen held still', () => {
    vi.useFakeTimers();
    try {
      const { target, destroy } = mountEditor();
      const svg = target.querySelector('svg.sitemap')!;
      svg.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
      vi.advanceTimersByTime(600);
      flushSync();
      expect(target.querySelector('[role="menu"]')).toBeNull();
      svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }));
      svg.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 2 }),
      );
      svg.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerType: 'touch',
          pointerId: 2,
          clientX: 30,
          clientY: 0,
        }),
      );
      vi.advanceTimersByTime(600);
      flushSync();
      expect(target.querySelector('[role="menu"]')).toBeNull();
      svg.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 2 }));
      svg.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, pointerType: 'pen', pointerId: 3 }),
      );
      vi.advanceTimersByTime(600);
      flushSync();
      expect(target.querySelector('[role="menu"]')).not.toBeNull();
      destroy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('SiteMapEditor on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('coarse') || query.includes('max-width'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  });

  function phone(props: Partial<Parameters<typeof SiteMapEditor>[1]> = {}) {
    const ed = mountEditor({ expanded: true, status: 'Saved', ...props });
    flushSync();
    const frame = ed.target.querySelector<HTMLDialogElement>('dialog.map-frame')!;
    const svg = () => frame.querySelector<SVGSVGElement>('svg.sitemap')!;
    const depth = () =>
      [...frame.querySelectorAll('label')]
        .find((l) => l.textContent?.includes('Depth (m)'))
        ?.querySelector('input') as HTMLInputElement;
    const type = (el: HTMLInputElement, text: string) => {
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
    };
    return { ...ed, frame, svg, depth, type, last: () => ed.onChange.mock.lastCall![0] as SiteMap };
  }

  function tap(el: Element, x: number, y: number) {
    const init = {
      bubbles: true,
      cancelable: true,
      button: 0,
      pointerId: 1,
      pointerType: 'touch',
      clientX: x,
      clientY: y,
    };
    el.dispatchEvent(new PointerEvent('pointerdown', init));
    el.dispatchEvent(new PointerEvent('pointerup', init));
    el.dispatchEvent(new MouseEvent('click', init));
    flushSync();
  }

  it('places a station and takes its depth, with a comma, as it is typed', () => {
    const { svg, depth, type, last, destroy } = phone({
      value: emptySiteMap('stickmap', ORIGIN),
      fresh: true,
    });
    tap(svg(), 0, 0);
    type(depth(), '3,5');
    expect(last().nodes).toMatchObject([{ type: 'entrance', depth: 3.5 }]);
    destroy();
  });

  it('joins stations on a cave map only', () => {
    for (const [kind, lines] of [
      ['stickmap', 1],
      ['sitemap', 0],
    ] as const) {
      const { svg, last, destroy } = phone({ value: emptySiteMap(kind, ORIGIN), fresh: true });
      tap(svg(), 0, 0);
      tap(svg(), 40, 0);
      expect(last().nodes).toHaveLength(2);
      expect(last().edges).toHaveLength(lines);
      destroy();
    }
  });

  it('keeps typing depths while stations are placed one after another', () => {
    const { svg, depth, type, last, destroy } = phone({
      value: emptySiteMap('stickmap', ORIGIN),
      fresh: true,
    });
    tap(svg(), 0, 0);
    depth().focus();
    type(depth(), '3');
    tap(svg(), 40, 0);
    expect(document.activeElement).toBe(depth());
    expect(depth().value).toBe('');
    type(depth(), '6');
    expect(last().nodes.map((n) => n.depth)).toEqual([3, 6]);
    destroy();
  });

  it('takes a typed number back as one step and gives it again', () => {
    const { svg, depth, type, last, button, destroy } = phone({
      value: emptySiteMap('stickmap', ORIGIN),
      fresh: true,
    });
    tap(svg(), 0, 0);
    type(depth(), '1');
    type(depth(), '12');
    button('Undo')!.click();
    flushSync();
    expect(last().nodes[0].depth).toBeNull();
    button('Redo')!.click();
    flushSync();
    expect(last().nodes[0].depth).toBe(12);
    destroy();
  });

  it('takes back a number typed again after a tap on the station by itself', () => {
    const { svg, depth, type, last, button, frame, destroy } = phone({
      value: emptySiteMap('stickmap', ORIGIN),
      fresh: true,
    });
    tap(svg(), 0, 0);
    type(depth(), '14');
    tap(frame.querySelector('.node')!, 0, 0);
    type(depth(), '12');
    button('Undo')!.click();
    flushSync();
    expect(last().nodes[0].depth).toBe(14);
    destroy();
  });

  it('lets a tap through the depth beside a station while stations are placed', () => {
    const { frame, svg, depth, type, destroy } = phone({
      value: emptySiteMap('stickmap', ORIGIN),
      fresh: true,
    });
    tap(svg(), 0, 0);
    type(depth(), '14');
    const words = () => frame.querySelector('.node text')!.getAttribute('pointer-events');
    expect(words()).toBe('none');
    pick(frame, 'Select');
    expect(words()).toBeNull();
    destroy();
  });

  it('offers to connect stations on a cave map and a loose line on open water', () => {
    for (const [kind, third] of [
      ['stickmap', 'Connect'],
      ['sitemap', 'Line'],
    ] as const) {
      const { frame, destroy } = phone({ value: emptySiteMap(kind, ORIGIN) });
      const names = [...frame.querySelectorAll('.tool')].map((b) => b.textContent?.trim());
      expect(names[2]).toBe(third);
      destroy();
    }
  });

  it('puts the keyboard away with the tap after naming an object, and places the next one after', () => {
    const { frame, svg, type, last, destroy } = phone({ value: emptySiteMap('sitemap', ORIGIN) });
    pick(frame, 'Object');
    tap(svg(), 0, 0);
    const name = [...frame.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Name'))!
      .querySelector('input')!;
    name.focus();
    type(name, 'Old bus');
    tap(svg(), 40, 0);
    expect(last().nodes).toHaveLength(1);
    expect(document.activeElement).not.toBe(name);
    tap(svg(), 40, 0);
    expect(last().nodes.map((n) => n.label)).toEqual(['Old bus', '']);
    destroy();
  });

  it('links to the sign-in page when that is what went wrong', () => {
    const { frame, destroy } = phone({ message: 'You are signed out.', signIn: '/admin/login' });
    const link = frame.querySelector('[role="alert"] a')!;
    expect(link.getAttribute('href')).toBe('/admin/login');
    expect(link.getAttribute('target')).toBe('_blank');
    destroy();
  });

  it('takes the points of a line back one at a time, and lets a point fall on an area', () => {
    const map = {
      ...emptySiteMap('sitemap', ORIGIN),
      areas: [
        {
          id: 'a1',
          kind: 'shallows' as const,
          label: '',
          depth: null,
          points: [
            { x: 0, y: 0 },
            { x: 50, y: 0 },
            { x: 50, y: 50 },
          ],
        },
      ],
    };
    const { frame, svg, button, last, destroy } = phone({ value: map });
    [...frame.querySelectorAll<HTMLButtonElement>('.tool')]
      .find((b) => b.textContent?.trim() === 'Line')!
      .click();
    flushSync();
    tap(svg(), 10, 10);
    tap(frame.querySelector('.area')!, 30, 10);
    expect(frame.querySelector('.hint')?.textContent).toContain('2 points');
    button('Undo')!.click();
    flushSync();
    expect(frame.querySelector('.hint')?.textContent).toContain('1 point.');
    button('Redo')!.click();
    flushSync();
    button('Finish')!.click();
    flushSync();
    expect(last().lines[0].points).toHaveLength(2);
    destroy();
  });

  function pick(frame: HTMLElement, name: string) {
    [...frame.querySelectorAll<HTMLButtonElement>('.tool')]
      .find((b) => b.textContent?.trim() === name)!
      .click();
    flushSync();
  }

  it('goes on from the station before after Undo or Delete', () => {
    for (const way of ['Undo', 'Delete']) {
      const { svg, last, button, destroy } = phone({
        value: emptySiteMap('stickmap', ORIGIN),
        fresh: true,
      });
      tap(svg(), 0, 0);
      tap(svg(), 40, 0);
      tap(svg(), 80, 0);
      button(way)!.click();
      flushSync();
      tap(svg(), 80, 40);
      expect(last().nodes).toHaveLength(3);
      expect(last().edges).toHaveLength(2);
      destroy();
    }
  });

  it('finishes the shape being drawn when another tool is chosen, and Undo gives it back', () => {
    const { frame, svg, button, last, destroy } = phone({
      value: emptySiteMap('sitemap', ORIGIN),
      fresh: true,
    });
    pick(frame, 'Line');
    tap(svg(), 0, 0);
    tap(svg(), 50, 0);
    pick(frame, 'Object');
    expect(last().lines[0].points).toHaveLength(2);
    button('Undo')!.click();
    flushSync();
    expect(last().lines).toHaveLength(0);
    expect(frame.querySelector('.hint')?.textContent).toContain('2 points');
    expect(button('Finish')).toBeTruthy();
    destroy();
  });

  it('drops a single point with the tool, as a step that gives both back', () => {
    const { frame, svg, button, destroy } = phone({ value: emptySiteMap('sitemap', ORIGIN) });
    pick(frame, 'Line');
    tap(svg(), 0, 0);
    pick(frame, 'Select');
    button('Undo')!.click();
    flushSync();
    expect(frame.querySelector('.hint')?.textContent).toContain('1 point.');
    destroy();
  });

  it('hands on a shape that is not finished, goes on with it, and Save finishes it', () => {
    const onShape = vi.fn();
    const onsave = vi.fn();
    const { frame, svg, button, last, destroy } = phone({
      shape: { tool: 'line', kind: 'wall', closed: false, points: [{ x: 0, y: 0 }] },
      onShape,
      onsave,
      canSave: true,
    });
    expect(button('Save')!.disabled).toBe(true);
    tap(svg(), 50, 0);
    expect(onShape.mock.lastCall![0]).toMatchObject({ kind: 'wall', points: [{}, { x: 50 }] });
    button('Save')!.click();
    flushSync();
    expect(last().lines).toMatchObject([{ kind: 'wall', points: [{}, {}] }]);
    expect(onShape).toHaveBeenLastCalledWith(null);
    expect(onsave).toHaveBeenCalledOnce();
    expect(frame.querySelector('.hint')).toBeTruthy();
    destroy();
  });

  it('never moves a station while stations are being placed', () => {
    const { svg, frame, onChange, destroy } = phone({
      value: emptySiteMap('stickmap', ORIGIN),
      fresh: true,
    });
    tap(svg(), 0, 0);
    const calls = onChange.mock.calls.length;
    const at = (type: string, x: number) =>
      new PointerEvent(type, {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: 'touch',
        clientX: x,
        clientY: 0,
      });
    frame.querySelector('.node')!.dispatchEvent(at('pointerdown', 0));
    svg().dispatchEvent(at('pointermove', 60));
    svg().dispatchEvent(at('pointerup', 60));
    expect(onChange.mock.calls).toHaveLength(calls);
    destroy();
  });

  it('keeps a station where it was held while it is dragged', () => {
    const { svg, frame, last, destroy } = phone();
    const node = () => frame.querySelectorAll('.node')[1];
    tap(node(), 26, 4);
    const at = (type: string, x: number, y: number) =>
      new PointerEvent(type, {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: 'touch',
        clientX: x,
        clientY: y,
      });
    node().dispatchEvent(at('pointerdown', 26, 4));
    svg().dispatchEvent(at('pointermove', 56, 4));
    svg().dispatchEvent(at('pointerup', 56, 4));
    expect(last().nodes[1]).toMatchObject({ x: 50, y: 0 });
    destroy();
  });

  it('says how to begin on an empty map and keeps the page behind out of the way', () => {
    const { frame, destroy } = phone({ value: emptySiteMap('stickmap', ORIGIN), fresh: true });
    expect(frame.hasAttribute('open')).toBe(true);
    expect(frame.querySelector('.hint')?.textContent).toContain('Tap where the entrance is');
    destroy();
  });

  it('closes to a preview and keeps the drawing', () => {
    const { button, target, destroy } = phone();
    button('Close the drawing')!.click();
    flushSync();
    expect(target.querySelector('dialog')!.hasAttribute('open')).toBe(false);
    expect(target.querySelectorAll('.phone > figure .node, .phone .node')).toHaveLength(2);
    expect(button('Draw on the map')).toBeTruthy();
    destroy();
  });
});

describe('SiteMapEditor and points too far out', () => {
  const editor = (props: Record<string, unknown> = {}) =>
    render(SiteMapEditor, { value: twoStations(), onChange: vi.fn(), ...props });

  it('says how many points saving would remove', () => {
    const { target, destroy } = editor({ tooFar: 2 });
    expect(target.querySelector('[role="alert"]')?.textContent).toBe(
      'This map has 2 points too far out to show (more than 1,000 km). Saving removes them.',
    );
    destroy();
  });

  it('says nothing about a normal map', () => {
    const { target, destroy } = editor();
    expect(target.textContent).not.toContain('too far out');
    destroy();
  });

  it('refuses such JSON and keeps the map', () => {
    const onChange = vi.fn();
    const { target, destroy } = editor({ onChange });
    const press = (name: string) => {
      [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!.click();
      flushSync();
    };
    press('JSON');
    const text = target.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="The map as JSON"]',
    )!;
    const map = twoStations();
    map.nodes[1].x = 1e20;
    text.value = JSON.stringify(map);
    text.dispatchEvent(new Event('input', { bubbles: true }));
    press('Apply JSON');
    expect(target.querySelector('.json [role="alert"]')?.textContent).toContain(
      'Not applied: this has 1 point too far out',
    );
    expect(onChange).not.toHaveBeenCalled();
    expect(text.value).toContain('100000000000000000000');
    destroy();
  });
});

describe('SiteMapEditor keys from anywhere', () => {
  it('undoes and redoes after a click beside the panel', () => {
    const { onChange, destroy } = mountEditor({ fresh: true });
    key(document.body, 'Delete');
    key(document.body, 'z', { metaKey: true });
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(2);
    key(document.body, 'Z', { metaKey: true, shiftKey: true });
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(1);
    destroy();
  });

  it('goes one level back with Escape and keeps the map', () => {
    const { onChange, button, destroy } = mountEditor({ fresh: true });
    expect(button('Delete')!.disabled).toBe(false);
    key(document.body, 'Escape');
    expect(button('Delete')!.disabled).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    destroy();
  });

  it('saves with Cmd+S, also from a field, taking over what was typed there', () => {
    const calls: string[] = [];
    const { target, destroy } = mountEditor({
      onChange: (m) => calls.push(`change ${m.title}`),
      onsave: () => calls.push('save'),
      canSave: true,
    });
    const title = target.querySelector<HTMLInputElement>('input[type="text"]')!;
    title.focus();
    title.value = 'Cenote';
    title.addEventListener(
      'blur',
      () => title.dispatchEvent(new Event('change', { bubbles: true })),
      {
        once: true,
      },
    );
    const event = key(title, 's', { metaKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(calls).toEqual(['change Cenote', 'save']);
    destroy();
  });

  it('leaves the keys to a dialog on top', () => {
    const { onChange, destroy } = mountEditor({ fresh: true });
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.append(dialog);
    key(document.body, 'Delete');
    expect(onChange).not.toHaveBeenCalled();
    destroy();
  });
});

describe('SiteMapEditor number fields', () => {
  const field = (target: HTMLElement, label: string) =>
    [...target.querySelectorAll('label')]
      .find((l) => l.textContent?.trim().startsWith(label))!
      .querySelector('input')!;

  function type(el: HTMLInputElement, text: string) {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
  }

  it('takes a comma and a point in the laptop panel', () => {
    const { target, onChange, destroy } = mountEditor({ fresh: true });
    const depth = field(target, 'Depth (m)');
    expect(depth.type).toBe('text');
    type(depth, '6,5');
    expect(onChange.mock.lastCall![0].nodes[1].depth).toBe(6.5);
    type(depth, '7.5');
    expect(onChange.mock.lastCall![0].nodes[1].depth).toBe(7.5);
    destroy();
  });

  it('does not take over what is no number, and says so', () => {
    const { target, onChange, destroy } = mountEditor({ fresh: true });
    const east = field(target, 'East (m)');
    type(east, '12m');
    expect(east.getAttribute('aria-invalid')).toBe('true');
    expect(east.value).toBe('12m');
    expect(onChange).not.toHaveBeenCalled();
    type(east, '');
    expect(onChange).not.toHaveBeenCalled();
    east.dispatchEvent(new FocusEvent('blur'));
    flushSync();
    expect(east.value).toBe('20');
    destroy();
  });

  it('has no number inputs left, and reads a comma in the map fields', () => {
    const { target, onChange, destroy } = mountEditor({ fresh: true });
    expect(target.querySelector('input[type="number"]')).toBeNull();
    type(field(target, 'North'), '12,5');
    expect(onChange.mock.lastCall![0].north).toBe(12.5);
    type(field(target, 'Origin lat'), '52,5');
    expect(onChange.mock.lastCall![0].origin).toEqual({ lat: 52.5, lon: 5.12 });
    destroy();
  });
});

describe('SiteMapEditor a station on a line', () => {
  function longLine(): SiteMap {
    let map = emptySiteMap('stickmap', ORIGIN);
    const a = addNode(map, 0, 0);
    map = addNode(a.map, 200, 0, a.id).map;
    map.nodes[0].depth = 10;
    map.nodes[1].depth = 20;
    return map;
  }

  it('goes into the line, is drawn on from, and its depth is only guessed', () => {
    const { target, onChange, destroy } = mountEditor({ value: longLine(), fresh: true });
    const svg = target.querySelector('svg.sitemap')!;
    const click = (x: number, y: number) => {
      svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y }));
      flushSync();
    };
    click(100, 0);
    const map = () => onChange.mock.lastCall![0] as SiteMap;
    expect(map().edges.map((e) => [e.from, e.to])).toEqual([
      ['n1', 'n3'],
      ['n3', 'n2'],
    ]);
    expect(map().nodes[2].depth).toBeNull();
    const depth = [...target.querySelectorAll('label')]
      .find((l) => l.textContent?.trim().startsWith('Depth (m)'))!
      .querySelector('input')!;
    expect(depth.placeholder).toBe('about 15');
    click(100, 90);
    expect(map().edges.at(-1)).toMatchObject({ from: 'n3', to: 'n4' });
    destroy();
  });
});
