import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import DiveRouteEditor from './DiveRouteEditor.svelte';
import { fakeMap } from '#lib/testing/sharing.js';
import {
  emptyAnnotation,
  type DiveMapAnnotation,
  type SiteMapOut,
} from '#lib/core/dive/sitemap.js';

const stick = fakeMap();
const lake = fakeMap({ id: 'lake-1', kind: 'sitemap', title: 'Lake', edges: [] });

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

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

function stubMedia({ narrow = false, coarse = false } = {}) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('max-width') ? narrow : coarse && query.includes('coarse'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function editor(maps: SiteMapOut[], initial: DiveMapAnnotation | null = null, failing = '') {
  const state = $state({ value: initial, failure: '' });
  const onChange = vi.fn((a: DiveMapAnnotation | null) => (state.value = a));
  const target = document.createElement('div');
  document.body.append(target);
  const app = mount(DiveRouteEditor, {
    target,
    props: {
      maps,
      get value() {
        return state.value;
      },
      onChange,
      get failure() {
        return state.failure;
      },
      unsaved: true,
      onSave: failing
        ? () => {
            state.failure = failing;
            return Promise.resolve(false);
          }
        : undefined,
    },
  });
  flushSync();
  return {
    target,
    onChange,
    current: () => state.value,
    set: (a: DiveMapAnnotation | null) => {
      state.value = a;
      flushSync();
    },
    button: (name: string) =>
      [...target.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim().endsWith(name) || b.getAttribute('aria-label') === name,
      )!,
    tool: (name: string) => {
      [...target.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
        .find((b) => b.textContent?.trim() === name)!
        .click();
      flushSync();
    },
    destroy: () => {
      unmount(app);
      target.remove();
    },
  };
}

function pointer(el: Element, type: string, init: PointerEventInit) {
  el.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...init }),
  );
  flushSync();
}

/** A finger tap that wanders a few pixels between landing and lifting. */
function tap(el: Element, x: number, y: number, wobble = 0) {
  const init = { pointerType: 'touch', clientX: x, clientY: y };
  pointer(el, 'pointerdown', init);
  pointer(el, 'pointermove', { ...init, clientX: x + wobble });
  pointer(el, 'pointerup', { ...init, clientX: x + wobble });
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x + wobble, clientY: y }));
  flushSync();
}

const svgOf = (root: ParentNode) => root.querySelector<SVGSVGElement>('svg.sitemap')!;
const hint = (root: ParentNode) => root.querySelector('.hint')?.textContent?.replace(/\s+/g, ' ');

describe('DiveRouteEditor on a site map', () => {
  it('draws a free track tap by tap, says "Tap" on a touch screen and counts one point', () => {
    stubMedia({ coarse: true });
    const ed = editor([lake]);
    expect(hint(ed.target)).toContain('Tap along the way you swam');
    tap(svgOf(ed.target), 10, 20);
    expect(ed.current()?.path).toEqual([{ x: 10, y: 20 }]);
    expect(hint(ed.target)).toContain('Track of 1 point, 0 m');
    expect(ed.target.querySelector('.track-start')).not.toBeNull();
    tap(svgOf(ed.target), 40, 20, 6);
    expect(ed.current()?.path).toHaveLength(2);
    expect(hint(ed.target)).toContain('Track of 2 points');
    ed.destroy();
  });

  it('dims nothing on a free track', () => {
    const ed = editor([lake]);
    tap(svgOf(ed.target), 10, 20);
    tap(svgOf(ed.target), 30, 20);
    expect(svgOf(ed.target).classList.contains('routed')).toBe(false);
    ed.destroy();
  });

  it('takes back taps, a turn and a clear with Undo, and gives them again', () => {
    const ed = editor([lake]);
    const svg = svgOf(ed.target);
    tap(svg, 0, 0);
    tap(svg, 20, 0);
    tap(svg, 20, 20);
    ed.button('Turned here').click();
    flushSync();
    expect(ed.current()?.turn_at).toBe(2);
    ed.button('Clear route').click();
    flushSync();
    expect(ed.current()?.path).toEqual([]);
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()?.path).toHaveLength(3);
    expect(ed.current()?.turn_at).toBe(2);
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()?.turn_at).toBeNull();
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()?.path).toHaveLength(2);
    ed.button('Redo').click();
    ed.button('Redo').click();
    flushSync();
    expect(ed.current()?.path).toHaveLength(3);
    expect(ed.current()?.turn_at).toBe(2);
    ed.destroy();
  });

  it('keeps the steps while "What happened" is written', () => {
    const ed = editor([lake]);
    tap(svgOf(ed.target), 0, 0);
    const field = [...ed.target.querySelectorAll('label')]
      .find((label) => label.textContent?.includes('What happened'))!
      .querySelector('input')!;
    field.value = 'Turned at the wreck';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()).toMatchObject({ note: '', path: [{}] });
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()?.path).toEqual([]);
    ed.destroy();
  });

  it('forgets the steps when the route was changed elsewhere', () => {
    const ed = editor([lake]);
    tap(svgOf(ed.target), 0, 0);
    expect(ed.button('Undo').disabled).toBe(false);
    ed.set({ ...ed.current()!, path: [{ x: 5, y: 5 }] });
    expect(ed.button('Undo').disabled).toBe(true);
    ed.destroy();
  });

  it('takes back a pin and the track in the order they were made', () => {
    const ed = editor([lake]);
    tap(svgOf(ed.target), 0, 0);
    ed.tool('Note pin');
    tap(svgOf(ed.target), 10, 10);
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()?.pins).toEqual([]);
    expect(ed.current()?.path).toHaveLength(1);
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()?.path).toEqual([]);
    ed.destroy();
  });

  it('turns at the nearest track point even when the tap lands on an object', () => {
    const ed = editor([lake]);
    tap(svgOf(ed.target), 0, 0);
    tap(svgOf(ed.target), 30, 0);
    tap(svgOf(ed.target), 60, 0);
    ed.tool('Turn point');
    expect(hint(ed.target)).toContain('point of the track');
    expect(hint(ed.target)).not.toContain('station');
    tap(ed.target.querySelector('.node[data-id="b"]')!, 31, 1);
    expect(ed.current()?.turn_at).toBe(1);
    ed.destroy();
  });

  it('writes a pin note and the dive note as they are typed', () => {
    const ed = editor([lake]);
    ed.tool('Note pin');
    tap(svgOf(ed.target), 10, 10);
    const note = ed.target.querySelector<HTMLInputElement>('.pin-row input')!;
    note.value = 'found the bus';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    expect(ed.current()?.pins[0].note).toBe('found the bus');
    const what = [...ed.target.querySelectorAll<HTMLInputElement>('input')].at(-1)!;
    what.value = 'cold';
    what.dispatchEvent(new Event('input', { bubbles: true }));
    expect(ed.current()?.note).toBe('cold');
    ed.destroy();
  });
});

describe('DiveRouteEditor on a stick map', () => {
  it('follows the line on station taps and drops a pin where a station was tapped', () => {
    const ed = editor([stick]);
    expect(hint(ed.target)).toContain('Click the first station');
    tap(ed.target.querySelector('.node[data-id="c"]')!, 60, 0, 6);
    expect(ed.current()?.route).toEqual([
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ]);
    ed.tool('Note pin');
    tap(ed.target.querySelector('.node[data-id="b"]')!, 32, 3);
    expect(ed.current()?.pins).toEqual([{ id: 'p1', x: 32, y: 3, note: '' }]);
    expect(ed.current()?.route).toHaveLength(2);
    ed.destroy();
  });

  it('takes the turn back with the legs that reached it', () => {
    const ed = editor([stick]);
    tap(ed.target.querySelector('.node[data-id="c"]')!, 60, 0);
    ed.button('Turned here').click();
    flushSync();
    expect(ed.current()?.turn).toBe('c');
    ed.button('Undo').click();
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()?.route).toEqual([]);
    expect(ed.current()?.turn).toBeNull();
    ed.destroy();
  });
});

describe('DiveRouteEditor corrections', () => {
  it('shortens a route to the station tapped, and drops a turn beyond it', () => {
    const ed = editor([stick]);
    tap(ed.target.querySelector('.node[data-id="c"]')!, 60, 0);
    ed.button('Turned here').click();
    flushSync();
    ed.button('Shorten').click();
    flushSync();
    expect(hint(ed.target)).toContain('where the route should end');
    tap(ed.target.querySelector('.node[data-id="b"]')!, 30, 0);
    expect(ed.current()?.route).toEqual([{ from: 'a', to: 'b' }]);
    expect(ed.current()?.turn).toBeNull();
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()?.route).toHaveLength(2);
    expect(ed.current()?.turn).toBe('c');
    ed.destroy();
  });

  it('shortens a free track at the nearest point', () => {
    const ed = editor([lake]);
    for (const x of [0, 30, 60]) tap(svgOf(ed.target), x, 0);
    ed.button('Shorten').click();
    flushSync();
    tap(svgOf(ed.target), 32, 4);
    expect(ed.current()?.path).toEqual([
      { x: 0, y: 0 },
      { x: 30, y: 0 },
    ]);
    ed.destroy();
  });

  it('moves the selected pin with a finger, as one step', () => {
    const ed = editor([lake]);
    ed.tool('Note pin');
    tap(svgOf(ed.target), 10, 10);
    const pin = ed.target.querySelector('.pin')!;
    const at = (x: number, y: number) => ({ pointerType: 'touch', clientX: x, clientY: y });
    pointer(pin, 'pointerdown', at(10, 10));
    pointer(pin, 'pointermove', at(40, 20));
    pointer(pin, 'pointermove', at(70, 30));
    pointer(pin, 'pointerup', at(70, 30));
    expect(ed.current()?.pins[0]).toMatchObject({ x: 70, y: 30 });
    ed.button('Undo').click();
    flushSync();
    expect(ed.current()?.pins[0]).toMatchObject({ x: 10, y: 10 });
    ed.destroy();
  });

  it('has the route back after another map was chosen by mistake', () => {
    const ed = editor([lake, stick]);
    const select = ed.target.querySelector('select')!;
    const choose = (id: string) => {
      select.value = id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      flushSync();
    };
    choose('lake-1');
    tap(svgOf(ed.target), 10, 10);
    choose(stick.id);
    expect(ed.current()?.path).toEqual([]);
    choose('lake-1');
    expect(ed.current()?.path).toEqual([{ x: 10, y: 10 }]);
    ed.destroy();
  });
});

describe('DiveRouteEditor map choice', () => {
  it('stays without a map after Remove route, even with a single map', () => {
    const ed = editor([lake]);
    tap(svgOf(ed.target), 0, 0);
    ed.button('Remove route').click();
    flushSync();
    expect(ed.onChange).toHaveBeenLastCalledWith(null);
    expect(ed.target.querySelector('select')!.value).toBe('');
    expect(svgOf(ed.target)).toBeNull();
    const select = ed.target.querySelector('select')!;
    select.value = 'lake-1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(ed.current()?.map_id).toBe('lake-1');
    expect(svgOf(ed.target)).not.toBeNull();
    ed.destroy();
  });
});

describe('DiveRouteEditor full screen', () => {
  it('opens the map full screen, draws with the same value and keeps it on Done', () => {
    const ed = editor([lake]);
    ed.button('Expand').click();
    flushSync();
    const dialog = ed.target.querySelector('dialog')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.getAttribute('aria-label')).toBe('Route on the map');
    const labels = [...dialog.querySelectorAll('button')].map(
      (b) => b.getAttribute('aria-label') ?? b.textContent?.trim(),
    );
    expect(labels).toEqual(
      expect.arrayContaining([
        'Close the drawing',
        'Undo',
        'Redo',
        'Done',
        'Route',
        'Turn',
        'Note',
      ]),
    );
    const big = svgOf(dialog);
    expect(big.closest('.frame')!.classList.contains('fill')).toBe(true);
    expect(dialog.querySelector('button[aria-label="Zoom in"]')).not.toBeNull();
    expect(svgOf(ed.target.querySelector('.route-editor')!)).toBeNull();

    tap(big, 10, 10);
    tap(big, 20, 10);
    expect(ed.current()?.path).toHaveLength(2);
    ed.button('Done').click();
    flushSync();
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(ed.current()?.path).toHaveLength(2);
    expect(ed.target.querySelectorAll('.route-editor .track-leg')).toHaveLength(1);
    ed.destroy();
  });

  it('stays open and says why when the server did not take the save', async () => {
    const ed = editor([lake], null, 'You are signed out.');
    ed.button('Expand').click();
    flushSync();
    const dialog = ed.target.querySelector('dialog')!;
    tap(svgOf(dialog), 10, 10);
    ed.button('Save').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('You are signed out.');
    ed.destroy();
  });

  it('on a phone shows a preview and opens full screen when a map is chosen', () => {
    stubMedia({ narrow: true, coarse: true });
    const ed = editor([lake, stick]);
    expect(ed.target.querySelector('[role="radio"]')).toBeNull();
    const select = ed.target.querySelector('select')!;
    select.value = 'lake-1';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    const dialog = ed.target.querySelector('dialog')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    tap(svgOf(dialog), 5, 5);
    expect(ed.current()?.path).toEqual([{ x: 5, y: 5 }]);
    ed.button('Done').click();
    flushSync();
    const preview = svgOf(ed.target.querySelector('.route-editor')!);
    expect(preview.getAttribute('role')).toBe('img');
    expect(ed.button('on the map')).toBeTruthy();
    ed.destroy();
  });

  it('closes an open note with the next tap, whatever the tool, and adds nothing', () => {
    stubMedia({ narrow: true, coarse: true });
    const ed = editor([lake]);
    ed.button('on the map').click();
    flushSync();
    const dialog = ed.target.querySelector('dialog')!;
    tap(svgOf(dialog), 5, 5);
    ed.button('Note').click();
    flushSync();
    tap(svgOf(dialog), 40, 40);
    ed.button('Route').click();
    flushSync();
    tap(dialog.querySelector('.pin')!, 40, 38);
    expect(dialog.querySelector('.pin.selected')).not.toBeNull();
    tap(svgOf(dialog), 90, 90);
    expect(dialog.querySelector('.pin.selected')).toBeNull();
    expect(ed.current()?.path).toHaveLength(1);
    tap(svgOf(dialog), 90, 90);
    expect(ed.current()?.path).toHaveLength(2);
    ed.destroy();
  });
});

describe('DiveRouteEditor on a large cave map', () => {
  it('finds a station by name until the route begins', () => {
    stubMedia({ narrow: true, coarse: true });
    const nodes = Array.from({ length: 30 }, (_, i) => ({
      ...stick.nodes[0],
      id: `s${i}`,
      type: i ? ('station' as const) : ('entrance' as const),
      x: i * 10,
      y: 0,
      label: i === 25 ? 'Breakdown Room' : '',
    }));
    const edges = nodes.slice(1).map((n, i) => ({
      from: nodes[i].id,
      to: n.id,
      distance: null,
      azimuth: null,
      note: '',
      style: 'line' as const,
    }));
    const ed = editor([fakeMap({ nodes, edges })], emptyAnnotation(fakeMap({ nodes, edges })));
    ed.button('on the map').click();
    flushSync();
    const field = ed.target.querySelector<HTMLInputElement>('input[type="search"]')!;
    field.value = 'break';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    ed.button('Breakdown Room').click();
    flushSync();
    expect(ed.target.querySelector('dialog .chosen-ring')).not.toBeNull();
    ed.target
      .querySelector('dialog .node[data-id="s3"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    flushSync();
    expect(ed.target.querySelector('input[type="search"]')).toBeNull();
    expect(ed.target.querySelector('dialog .hint')?.textContent).toContain(
      'Ends at the ringed station',
    );
    ed.destroy();
  });
});

describe('DiveRouteEditor keys', () => {
  function press(k: string, init: KeyboardEventInit = {}, on: Element = document.body) {
    const event = new KeyboardEvent('keydown', {
      key: k,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    on.dispatchEvent(event);
    flushSync();
    return event;
  }

  it('undoes, redoes, lets go of a note and deletes it, wherever the focus is', () => {
    const ed = editor([lake]);
    ed.tool('Note pin');
    const svg = ed.target.querySelector('svg.sitemap')!;
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }));
    flushSync();
    expect(ed.current()!.pins).toHaveLength(1);
    (document.activeElement as HTMLElement).blur();
    press('z', { metaKey: true });
    expect(ed.current()!.pins).toHaveLength(0);
    press('z', { metaKey: true, shiftKey: true });
    expect(ed.current()!.pins).toHaveLength(1);
    svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 50, clientY: 50 }));
    flushSync();
    expect(ed.current()!.pins).toHaveLength(2);
    (document.activeElement as HTMLElement).blur();
    press('Escape');
    press('Delete');
    expect(ed.current()!.pins).toHaveLength(2);
    ed.target.querySelector('.pin')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    flushSync();
    press('Backspace');
    expect(ed.current()!.pins).toHaveLength(1);
    ed.destroy();
  });

  it('saves from the full-screen drawing, and leaves the key to the form otherwise', async () => {
    const onSave = vi.fn(() => Promise.resolve(true));
    const target = document.createElement('div');
    document.body.append(target);
    const app = mount(DiveRouteEditor, {
      target,
      props: { maps: [lake], value: null, onChange: () => {}, unsaved: true, onSave },
    });
    flushSync();
    expect(press('s', { metaKey: true }).defaultPrevented).toBe(false);
    [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Expand')!.click();
    flushSync();
    expect(press('s', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(onSave).toHaveBeenCalledOnce();
    unmount(app);
  });
});
