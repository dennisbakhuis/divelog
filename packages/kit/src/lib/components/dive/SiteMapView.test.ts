import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SiteMapView from './SiteMapView.svelte';
import { render } from '../ui/__fixtures__/test-utils.js';
import type { Hit } from '#lib/core/map/act.js';
import type { RoutePiece } from '#lib/core/dive/overlay-view.js';
import { edgeKey, type MapNode, type SiteMap } from '#lib/core/dive/sitemap.js';

function node(id: string, x: number): MapNode {
  return {
    id,
    x,
    y: 0,
    type: 'station',
    label: '',
    depth: null,
    object_kind: null,
    left: null,
    right: null,
    color: null,
  };
}

const map: SiteMap = {
  version: 3,
  kind: 'stickmap',
  title: 'Line',
  north: 0,
  nodes: [node('a', 0), node('b', 30), node('c', 60)],
  edges: [
    { from: 'a', to: 'b', distance: 30, azimuth: null, note: '', style: 'line' },
    { from: 'b', to: 'c', distance: 30, azimuth: null, note: '', style: 'line' },
  ],
  areas: [],
  lines: [],
  notes: '',
  origin: null,
  underlay: null,
  to_scale: true,
};

/** Svelte makes one observer for all, at the first component: each tells that a size changed. */
const resized: (() => void)[] = [];

/** The lines of the grid, each as its own piece of the one path they are drawn with. */
const gridOf = (target: Element) =>
  target.querySelector('.grid path')!.getAttribute('d')!.split('M').slice(1);

describe('SiteMapView on a dive', () => {
  it('gives every named mark a role, so its name is allowed', () => {
    const target = document.createElement('div');
    const app = mount(SiteMapView, { target, props: { map } });
    flushSync();
    const named = [...target.querySelectorAll('g[aria-label]')];
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((mark) => !mark.hasAttribute('role'))).toEqual([]);
    void unmount(app);
  });

  beforeAll(() => {
    globalThis.ResizeObserver ??= class {
      private readonly tell: ResizeObserverCallback;
      constructor(tell: ResizeObserverCallback) {
        this.tell = tell;
      }
      observe(target: Element) {
        const entry = { target } as ResizeObserverEntry;
        resized.push(() => this.tell([entry], this as unknown as ResizeObserver));
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  it('labels only the route until the reader asks for every length', () => {
    const target = document.createElement('div');
    const route = new Set([edgeKey('a', 'b')]);
    const app = mount(SiteMapView, {
      target,
      props: { map, route, legs: [{ from: 'a', to: 'b' }] },
    });
    flushSync();
    expect(target.querySelectorAll('.edge.on-route .distance')).toHaveLength(1);
    expect(target.querySelectorAll('.distance')).toHaveLength(1);
    (target.querySelector('button[aria-label="Line lengths"]') as HTMLButtonElement).click();
    flushSync();
    expect(target.querySelectorAll('.distance')).toHaveLength(2);
    unmount(app);
  });

  it('keeps every length on without a route, and in the editor', () => {
    for (const props of [{ map }, { map, editable: true, route: new Set([edgeKey('a', 'b')]) }]) {
      const target = document.createElement('div');
      const app = mount(SiteMapView, { target, props });
      flushSync();
      expect(target.querySelectorAll('.distance')).toHaveLength(2);
      unmount(app);
    }
  });

  it('offers full screen only where the browser supports it', () => {
    const target = document.createElement('div');
    const original = HTMLElement.prototype.requestFullscreen;
    const app = mount(SiteMapView, { target, props: { map } });
    flushSync();
    const present = !!target.querySelector('button[aria-label="Full screen"]');
    expect(present).toBe(typeof original === 'function');
    unmount(app);

    const requested: Element[] = [];
    HTMLElement.prototype.requestFullscreen = function (this: HTMLElement) {
      requested.push(this);
      return Promise.resolve();
    };
    try {
      const again = mount(SiteMapView, { target, props: { map } });
      flushSync();
      (target.querySelector('button[aria-label="Full screen"]') as HTMLButtonElement).click();
      expect(requested).toEqual([target.querySelector('.frame')]);
      unmount(again);
    } finally {
      HTMLElement.prototype.requestFullscreen = original;
    }
  });
});

const free: SiteMap = { ...map, kind: 'sitemap', edges: [] };

function pointer(el: Element, type: string, init: PointerEventInit = {}) {
  el.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...init }),
  );
  flushSync();
}

function touchTap(el: Element, from: { x: number; y: number }, to = from, pointerId = 1) {
  const init = { pointerType: 'touch', pointerId };
  pointer(el, 'pointerdown', { ...init, clientX: from.x, clientY: from.y });
  pointer(el, 'pointermove', { ...init, clientX: to.x, clientY: to.y });
  pointer(el, 'pointerup', { ...init, clientX: to.x, clientY: to.y });
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: to.x, clientY: to.y }));
  flushSync();
}

function stubCoarse(coarse: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: coarse && query.includes('coarse'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

describe('SiteMapView with fingers', () => {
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

  it('dims nothing for an empty route, as a free-drawn track has', () => {
    const { target, destroy } = render(SiteMapView, {
      map: free,
      route: new Set<string>(),
      path: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
      ],
    });
    expect(target.querySelector('svg.routed')).toBeNull();
    expect(target.querySelectorAll('.node.off-route')).toHaveLength(0);
    expect(target.querySelectorAll('.distance')).toHaveLength(0);
    destroy();

    const routed = render(SiteMapView, { map, route: new Set([edgeKey('a', 'b')]) });
    expect(routed.target.querySelector('svg.routed')).not.toBeNull();
    expect(routed.target.querySelectorAll('.node.off-route')).toHaveLength(1);
    routed.destroy();
  });

  it('counts a touch tap that wanders a few pixels as a tap on the station', () => {
    const onNodeClick = vi.fn();
    const onNodeMove = vi.fn();
    const onCanvasClick = vi.fn();
    const { target, destroy } = render(SiteMapView, {
      map,
      editable: true,
      onNodeClick,
      onCanvasClick,
    });
    const b = target.querySelector('.node[data-id="b"]')!;
    touchTap(b, { x: 30, y: 0 }, { x: 36, y: 3 });
    expect(onNodeClick).toHaveBeenCalledWith('b', false);
    expect(onCanvasClick).not.toHaveBeenCalled();
    destroy();

    const drawing = render(SiteMapView, { map, editable: true, onNodeClick, onNodeMove });
    touchTap(drawing.target.querySelector('.node[data-id="c"]')!, { x: 60, y: 0 }, { x: 66, y: 0 });
    expect(onNodeMove).not.toHaveBeenCalled();
    expect(onNodeClick).toHaveBeenLastCalledWith('c', false);
    drawing.destroy();
  });

  it('pans instead of dragging a station that cannot move', () => {
    const onNodeClick = vi.fn();
    const { target, destroy } = render(SiteMapView, { map, editable: true, onNodeClick });
    const b = target.querySelector('.node[data-id="b"]')!;
    const before = target.querySelector('g.view')!.getAttribute('transform');
    touchTap(b, { x: 30, y: 0 }, { x: 70, y: 0 });
    expect(onNodeClick).not.toHaveBeenCalled();
    expect(target.querySelector('g.view')!.getAttribute('transform')).not.toBe(before);
    destroy();
  });

  it('lets a station tap fall through to the canvas when stations take no clicks', () => {
    const onCanvasClick = vi.fn();
    const { target, destroy } = render(SiteMapView, { map, editable: true, onCanvasClick });
    touchTap(target.querySelector('.node[data-id="b"]')!, { x: 31, y: 2 });
    expect(onCanvasClick).toHaveBeenCalledWith(31, 2);
    destroy();
  });

  it('pans on a slow drag made of tiny steps', () => {
    const { target, destroy } = render(SiteMapView, { map });
    const svg = target.querySelector('svg')!;
    const before = target.querySelector('g.view')!.getAttribute('transform');
    pointer(svg, 'pointerdown', { pointerType: 'mouse', clientX: 0, clientY: 0 });
    for (let x = 1; x <= 12; x++) pointer(svg, 'pointermove', { clientX: x, clientY: 0 });
    pointer(svg, 'pointerup', { clientX: 12, clientY: 0 });
    expect(target.querySelector('g.view')!.getAttribute('transform')).not.toBe(before);
    destroy();
  });

  it('leaves a Safari pinch to the pointers while two fingers are down', () => {
    const { target, destroy } = render(SiteMapView, { map });
    const svg = target.querySelector('svg')!;
    const gesture = (type: string, scale: number) => {
      svg.dispatchEvent(
        Object.assign(new Event(type, { cancelable: true }), {
          scale,
          rotation: 0,
          clientX: 0,
          clientY: 0,
        }),
      );
      flushSync();
    };
    const transform = () => target.querySelector('g.view')!.getAttribute('transform');
    const before = transform();
    pointer(svg, 'pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 0, clientY: 0 });
    pointer(svg, 'pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 20, clientY: 0 });
    gesture('gesturestart', 1);
    gesture('gesturechange', 2);
    expect(transform()).toBe(before);
    pointer(svg, 'pointerup', { pointerId: 1 });
    pointer(svg, 'pointerup', { pointerId: 2 });
    gesture('gesturestart', 1);
    gesture('gesturechange', 2);
    expect(transform()).not.toBe(before);
    destroy();
  });

  it('takes over touch gestures only after a tap, not on the first touch', () => {
    const { target, destroy } = render(SiteMapView, { map });
    const svg = target.querySelector('svg')!;
    pointer(svg, 'pointerdown', { pointerType: 'touch', clientX: 0, clientY: 0 });
    expect(svg.classList.contains('active')).toBe(false);
    pointer(svg, 'pointermove', { pointerType: 'touch', clientX: 40, clientY: 0 });
    pointer(svg, 'pointerup', { pointerType: 'touch', clientX: 40, clientY: 0 });
    expect(svg.classList.contains('active')).toBe(false);
    pointer(svg, 'pointerdown', { pointerType: 'touch', pointerId: 2 });
    pointer(svg, 'pointercancel', { pointerType: 'touch', pointerId: 2 });
    expect(svg.classList.contains('active')).toBe(false);
    touchTap(svg, { x: 5, y: 5 }, { x: 5, y: 5 }, 3);
    expect(svg.classList.contains('active')).toBe(true);
    destroy();
  });

  it('shows the first point of a track while editing, and every vertex', () => {
    const one = render(SiteMapView, { map: free, editable: true, path: [{ x: 5, y: 5 }] });
    expect(one.target.querySelector('.track-start')).not.toBeNull();
    one.destroy();
    const three = render(SiteMapView, {
      map: free,
      editable: true,
      path: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 20, y: 0 },
      ],
    });
    expect(three.target.querySelectorAll('.track-point')).toHaveLength(2);
    expect(three.target.querySelectorAll('.track-leg')).toHaveLength(2);
    three.destroy();
    const reader = render(SiteMapView, { map: free, path: [{ x: 5, y: 5 }] });
    expect(reader.target.querySelector('.track')).toBeNull();
    reader.destroy();
  });

  it('draws every overlaid track', () => {
    const { target, destroy } = render(SiteMapView, {
      map: free,
      tracks: [
        {
          path: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
          ],
          turn: null,
        },
        {
          path: [
            { x: 0, y: 5 },
            { x: 10, y: 5 },
            { x: 10, y: 15 },
          ],
          turn: 1,
        },
      ],
    });
    expect(target.querySelectorAll('.track-leg.all')).toHaveLength(3);
    destroy();
  });

  it('gives fingers larger station targets and can drop its zoom buttons', () => {
    stubCoarse(true);
    const { target, destroy } = render(SiteMapView, { map, editable: true, zoomControls: false });
    const hit = target.querySelector('.node .hit')!;
    const fine = Number(hit.getAttribute('r'));
    expect(target.querySelector('button[aria-label="Zoom in"]')).toBeNull();
    destroy();
    stubCoarse(false);
    const mouse = render(SiteMapView, { map, editable: true });
    const r = Number(mouse.target.querySelector('.node .hit')!.getAttribute('r'));
    expect(fine / r).toBeCloseTo(22 / 14);
    expect(mouse.target.querySelector('button[aria-label="Zoom in"]')).not.toBeNull();
    mouse.destroy();
  });
});

describe('SiteMapView labels and opening view', () => {
  function named(id: string, x: number, y: number, label: string, depth: number | null = null) {
    return {
      ...node(id, x),
      y,
      type: 'object' as const,
      label,
      depth,
      object_kind: 'tree' as const,
    };
  }
  const shore = {
    id: 'shore',
    kind: 'shoreline' as const,
    label: '',
    depth: null,
    closed: false,
    points: [
      { x: -400, y: -300 },
      { x: 400, y: 300 },
    ],
  };
  const lake: SiteMap = {
    ...map,
    kind: 'sitemap',
    edges: [],
    nodes: [
      named('a', 0, 0, 'Kirschbaum', 8.5),
      named('b', 1, 1, 'Weihnachtsbaumwald', 6.7),
      named('c', 40, 30, 'Frosch', 11),
    ],
    lines: [shore],
  };

  it('draws a turned and sized object, and a name where it was put', () => {
    const target = document.createElement('div');
    const [a, ...rest] = lake.nodes;
    const props = {
      map: {
        ...lake,
        nodes: [{ ...a, turn: 45, size: 200, label_dx: -60, label_dy: 20 }, ...rest],
      },
    };
    const app = mount(SiteMapView, { target, props });
    flushSync();
    const [first, second] = target.querySelectorAll('.nodes .upright > g');
    expect(first.getAttribute('transform')).toBe('rotate(45)');
    expect(second.hasAttribute('transform')).toBe(false);
    const name = [...target.querySelectorAll('text.label')].find(
      (text) => text.textContent === 'Kirschbaum',
    )!;
    expect(name.getAttribute('text-anchor')).toBe('middle');
    expect(Number(name.getAttribute('x'))).toBeCloseTo(-60);
    expect(name.closest('.node')!.getAttribute('aria-roledescription')).toBe('Tree');
    unmount(app);
  });

  it('draws a kind it does not know as another object', () => {
    const target = document.createElement('div');
    const nodes = ['hoverboard', 'other'].map((object_kind) => ({
      ...named('x', 0, 0, ''),
      object_kind,
    }));
    const drawn = nodes.map((node) => {
      const app = mount(SiteMapView, { target, props: { map: { ...lake, nodes: [node] } } });
      flushSync();
      const html = target.querySelector('.nodes')!.innerHTML;
      unmount(app);
      return html;
    });
    expect(drawn[0]).toBe(drawn[1]);
  });

  it('drops the labels that find no free spot, keeping the node itself named', () => {
    const crowd: SiteMap = {
      ...lake,
      nodes: [
        ...['Baum', 'Kuh', 'Schild', 'Fahrrad', 'Toiletten', 'Flosse'].map((label, i) =>
          named(`o${i}`, 0, 0, label),
        ),
      ],
    };
    const target = document.createElement('div');
    const app = mount(SiteMapView, { target, props: { map: crowd } });
    flushSync();
    const labels = [...target.querySelectorAll('text.label')].map((t) => t.textContent);
    expect(labels[0]).toBe('Baum');
    expect(labels.length).toBeLessThanOrEqual(4);
    expect(target.querySelector('[aria-label="Flosse"]')).not.toBeNull();
    unmount(app);
  });

  it('shows depths under the names only once zoomed in', () => {
    const target = document.createElement('div');
    const app = mount(SiteMapView, { target, props: { map: lake } });
    flushSync();
    expect(target.querySelectorAll('text.depth')).toHaveLength(0);
    (target.querySelector('button[aria-label="Zoom in"]') as HTMLButtonElement).click();
    flushSync();
    expect([...target.querySelectorAll('text.depth')].map((t) => t.textContent)).toContain('↓11 m');
    unmount(app);
  });

  it('opens on the objects rather than the whole shore, and resets to that view', () => {
    const target = document.createElement('div');
    const app = mount(SiteMapView, { target, props: { map: lake } });
    flushSync();
    const view = target.querySelector('g.view')!;
    const opening = view.getAttribute('transform');
    const scale = Number(/matrix\(([^ ]+)/.exec(opening!)![1]);
    expect(scale).toBeGreaterThan(2);
    expect(target.querySelector('button[aria-label="Reset view"]')).toBeNull();
    (target.querySelector('button[aria-label="Zoom in"]') as HTMLButtonElement).click();
    flushSync();
    (target.querySelector('button[aria-label="Reset view"]') as HTMLButtonElement).click();
    flushSync();
    expect(view.getAttribute('transform')).toBe(opening);
    unmount(app);
  });

  /** Where a place of the map is in the frame, both in the units of the viewBox. */
  function inside(target: HTMLElement, x: number, y: number): boolean {
    const [left, top, width, height] = target
      .querySelector('svg.sitemap')!
      .getAttribute('viewBox')!
      .split(' ')
      .map(Number);
    const [a, , , d, e, f] = target
      .querySelector('g.view')!
      .getAttribute('transform')!
      .match(/-?[\d.]+(e-?\d+)?/g)!
      .map(Number);
    const at = { x: a * x + e, y: d * y + f };
    return at.x >= left && at.x <= left + width && at.y >= top && at.y <= top + height;
  }

  it('shows a dive whole that goes past the drawing, on its page and in the editor', () => {
    const small: SiteMap = { ...lake, nodes: [named('a', 0, 0, 'Bus')], lines: [] };
    const pins = [
      { id: 'p1', x: 0, y: 0, note: 'in' },
      { id: 'p2', x: 300, y: 150, note: 'far' },
    ];
    const page = document.createElement('div');
    const shown = mount(SiteMapView, { target: page, props: { map: small, pins } });
    flushSync();
    expect(inside(page, 0, 0)).toBe(true);
    expect(inside(page, 300, 150)).toBe(true);
    unmount(shown);

    const size = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const high = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600);
    const desk = document.createElement('div');
    const editor = mount(SiteMapView, {
      target: desk,
      props: {
        map: small,
        pins,
        editable: true,
        steady: true,
        opening: { minX: -20, minY: -20, maxX: 320, maxY: 170 },
      },
    });
    flushSync();
    expect(inside(desk, 0, 0)).toBe(true);
    expect(inside(desk, 300, 150)).toBe(true);
    unmount(editor);
    size.mockRestore();
    high.mockRestore();
  });

  it.each([
    ['an area', { on: 'area', id: 'room' }],
    ['a line', { on: 'line', id: 'wall' }],
    ['a leg', { on: 'edge', from: 'p', to: 'q', at: 0.5 }],
    ['the depth of a station', { on: 'text', of: { on: 'node', id: 'p' }, part: 'depth' }],
    ['the name of an area', { on: 'text', of: { on: 'area', id: 'room' }, part: 'name' }],
  ] as [string, Hit][])('keeps %s in sight when the keyboard opens', (_, hit) => {
    const low = [
      { x: 10, y: 180 },
      { x: 30, y: 180 },
      { x: 20, y: 184 },
    ];
    const lower: SiteMap = {
      ...lake,
      nodes: [named('top', 0, 0, 'Bus'), named('p', 10, 180, ''), named('q', 30, 184, '')],
      edges: [
        { from: 'p', to: 'q', distance: null, azimuth: null, note: '', style: 'line' },
      ] as SiteMap['edges'],
      lines: [
        { id: 'wall', kind: 'wall', label: '', depth: null, points: low },
      ] as unknown as SiteMap['lines'],
      areas: [
        { id: 'room', kind: 'other', label: '', depth: null, points: low },
      ] as unknown as SiteMap['areas'],
    };
    const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const high = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600);
    const target = document.createElement('div');
    const app = mount(SiteMapView, {
      target,
      props: {
        map: lower,
        steady: true,
        onact: () => {},
        selection: [hit],
        opening: { minX: -100, minY: -20, maxX: 100, maxY: 200 },
      },
    });
    flushSync();
    high.mockReturnValue(250);
    for (const tell of resized) tell();
    flushSync();
    expect(inside(target, 20, 181)).toBe(true);
    unmount(app);
    wide.mockRestore();
    high.mockRestore();
  });

  it('makes the dots of a long cave smaller, so the line stays in sight', () => {
    const cave = (step: number): SiteMap => ({
      ...lake,
      nodes: Array.from({ length: 80 }, (_, i) => node(`s${i}`, i * step)),
      edges: Array.from({ length: 79 }, (_, i) => ({
        from: `s${i}`,
        to: `s${i + 1}`,
        distance: null,
        azimuth: null,
        note: '',
        style: 'line',
      })) as SiteMap['edges'],
      lines: [],
      areas: [],
    });
    const { target, destroy } = render(SiteMapView, { map: cave(5) });
    const pixel =
      Number(target.querySelector('svg.sitemap')!.getAttribute('viewBox')!.split(' ')[2]) / 800;
    const dot = Number(target.querySelector('.node .upright circle')!.getAttribute('r')) / pixel;
    destroy();
    expect(dot * 2).toBeLessThan(5 / pixel);
    expect(dot).toBeLessThan(3);
  });

  it('fills the whole frame with its grid, also around a flat drawing', () => {
    const flat: SiteMap = {
      ...lake,
      nodes: [named('p', 0, 0, 'In'), named('q', 100, 0, 'Out')],
      lines: [],
      areas: [],
    };
    const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const high = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
    const { target, destroy } = render(SiteMapView, { map: flat, fill: true });
    const [, top, bottom] = /^\S+ (\S+)V(\S+)$/.exec(gridOf(target)[0])!.map(Number);
    const [, , across] = target.querySelector('svg.sitemap')!.getAttribute('viewBox')!.split(' ');
    destroy();
    wide.mockRestore();
    high.mockRestore();
    expect(bottom - top).toBeGreaterThanOrEqual(Number(across) * 0.99);
  });

  it('has the north arrow and the scale in the corners of the frame, also of a flat drawing', () => {
    const flat = { ...lake, nodes: [named('p', 0, 0, 'In'), named('q', 100, 0, 'Out')] };
    const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const high = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
    const { target, destroy } = render(SiteMapView, {
      map: { ...flat, lines: [], areas: [], to_scale: true },
      fill: true,
    });
    const [, , across] = target.querySelector('svg.sitemap')!.getAttribute('viewBox')!.split(' ');
    const [north, scale] = ['.compass', '.scale'].map((of) =>
      Number(/ (-?[\d.]+)\)/.exec(target.querySelector(of)!.getAttribute('transform')!)![1]),
    );
    destroy();
    wide.mockRestore();
    high.mockRestore();
    expect((scale - north) / (Number(across) / 400)).toBeCloseTo(350, 0);
  });

  it('shows a reef whole when coming closer would gain little', () => {
    const area = (top: number) =>
      ({
        id: 'reef',
        kind: 'coral',
        label: '',
        depth: null,
        points: [
          { x: top, y: top },
          { x: 60, y: top },
          { x: 60, y: 100 },
        ],
      }) as unknown as SiteMap['areas'][number];
    const opening = (top: number) => {
      const nodes = [named('p', 0, 0, 'In'), named('q', 60, 100, 'Out')];
      const { target, destroy } = render(SiteMapView, {
        map: { ...lake, nodes, lines: [], areas: [area(top)] },
      });
      const moved = target.querySelector('g.view')!.getAttribute('transform')!;
      destroy();
      return Number(/\((-?[\d.]+)/.exec(moved)![1]);
    };
    expect(opening(-10)).toBe(1);
    expect(opening(-900)).toBeGreaterThan(1.3);
  });

  it('keeps the N of the north arrow in the frame of a map that lies on its side', () => {
    const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const high = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
    const fromRight = (north: number) => {
      const { target, destroy } = render(SiteMapView, { map: { ...lake, north }, fill: true });
      const [minX, , width, height] = target
        .querySelector('svg.sitemap')!
        .getAttribute('viewBox')!
        .split(' ')
        .map(Number);
      const shift = target.querySelector('.compass')!.getAttribute('transform')!;
      const unit = Math.max(width, height) / 400;
      const right = minX + width / 2 + 200 * unit;
      destroy();
      return (right - Number(/\((-?[\d.]+) /.exec(shift)![1])) / unit;
    };
    const [up, sideways] = [fromRight(0), fromRight(-90)];
    wide.mockRestore();
    high.mockRestore();
    expect(up).toBeCloseTo(24, 0);
    // The middle of the N is 24 px from the middle of the arrow, and half the N is some 5 px.
    expect(sideways).toBeGreaterThanOrEqual(24 + 5);
  });

  it('opens a map with nothing to come closer to in the middle', () => {
    const at = (x: number, y: number) => [
      { x, y },
      { x: x + 3, y },
      { x, y: y + 3 },
    ];
    const areas = ['sand', 'other'].map((kind, i) => ({
      id: kind,
      kind,
      label: '',
      depth: null,
      points: at(i * 8, i * 8),
    })) as unknown as SiteMap['areas'];
    const { target, destroy } = render(SiteMapView, {
      map: { ...lake, nodes: [], edges: [], lines: [], areas },
    });
    const moved = target.querySelector('g.view')!.getAttribute('transform');
    destroy();
    expect(moved).toBe('matrix(1 0 0 1 0 0)');
  });

  it('writes names and depths large enough to read', () => {
    const { target, destroy } = render(SiteMapView, {
      map: {
        ...lake,
        nodes: [named('p', 0, 0, 'Bus'), { ...node('q', 40), depth: 7 }],
        lines: [],
        areas: [],
      },
    });
    const pixel =
      Number(target.querySelector('svg.sitemap')!.getAttribute('viewBox')!.split(' ')[2]) / 800;
    const sizes = [...target.querySelectorAll('.node text')].map(
      (text) => Number(text.getAttribute('font-size')) / pixel,
    );
    destroy();
    expect(sizes.map(Math.round)).toEqual([14, 13]);
  });

  it('sets a length beside the dot that bends the route there', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
    ];
    const above = (mids: number[]) => {
      const { target, destroy } = render(SiteMapView, {
        map,
        onact: () => {},
        extras: [{ id: 'route:1', points, handles: [0, 1], mids }],
        selection: [{ on: 'extra', id: 'route:1' }] as Hit[],
      });
      const [first, second] = [...target.querySelectorAll('text.distance')].map((text) =>
        Number(text.getAttribute('y')),
      );
      destroy();
      return [first < 0, second < 0];
    };
    expect(above([0])).toEqual([true, false]);
    expect(above([])).toEqual([false, false]);
  });

  it('shows the whole drawing in the editor', () => {
    const target = document.createElement('div');
    const app = mount(SiteMapView, { target, props: { map: lake, editable: true } });
    flushSync();
    expect(target.querySelector('g.view')?.getAttribute('transform')).toBe('matrix(1 0 0 1 0 0)');
    unmount(app);
  });

  it('moves a name off a line that runs through its first spot', () => {
    const wreck = named('w', 0, 0, 'Wrack');
    const posts = [
      { ...node('s1', 1), y: -30 },
      { ...node('s2', 1), y: 30 },
    ];
    const line: SiteMap['edges'][number] = {
      from: 's1',
      to: 's2',
      distance: null,
      azimuth: null,
      note: '',
      style: 'line',
    };
    const anchorOf = (site: SiteMap) => {
      const target = document.createElement('div');
      const app = mount(SiteMapView, { target, props: { map: site } });
      flushSync();
      const anchor = target.querySelector('text.label')?.getAttribute('text-anchor');
      unmount(app);
      return anchor;
    };
    const open: SiteMap = { ...lake, lines: [], nodes: [wreck, ...posts] };
    expect(anchorOf(open)).toBe('start');
    expect(anchorOf({ ...open, edges: [line] })).toBe('end');
  });

  it('sets every label at 12 px or more on screen', () => {
    const target = document.createElement('div');
    const app = mount(SiteMapView, { target, props: { map: lake } });
    flushSync();
    const svg = target.querySelector('svg.sitemap')!;
    const [, , width] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const scale = Number(
      /matrix\(([^ ]+)/.exec(target.querySelector('g.view')!.getAttribute('transform')!)![1],
    );
    const k = width / 800 / scale;
    for (const text of target.querySelectorAll('g.view text')) {
      expect(Number(text.getAttribute('font-size')) / k).toBeGreaterThanOrEqual(12 - 1e-6);
    }
    unmount(app);
  });
});

describe('a click that Safari moves to something close by', () => {
  it('stays where the finger was', () => {
    const onCanvasClick = vi.fn();
    const onNodeClick = vi.fn();
    const { target, destroy } = render(SiteMapView, {
      map: free,
      editable: true,
      onCanvasClick,
      onNodeClick,
    });
    const svg = target.querySelector('svg')!;
    const near = target.querySelector('.node')!;
    const touch = { pointerType: 'touch', clientX: 20, clientY: 30 };
    pointer(svg, 'pointerdown', touch);
    pointer(svg, 'pointerup', touch);
    near.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 2, clientY: 3 }),
    );
    expect(onCanvasClick).toHaveBeenCalledExactlyOnceWith(20, 30);
    expect(onNodeClick).not.toHaveBeenCalled();
    destroy();
  });
});

describe('a route beside the lines of the map', () => {
  it('has the lengths above it, and leaves them where they were without one', () => {
    const drawn = (pieces: RoutePiece[]) => {
      const { target, destroy } = render(SiteMapView, { map, pieces });
      const lengths = [...target.querySelectorAll('.distance')].filter((t) => t.textContent);
      const over = [...target.querySelectorAll('.pieces, .distance')].map((e) => e.tagName);
      destroy();
      return { count: lengths.length, over };
    };
    const without = drawn([]);
    const withOne = drawn([
      {
        kind: null,
        phase: 'in',
        points: [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
        ],
      },
    ]);
    expect(without.count).toBeGreaterThan(0);
    expect(withOne.count).toBe(without.count);
    expect(withOne.over[0]).toBe('g');
  });
});

describe('pins beside stations', () => {
  it('keeps the words of a mark clear of its flag, and a note where it always was', () => {
    const beside = (kind?: string) => {
      const target = document.createElement('div');
      const pins = [{ id: 'p1', x: 30, y: 60, note: 'Left here', ...(kind ? { kind } : {}) }];
      const app = mount(SiteMapView, { target, props: { map, pins } });
      flushSync();
      const words = target.querySelector('.pin-note')!;
      const unit = Number(words.getAttribute('font-size')) / 12;
      const x = Math.abs(Number(words.getAttribute('x'))) / unit;
      void unmount(app);
      return x;
    };
    expect(beside('scooter_left') - beside()).toBeCloseTo(4, 0);
  });

  it('takes the first click on a pin after a click on a station', () => {
    const onPinClick = vi.fn();
    const { target, destroy } = render(SiteMapView, {
      map,
      editable: true,
      onNodeClick: () => {},
      onPinClick,
      onPinMove: () => {},
      pins: [{ id: 'p1', x: 200, y: 200, note: 'Jump' }],
    });
    const click = (el: Element, at: number) => {
      const init = { clientX: at, clientY: at };
      pointer(el, 'pointerdown', { pointerType: 'mouse', ...init });
      pointer(el, 'pointerup', { pointerType: 'mouse', ...init });
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
      flushSync();
    };
    click(target.querySelector('.node')!, 0);
    click(target.querySelector('.pin')!, 200);
    expect(onPinClick).toHaveBeenCalledOnce();
    destroy();
  });
});

describe('SiteMapView with broken shapes', () => {
  const draw = (broken: SiteMap) => {
    const target = document.createElement('div');
    const app = mount(SiteMapView, { target, props: { map: broken } });
    flushSync();
    return { target, app };
  };

  it('draws past a line and a band without points', () => {
    const { target, app } = draw({
      ...map,
      lines: [{ id: 'l', kind: 'line', label: 'Rope', depth: null, closed: false, points: [] }],
      areas: [{ id: 'a', kind: 'depth', label: '', depth: 5, points: [] }],
    });
    expect(target.querySelector('svg')).not.toBeNull();
    unmount(app);
  });

  it('draws no grid where it would take more lines than a page can hold', () => {
    const { target, app } = draw({ ...map, nodes: [node('a', 0), node('b', 900_000)], edges: [] });
    expect(gridOf(target).length).toBeLessThan(1000);
    unmount(app);
  });

  it('ends the grid of a map so far out that a step no longer changes a number', () => {
    const far = 1e18;
    const { target, app } = draw({ ...map, nodes: [node('a', far), node('b', far)], edges: [] });
    expect(gridOf(target).length).toBeLessThan(2000);
    unmount(app);
  });
});

describe('a name without an object', () => {
  const named: MapNode = {
    ...node('t', 30),
    type: 'object',
    object_kind: 'text',
    label: 'Cathedral',
  };
  const unnamed: MapNode = { ...node('u', 45), type: 'object', object_kind: 'text' };
  const texts: SiteMap = { ...map, nodes: [...map.nodes, { ...named, depth: 12 }, unnamed] };

  function drawn(editable: boolean) {
    const target = document.createElement('div');
    const app = mount(SiteMapView, { target, props: { map: texts, editable } });
    flushSync();
    return { target, app };
  }

  it('is its name alone, without a sign, a depth or a kind for a screen reader', () => {
    const { target, app } = drawn(false);
    const marks = target.querySelectorAll('.node.name-only');
    expect(marks).toHaveLength(1);
    expect(marks[0].getAttribute('aria-label')).toBe('Cathedral');
    expect(marks[0].hasAttribute('aria-roledescription')).toBe(false);
    expect(marks[0].querySelectorAll('path, rect, circle:not(.hit)')).toHaveLength(0);
    expect(marks[0].textContent?.trim()).toBe('Cathedral');
    expect(marks[0].querySelector('text')?.getAttribute('text-anchor')).toBe('middle');
    void unmount(app);
  });

  it('can still be found in an editor when it has no name yet', () => {
    const { target, app } = drawn(true);
    const marks = target.querySelectorAll('.node.name-only');
    expect(marks).toHaveLength(2);
    expect(marks[1].querySelector('text.unnamed')?.textContent?.trim()).toBe('Text');
    void unmount(app);
  });
});
