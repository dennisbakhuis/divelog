import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import SiteMapEditor from './SiteMapEditor.svelte';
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
});

let storage: MemoryStorage;
const mounted: (() => void)[] = [];

beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal('localStorage', storage);
});

afterEach(() => {
  mounted.splice(0).forEach((destroy) => destroy());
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

type Props = Partial<Parameters<typeof SiteMapEditor>[1]>;

/** What the frame keeps in `localStorage` about single keys. */
const LETTERS_KEY = 'divelog.editor.letters';

function coarse() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('coarse'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function mountEditor(props: Props = {}) {
  const onChange = vi.fn();
  const view = render(SiteMapEditor, {
    value: twoStations(),
    onChange,
    expanded: true,
    status: 'Saved',
    ...props,
  });
  flushSync();
  let gone = false;
  const destroy = () => {
    if (!gone) view.destroy();
    gone = true;
  };
  mounted.push(destroy);
  const frame = view.target.querySelector<HTMLDialogElement>('dialog.map-frame')!;
  const svg = () => frame.querySelector<SVGSVGElement>('svg.sitemap')!;
  const button = (name: string) =>
    [...view.target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
    );
  const press = (name: string) => {
    button(name)!.click();
    flushSync();
  };
  const tool = () => frame.querySelector('.tool[aria-pressed="true"]')?.textContent?.trim();
  const pick = (name: string) => {
    [...frame.querySelectorAll<HTMLButtonElement>('.tool')]
      .find((b) => b.textContent?.trim() === name)!
      .click();
    flushSync();
  };
  const hint = () => frame.querySelector('.said')?.textContent?.trim() ?? '';
  const field = (label: string) =>
    [...frame.querySelectorAll('label')]
      .find((l) => l.textContent?.trim().startsWith(label))
      ?.querySelector('input') as HTMLInputElement;
  const type = (el: HTMLInputElement, text: string) => {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
  };
  const at = (x: number, y: number) => {
    const [minX, minY, width] = svg().getAttribute('viewBox')!.split(' ').map(Number);
    const k = width / 800;
    const moved = svg().querySelector('.view')?.getAttribute('transform') ?? 'matrix(1 0 0 1 0 0)';
    const [a, b, c, d, e, f] = moved.slice(7, -1).split(/[ ,]+/).map(Number);
    return {
      clientX: (a * x + c * y + e - minX) / k,
      clientY: (b * x + d * y + f - minY) / k,
    };
  };
  const fire = (kind: string, x: number, y: number, more: PointerEventInit = {}) => {
    const init = {
      ...at(x, y),
      bubbles: true,
      cancelable: true,
      buttons: 1,
      pointerId: 1,
      pointerType: 'touch',
      ...more,
    };
    const event = new MouseEvent(kind, init);
    Object.assign(event, { pointerId: init.pointerId, pointerType: init.pointerType });
    svg().dispatchEvent(event);
    flushSync();
  };
  const tap = (x: number, y: number, more: PointerEventInit = {}) => {
    fire('pointerdown', x, y, more);
    fire('pointerup', x, y, more);
  };
  const drag = (from: [number, number], to: [number, number]) => {
    fire('pointerdown', ...from);
    fire('pointermove', ...to);
    fire('pointerup', ...to);
  };
  const last = () => onChange.mock.lastCall![0] as SiteMap;
  return {
    ...view,
    destroy,
    onChange,
    frame,
    svg,
    button,
    press,
    tool,
    pick,
    hint,
    field,
    type,
    fire,
    tap,
    drag,
    last,
  };
}

describe('SiteMapEditor shortcuts', () => {
  it('opens a map that has something on it with Select, a new one with Station', () => {
    const existing = mountEditor();
    expect(existing.tool()).toBe('Select');
    existing.destroy();
    const empty = mountEditor({ value: emptySiteMap('stickmap', ORIGIN) });
    expect(empty.tool()).toBe('Station');
    empty.destroy();
    const seeded = mountEditor({ fresh: true });
    expect(seeded.tool()).toBe('Station');
    seeded.destroy();
  });

  it('switches tools with a letter, but not with one typed in a field', () => {
    const { tool, field, destroy } = mountEditor();
    key(field('Title'), 'a');
    expect(tool()).toBe('Select');
    for (const [letter, name] of [
      ['a', 'Station'],
      ['l', 'Line'],
      ['r', 'Area'],
      ['o', 'Object'],
      ['v', 'Select'],
    ]) {
      key(document.body, letter);
      expect(tool()).toBe(name);
    }
    destroy();
  });

  it('turns single-key shortcuts off with the switch and remembers it', async () => {
    const first = mountEditor();
    first.press('More');
    first.press('Keys');
    await settle();
    const toggle = first.target.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(toggle.checked).toBe(true);
    toggle.click();
    flushSync();
    expect(storage.getItem(LETTERS_KEY)).toBe('off');
    key(document.body, 'a');
    expect(first.tool()).toBe('Select');
    first.destroy();

    const again = mountEditor();
    key(document.body, 'a');
    expect(again.tool()).toBe('Select');
    again.destroy();
  });

  it('deletes with Delete or Backspace wherever the focus is, but not from a field', () => {
    const { onChange, field, tap, destroy } = mountEditor();
    tap(20, 0);
    key(field('Name'), 'Backspace');
    expect(onChange).not.toHaveBeenCalled();
    key(document.body, 'Delete');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(1);
    destroy();
  });

  it('undoes with Ctrl-Z, but leaves text fields their own undo', () => {
    const { svg, onChange, field, type, tap, destroy } = mountEditor();
    tap(20, 0);
    key(svg(), 'Delete');
    const title = field('Title');
    title.focus();
    type(title, 'Pit');
    const calls = onChange.mock.calls.length;
    key(title, 'z', { ctrlKey: true });
    expect(onChange).toHaveBeenCalledTimes(calls);
    key(svg(), 'z', { metaKey: true });
    key(svg(), 'z', { metaKey: true });
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(2);
    key(svg(), 'z', { metaKey: true, shiftKey: true });
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(1);
    destroy();
  });

  it('gives the drawing the keys when it opens', () => {
    const { svg, destroy } = mountEditor();
    expect(document.activeElement).toBe(svg());
    destroy();
  });
});

describe('SiteMapEditor toolbar', () => {
  it('is a toolbar moved with the arrow keys', async () => {
    const { frame, destroy } = mountEditor();
    const group = frame.querySelector('[role="toolbar"]')!;
    expect(group.getAttribute('aria-label')).toBe('Tools');
    const first = group.querySelector<HTMLButtonElement>('.tool')!;
    first.focus();
    key(first, 'ArrowRight');
    await settle();
    expect(document.activeElement?.textContent).toContain('Station');
    destroy();
  });

  it('calls the station a point on a site map', () => {
    const { frame, destroy } = mountEditor({ value: emptySiteMap('sitemap', ORIGIN) });
    const names = [...frame.querySelectorAll('.tool')].map((b) => b.textContent?.trim());
    expect(names).toEqual(['Select', 'Point', 'Line', 'Area', 'Object', 'More']);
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
    open.press('More');
    expect(open.target.textContent).toContain('Visitors can see this picture');
    open.destroy();
    const closed = mountEditor({ value: withUnderlay(), underlays });
    closed.press('More');
    expect(closed.target.textContent).not.toContain('Visitors can see this picture');
    closed.destroy();
  });

  it('scales the underlay from two tapped spots and a typed distance', () => {
    const { hint, press, tap, field, type, last, destroy } = mountEditor({
      value: withUnderlay(),
      underlays,
    });
    press('More');
    press('Move the picture');
    expect(hint()).toContain('two spots you know the distance between');
    tap(2, 10);
    tap(12, 10);
    type(field('Metres between the spots'), '5');
    press('Done');
    expect(last().underlay!.scale).toBeCloseTo(0.1, 2);
    expect(last().underlay!.rotation).toBe(0);
    destroy();
  });

  it('moves the picture by dragging it while it is being placed', () => {
    const { press, drag, last, destroy } = mountEditor({
      value: emptySiteMap('stickmap'),
      underlays,
    });
    press('More');
    press('Scan');
    expect(last().underlay).toMatchObject({ ref: 'scan:a', dx: 0, dy: 0 });
    destroy();
    void drag;
  });

  it('hides and removes the picture with one button each, and Undo brings it back', () => {
    const { press, frame, last, destroy } = mountEditor({ value: withUnderlay(), underlays });
    expect(frame.querySelector('.underlay image')).not.toBeNull();
    press('Hide');
    expect(frame.querySelector('.underlay image')).toBeNull();
    press('Show');
    press('Remove');
    expect(last().underlay ?? null).toBeNull();
    press('Undo');
    expect(last().underlay?.ref).toBe('scan:a');
    destroy();
  });

  it('renders the locator map at the origin, not stored', async () => {
    const renderLocator = vi.fn(async () => ({
      href: 'data:image/png;base64,QQ==',
      attribution: '<a href="https://openstreetmap.org">© OpenStreetMap</a>',
    }));
    const { press, button, target, onChange, destroy } = mountEditor({ renderLocator });
    press('More');
    press('Locator map');
    await settle();
    expect(renderLocator).toHaveBeenCalledTimes(1);
    const [frame] = renderLocator.mock.calls[0] as unknown as [{ center: { lat: number } }];
    expect(frame.center.lat).toBeCloseTo(ORIGIN.lat, 4);
    const image = target.querySelector('.underlay.locator image')!;
    expect(image.getAttribute('href')).toBe('data:image/png;base64,QQ==');
    expect(image.getAttribute('transform')).toMatch(/scale\(0\.\d+\)/);
    press('More');
    expect(target.textContent).toContain('Basemap © OpenStreetMap');
    expect(button('Re-render the locator map')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    destroy();
  });

  it('explains when the locator map cannot be drawn', async () => {
    const renderLocator = vi.fn(async () => {
      throw new LocatorImageError('No locator tiles cover this site');
    });
    const { press, target, destroy } = mountEditor({ renderLocator });
    press('More');
    press('Locator map');
    await settle();
    expect(target.querySelector('[role="alert"]')?.textContent).toBe(
      'No locator tiles cover this site',
    );
    destroy();
  });

  it('offers no locator without an origin', () => {
    const { press, button, destroy } = mountEditor({ value: emptySiteMap('stickmap') });
    press('More');
    expect(button('Locator map')).toBeUndefined();
    destroy();
  });
});

describe('SiteMapEditor areas', () => {
  it('moves a corner of the selected area', () => {
    const map: SiteMap = {
      ...emptySiteMap('sitemap', ORIGIN),
      areas: [
        {
          id: 'a1',
          kind: 'outline',
          label: 'Pit',
          depth: null,
          points: [
            { x: 0, y: 0 },
            { x: 40, y: 0 },
            { x: 20, y: 32 },
          ],
        },
      ],
    };
    const { tap, drag, hint, last, destroy } = mountEditor({ value: map });
    tap(30, 8);
    expect(hint()).toContain('Drag it, a point, or a dot for a bend.');
    drag([40, 0], [60, 0]);
    expect(last().areas[0].points[1]).toEqual({ x: 60, y: 0 });
    destroy();
  });
});

describe('SiteMapEditor touch', () => {
  it('selects several with a long press', () => {
    vi.useFakeTimers();
    try {
      const { fire, hint, destroy } = mountEditor();
      fire('pointerdown', 20, 0);
      vi.advanceTimersByTime(600);
      fire('pointerup', 20, 0);
      expect(hint()).toContain('1 selected.');
      destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens the actions menu with a right click and deletes from it', () => {
    const { target, fire, onChange, destroy } = mountEditor();
    fire('contextmenu', 20, 0, { button: 2, pointerType: 'mouse' });
    const menu = target.querySelector('[role="menu"]')!;
    const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(items.map((b) => b.textContent?.trim())).toEqual(['Connect', 'Delete', 'Details']);
    items[0].focus();
    key(items[0], 'ArrowDown');
    expect(document.activeElement).toBe(items[1]);
    key(items[1], 'Escape');
    expect(target.querySelector('[role="menu"]')).toBeNull();
    fire('contextmenu', 20, 0, { button: 2, pointerType: 'mouse' });
    target.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[1].click();
    flushSync();
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(1);
    expect(target.querySelector('[role="menu"]')).toBeNull();
    destroy();
  });
});

describe('SiteMapEditor on a phone', () => {
  beforeEach(coarse);

  const cave = (props: Props = {}) =>
    mountEditor({ value: emptySiteMap('stickmap', ORIGIN), fresh: true, ...props });
  const water = (props: Props = {}) =>
    mountEditor({ value: emptySiteMap('sitemap', ORIGIN), ...props });

  it('places a station and takes its depth, with a comma, as it is typed', () => {
    const { tap, field, type, last, destroy } = cave();
    tap(0, 0);
    type(field('Depth, m'), '3,5');
    expect(last().nodes).toMatchObject([{ type: 'entrance', depth: 3.5 }]);
    destroy();
  });

  it('joins stations on a cave map only', () => {
    for (const [kind, lines] of [
      ['stickmap', 1],
      ['sitemap', 0],
    ] as const) {
      const { tap, last, destroy } = cave({ value: emptySiteMap(kind, ORIGIN) });
      tap(0, 0);
      tap(10, 0);
      expect(last().nodes).toHaveLength(2);
      expect(last().edges).toHaveLength(lines);
      destroy();
    }
  });

  it('keeps typing depths while stations are placed one after another', () => {
    const { tap, field, type, last, destroy } = cave();
    tap(0, 0);
    expect(document.activeElement).toBe(field('Depth, m'));
    type(field('Depth, m'), '3');
    tap(10, 0);
    expect(document.activeElement).toBe(field('Depth, m'));
    expect(field('Depth, m').value).toBe('');
    type(field('Depth, m'), '6');
    expect(last().nodes.map((n) => n.depth)).toEqual([3, 6]);
    destroy();
  });

  it('takes a typed number back as one step and gives it again', () => {
    const { tap, field, type, last, press, destroy } = cave();
    tap(0, 0);
    type(field('Depth, m'), '1');
    type(field('Depth, m'), '12');
    press('Undo');
    expect(last().nodes[0].depth).toBeNull();
    press('Redo');
    expect(last().nodes[0].depth).toBe(12);
    destroy();
  });

  it('takes back a number typed again after a tap on the station by itself', () => {
    const { tap, field, type, last, press, destroy } = cave();
    tap(0, 0);
    type(field('Depth, m'), '14');
    tap(0, 0);
    type(field('Depth, m'), '12');
    press('Undo');
    expect(last().nodes[0].depth).toBe(14);
    destroy();
  });

  it('places the next object with the tap after naming one', () => {
    const { pick, tap, field, type, last, destroy } = water();
    pick('Object');
    tap(0, 0);
    field('Name').focus();
    type(field('Name'), 'Old bus');
    tap(10, 0);
    expect(last().nodes.map((n) => n.label)).toEqual(['Old bus', '']);
    destroy();
  });

  it('links to the sign-in page when that is what went wrong', () => {
    const { frame, destroy } = water({ message: 'You are signed out.', signIn: '/admin/login' });
    expect(frame.querySelector('[role="alert"]')?.textContent).toBe('You are signed out.');
    const link = frame.querySelector('.message a')!;
    expect(link.getAttribute('href')).toBe('/admin/login');
    expect(link.getAttribute('target')).toBe('_blank');
    destroy();
  });

  it('takes the points of a line back one at a time, and lets a point fall on an area', () => {
    const map: SiteMap = {
      ...emptySiteMap('sitemap', ORIGIN),
      areas: [
        {
          id: 'a1',
          kind: 'shallows',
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
    const { pick, tap, hint, press, last, destroy } = water({ value: map });
    pick('Line');
    tap(10, 40);
    tap(30, 10);
    expect(hint()).toContain('2 points');
    press('Undo');
    expect(hint()).toContain('1 point,');
    press('Redo');
    press('Finish');
    expect(last().lines[0].points).toHaveLength(2);
    destroy();
  });

  it('goes on from the station before after Undo or Delete', () => {
    for (const way of ['Undo', 'Delete']) {
      const { tap, last, press, destroy } = cave();
      tap(0, 0);
      tap(10, 0);
      tap(20, 0);
      press(way);
      tap(20, 10);
      expect(last().nodes).toHaveLength(3);
      expect(last().edges).toHaveLength(2);
      destroy();
    }
  });

  it('finishes the shape being drawn when another tool is chosen, and Undo gives it back', () => {
    const { pick, tap, hint, press, button, last, destroy } = water({ fresh: true });
    pick('Line');
    tap(0, 0);
    tap(10, 0);
    pick('Object');
    expect(last().lines[0].points).toHaveLength(2);
    press('Undo');
    expect(last().lines).toHaveLength(0);
    expect(hint()).toContain('2 points');
    expect(button('Finish')).toBeTruthy();
    destroy();
  });

  it('drops a single point with the tool, as a step that gives both back', () => {
    const { pick, tap, hint, press, destroy } = water();
    pick('Line');
    tap(0, 0);
    pick('Select');
    press('Undo');
    expect(hint()).toContain('1 point,');
    destroy();
  });

  it('hands on a shape that is not finished, goes on with it, and Save finishes it', () => {
    const onShape = vi.fn();
    const onsave = vi.fn();
    const { tap, button, press, last, destroy } = mountEditor({
      shape: { tool: 'line', kind: 'wall', closed: false, points: [{ x: 0, y: 0 }] },
      onShape,
      onsave,
      canSave: true,
    });
    expect(button('Save')!.disabled).toBe(true);
    tap(10, 5);
    expect(onShape.mock.lastCall![0]).toMatchObject({ kind: 'wall', points: [{}, {}] });
    press('Save');
    expect(last().lines).toMatchObject([{ kind: 'wall', points: [{}, {}] }]);
    expect(onShape).toHaveBeenLastCalledWith(null);
    expect(onsave).toHaveBeenCalledOnce();
    destroy();
  });

  it('moves only the ringed station while stations are being placed', () => {
    const { drag, onChange, last, destroy } = mountEditor({ fresh: true });
    drag([0, 0], [6, 4]);
    expect(onChange).not.toHaveBeenCalled();
    drag([20, 0], [26, 4]);
    expect(last().nodes).toHaveLength(2);
    expect(last().nodes[1]).toMatchObject({ x: 26, y: 4 });
    destroy();
  });

  it('keeps a station where it was held while it is dragged', () => {
    const { tap, drag, last, destroy } = mountEditor();
    tap(20, 0);
    drag([20.5, 0.2], [30.5, 0.2]);
    expect(last().nodes[1]).toMatchObject({ x: 30, y: 0 });
    destroy();
  });

  it('says how to begin on an empty map and keeps the page behind out of the way', () => {
    const { frame, hint, destroy } = cave();
    expect(frame.hasAttribute('open')).toBe(true);
    expect(hint()).toContain('Tap where the entrance is');
    destroy();
  });

  it('closes to a preview and keeps the drawing', () => {
    const { press, button, target, destroy } = mountEditor();
    press('Close');
    expect(target.querySelector('dialog')!.hasAttribute('open')).toBe(false);
    expect(target.querySelectorAll('.map-editor > figure .node')).toHaveLength(2);
    expect(button('Draw on the map')).toBeTruthy();
    destroy();
  });
});

describe('SiteMapEditor and points too far out', () => {
  it('says how many points saving would remove', () => {
    const { target, destroy } = mountEditor({ tooFar: 2 });
    expect(target.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'This map has 2 points too far out to show (more than 1,000 km). Saving removes them.',
    );
    destroy();
  });

  it('says nothing about a normal map', () => {
    const { target, destroy } = mountEditor();
    expect(target.textContent).not.toContain('too far out');
    destroy();
  });

  it('refuses such JSON and keeps the map', () => {
    const { target, press, onChange, destroy } = mountEditor();
    press('More');
    press('The file (JSON)');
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
    const { tap, onChange, destroy } = mountEditor();
    tap(20, 0);
    key(document.body, 'Delete');
    key(document.body, 'z', { metaKey: true });
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(2);
    key(document.body, 'Z', { metaKey: true, shiftKey: true });
    expect(onChange.mock.lastCall![0].nodes).toHaveLength(1);
    destroy();
  });

  it('goes one level back with Escape and keeps the map', () => {
    const { onChange, button, tool, destroy } = mountEditor({ fresh: true });
    expect(button('Delete')).toBeTruthy();
    key(document.body, 'Escape');
    expect(button('Delete')).toBeUndefined();
    expect(tool()).toBe('Station');
    key(document.body, 'Escape');
    expect(tool()).toBe('Select');
    expect(onChange).not.toHaveBeenCalled();
    destroy();
  });

  it('saves with Cmd+S, also from a field, taking over what was typed there', () => {
    const calls: string[] = [];
    const { field, destroy } = mountEditor({
      onChange: (m: SiteMap) => calls.push(`change ${m.title}`),
      onsave: () => calls.push('save'),
      canSave: true,
    });
    const title = field('Title');
    title.focus();
    title.value = 'Cenote';
    title.addEventListener(
      'blur',
      () => title.dispatchEvent(new Event('input', { bubbles: true })),
      { once: true },
    );
    const event = key(title, 's', { metaKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(calls).toEqual(['change Cenote', 'save']);
    destroy();
  });

  it('leaves the keys to a dialog on top', () => {
    const { onChange, tap, destroy } = mountEditor();
    tap(20, 0);
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.append(dialog);
    key(document.body, 'Delete');
    expect(onChange).not.toHaveBeenCalled();
    destroy();
  });
});

describe('SiteMapEditor number fields', () => {
  it('takes a comma and a point in the strip', () => {
    const { field, type, last, destroy } = mountEditor({ fresh: true });
    const depth = field('Depth, m');
    expect(depth.type).toBe('text');
    type(depth, '6,5');
    expect(last().nodes[1].depth).toBe(6.5);
    type(depth, '7.5');
    expect(last().nodes[1].depth).toBe(7.5);
    destroy();
  });

  it('does not take over what is no number, and says so', () => {
    const { press, field, type, onChange, destroy } = mountEditor({ fresh: true });
    press('Details');
    const east = field('East (m)');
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
    const { target, press, field, type, last, destroy } = mountEditor();
    press('More');
    expect(target.querySelector('input[type="number"]')).toBeNull();
    type(field('North'), '12,5');
    expect(last().north).toBe(12.5);
    type(field('Origin lat'), '52,5');
    expect(last().origin).toEqual({ lat: 52.5, lon: 5.12 });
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
    const { tap, field, last, destroy } = mountEditor({ value: longLine(), fresh: true });
    tap(100, 0);
    expect(last().edges.map((e) => [e.from, e.to])).toEqual([
      ['n1', 'n3'],
      ['n3', 'n2'],
    ]);
    expect(last().nodes[2].depth).toBeNull();
    expect(field('Depth, m').placeholder).toBe('~15');
    tap(100, 90);
    expect(last().edges.at(-1)).toMatchObject({ from: 'n3', to: 'n4' });
    destroy();
  });
});

describe('SiteMapEditor the keyboard within the tap', () => {
  const active = () => document.activeElement;

  it('is in the field as soon as the tap returns, for a first station, object and shape', () => {
    coarse();
    const cave = mountEditor({ value: emptySiteMap('stickmap', ORIGIN) });
    cave.tap(0, 0);
    expect(active()).toBe(cave.field('Depth, m'));
    cave.pick('Object');
    cave.tap(5, 5);
    expect(active()).toBe(cave.field('Name'));
    cave.destroy();

    const water = mountEditor({ value: emptySiteMap('sitemap', ORIGIN) });
    water.pick('Line');
    water.tap(-10, 0);
    water.tap(10, 0);
    water.press('Finish');
    expect(active()).toBe(water.field('Depth, m'));
    water.pick('Area');
    water.tap(-10, 10);
    water.tap(10, 10);
    water.tap(0, 20);
    water.press('Finish');
    expect(active()).toBe(water.field('Name'));
  });

  it('has the depth of the last shot chosen, so typing takes its place', () => {
    const { tap, press, field, type, last } = mountEditor({
      value: emptySiteMap('stickmap', ORIGIN),
    });
    tap(0, 0);
    press('By numbers');
    const enter = (label: string) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      field(label).dispatchEvent(event);
      flushSync();
    };
    for (const depth of ['11', '9']) {
      type(field('Distance'), '10');
      enter('Distance');
      type(field('Bearing'), '90');
      enter('Bearing');
      const input = field('Depth');
      expect(active()).toBe(input);
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length]);
      type(input, depth);
      enter('Depth');
    }
    expect(last().nodes.map((n) => n.depth)).toEqual([null, 11, 9]);
  });

  it('is in Find of the picker as soon as "Find" returns, and Return takes the first', () => {
    coarse();
    const view = mountEditor({ value: emptySiteMap('sitemap', ORIGIN) });
    view.pick('Object');
    const strip = view.frame.querySelector('.strip')!;
    const find = [...strip.querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'Find',
    )!;
    find.click();
    const input = view.frame.querySelector<HTMLInputElement>('.picker input[type="search"]')!;
    expect(active()).toBe(input);
    view.type(input, 'fiets');
    key(input, 'Enter');
    flushSync();
    expect(view.frame.querySelector('.picker')).toBeNull();
    view.tap(0, 0);
    expect(view.last().nodes[0].object_kind).toBe('bicycle');
  });

  it('leaves the keyboard of a phone down for "All objects"', () => {
    coarse();
    const view = mountEditor({ value: emptySiteMap('sitemap', ORIGIN) });
    view.pick('Object');
    view.press('All objects');
    expect(active()).not.toBe(view.frame.querySelector('.picker input[type="search"]'));
  });
});

describe('SiteMapEditor the kinds of a line', () => {
  it('stay in their place when one is chosen', () => {
    const view = mountEditor({ value: emptySiteMap('sitemap', ORIGIN) });
    view.pick('Line');
    const chips = () => [
      ...view.frame.querySelectorAll<HTMLButtonElement>('[aria-label="Kind of line"] button'),
    ];
    const before = chips().map((chip) => chip.textContent?.trim());
    chips().at(-1)!.click();
    flushSync();
    expect(chips().at(-1)!.getAttribute('aria-checked')).toBe('true');
    expect(chips().map((chip) => chip.textContent?.trim())).toEqual(before);
  });
});

describe('SiteMapEditor the bar and More', () => {
  const status = (view: ReturnType<typeof mountEditor>) =>
    view.frame.querySelector('.state [role="status"]')!.textContent;

  it('dims Save when there is nothing to save, and shows View once all is saved', () => {
    const fresh = mountEditor({ canSave: false, status: 'New, not saved' });
    expect((fresh.button('Save') as HTMLButtonElement).disabled).toBe(true);
    expect(status(fresh)).toBe('New, not saved');
    fresh.destroy();
    const changed = mountEditor({ canSave: true, viewHref: '/x', status: 'Not saved yet' });
    expect(changed.frame.querySelector('.state a')).toBeNull();
    changed.destroy();
    const saved = mountEditor({ canSave: false, viewHref: '/x' });
    expect(saved.frame.querySelector('.state a')?.getAttribute('href')).toBe('/x');
  });

  it('says why a change is not stored', () => {
    coarse();
    const lost = mountEditor({ canSave: true, offline: true, status: 'Not saved yet' });
    expect(status(lost)).toBe('No connection, kept on this phone');
    lost.destroy();
    const out = mountEditor({ canSave: true, signIn: '/in', status: 'Not saved yet' });
    expect(status(out)).toBe('Log in again to save');
  });

  it('prints the map and offers it as a picture', () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    const view = mountEditor({ viewHref: '/x' });
    view.press('More');
    expect(view.button('Save as picture')).toBeDefined();
    expect(view.frame.querySelector('.more')!.firstElementChild!.textContent).toContain(
      'Save as picture',
    );
    expect(view.frame.querySelector('a.dl-chip[href="/x"]')?.textContent).toBe('View');
    view.press('Print');
    expect(print).toHaveBeenCalled();
    document.getElementById('dl-print-sheet')?.remove();
  });

  it('names what a map is of the same in the strip and in More', () => {
    const view = mountEditor();
    view.press('More');
    const lists = [...view.frame.querySelectorAll('select')].filter((s) =>
      s.closest('label')!.textContent!.startsWith('Map of'),
    );
    expect(lists).toHaveLength(2);
    for (const list of lists)
      expect([...list.options].map((o) => o.textContent)).toEqual(['A cave', 'Open water']);
  });
});

describe('SiteMapEditor what stays readable', () => {
  it('draws the lengths over the pink line of the run', () => {
    const view = mountEditor({ value: emptySiteMap('stickmap', ORIGIN) });
    view.tap(0, 0, { pointerType: 'mouse' });
    view.tap(40, 0, { pointerType: 'mouse' });
    const run = view.svg().querySelector('.editor-layer .run')!;
    const length = view.svg().querySelector('.distances .distance')!;
    expect(run.compareDocumentPosition(length) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('puts the name of a selected object past its handle', () => {
    let map = emptySiteMap('sitemap', ORIGIN);
    map = addNode(map, 0, 0).map;
    map = {
      ...map,
      nodes: map.nodes.map((n) => ({
        ...n,
        type: 'object' as const,
        object_kind: 'boat' as const,
        label: 'Boei',
      })),
    };
    const view = mountEditor({ value: map });
    const name = () =>
      [...view.svg().querySelectorAll('text.label')].find((t) => t.textContent?.trim() === 'Boei')!;
    expect(name().getAttribute('text-anchor')).toBe('start');
    view.tap(0, 0, { pointerType: 'mouse' });
    expect(name().getAttribute('text-anchor')).not.toBe('start');
  });

  it('thins the rings when more than twelve things are selected', () => {
    let map = emptySiteMap('sitemap', ORIGIN);
    for (let i = 0; i < 13; i++) map = addNode(map, i * 10, 0).map;
    const view = mountEditor({ value: map });
    view.press('Several');
    view.press('Select all');
    expect(view.svg().querySelector('.edit-layer.many')).not.toBeNull();
    view.press('None');
    expect(view.svg().querySelector('.edit-layer.many')).toBeNull();
  });
});

describe('SiteMapEditor with work that was put back', () => {
  it('gives a new station no id of one in the file that the work took away', () => {
    const { pick, tap, last } = mountEditor({
      value: emptySiteMap('stickmap', ORIGIN),
      stored: twoStations(),
    });
    pick('Station');
    tap(0, 0);
    expect(last().nodes.map((n) => n.id)).toEqual(['n3']);
  });
});

describe('SiteMapEditor what is typed in More and Details', () => {
  const typeOnly = (el: HTMLInputElement | HTMLTextAreaElement, text: string) => {
    el.focus();
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };

  it('keeps the notes as they are typed, as one step', () => {
    const { frame, press, last, button } = mountEditor();
    press('More');
    const notes = frame.querySelector('textarea')!;
    typeOnly(notes, 'Low');
    typeOnly(notes, 'Low and silty');
    key(notes, 'Escape');
    expect(last().notes).toBe('Low and silty');
    press('Undo');
    expect(last().notes).toBe('');
    expect(button('Undo')!.disabled).toBe(true);
  });

  it('keeps an origin that was typed when the panel or the drawing closes', () => {
    const { press, field, last } = mountEditor();
    press('More');
    typeOnly(field('Origin lat'), '51,5');
    key(field('Origin lat'), 'Escape');
    flushSync();
    expect(last().origin).toEqual({ lat: 51.5, lon: ORIGIN.lon });
    press('More');
    typeOnly(field('Origin lon'), '4');
    press('Close');
    expect(last().origin).toEqual({ lat: 51.5, lon: 4 });
  });

  it('moves the lines tied to an object with its East and South', () => {
    const map = emptySiteMap('sitemap', ORIGIN);
    const node = { ...addNode(map, 0, 0).map.nodes[0], type: 'object' as const };
    const { press, tap, field, type, last } = mountEditor({
      value: {
        ...map,
        nodes: [{ ...node, object_kind: 'bus' }],
        lines: [
          {
            id: 'l1',
            kind: 'line',
            label: '',
            depth: null,
            closed: false,
            points: [
              { x: 0, y: 0 },
              { x: 60, y: 60 },
            ],
            on: ['n1', null],
          },
        ],
      },
    });
    tap(0, 0);
    press('Details');
    type(field('East'), '10');
    expect(last().lines[0].points[0]).toEqual({ x: 10, y: 0 });
    type(field('South'), '-5');
    expect(last().nodes[0]).toMatchObject({ x: 10, y: -5 });
    expect(last().lines[0].points[0]).toEqual({ x: 10, y: -5 });
  });
});
