import { flushSync, type ComponentProps } from 'svelte';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/dive/9'), state: {} } }));
vi.mock('$app/navigation', () => ({ afterNavigate: vi.fn(), goto: vi.fn(async () => {}) }));

import DiveDetailPage from '#lib/routes/pages/DiveDetailPage.svelte';
import MapPanel from './MapPanel.svelte';
import SiteMapThumb from './SiteMapThumb.svelte';
import SiteMapView from './SiteMapView.svelte';
import { overlayView } from '#lib/core/dive/overlay-view.js';
import {
  fitAnnotation,
  normalizeSiteMap,
  routeKeys,
  type DiveMapAnnotation,
  type SiteMapOut,
} from '#lib/core/dive/sitemap.js';
import type { Dive, MapRef, SiteDiveRoute } from '#lib/core/dive/types.js';
import { render } from '../ui/__fixtures__/test-utils.js';

function draw(stations: Record<string, [number, number]>, lines: string[], revision = 1) {
  const map = normalizeSiteMap({
    version: 3,
    kind: 'stickmap',
    nodes: Object.entries(stations).map(([id, [x, y]]) => ({ id, x, y, type: 'station' })),
    edges: lines.map((line) => {
      const [from, to] = line.split('-');
      return { from, to };
    }),
  });
  map.nodes[1].depth = 11;
  return { ...map, id: 'm', site_id: 's', sort: 0, revision } as SiteMapOut;
}

const CAVE = draw({ a: [0, 0], b: [30, 8], c: [60, 0], d: [90, 0] }, ['a-b', 'b-c', 'c-d']);
const WITHOUT_B = draw({ a: [0, 0], c: [60, 0], d: [90, 0] }, ['c-d'], 2);

const OLD: DiveMapAnnotation = {
  map_id: 'm',
  revision: 1,
  route: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'b' },
  ],
  turn: 'c',
  pins: [{ id: 'p1', x: 10, y: 4, note: 'Eel' }],
  path: [
    { x: 60, y: 0 },
    { x: 66, y: 12 },
    { x: 60, y: 20 },
  ],
  turn_at: null,
  note: '',
};
const LAKE: DiveMapAnnotation = { ...OLD, route: [], turn: null, turn_at: 1 };

/** Fields of a dive that stay empty here. */
const EMPTY =
  'avg_depth_m surface_temp_c air_temp_c thermocline_m visibility_m visibility_raw section trip types_raw he_pct gas_raw suit weights_kg cylinder pressure_in_bar pressure_out_bar sac_l_min sac_basis safety_stop_min surface_interval conditions difficulty course rating gear_setup guide notes_nl cover_attachment_id profile profile_meta map_annotation map prev_number next_number prev_site_name next_site_name site_dive_index day_index private';

const dive = (fields: Partial<Dive>): Dive =>
  ({
    ...Object.fromEntries(EMPTY.split(' ').map((field) => [field, null])),
    number: 9,
    title: 'Dive',
    gas: 'air',
    mode: 'OC',
    visibility: 'public',
    annotation_stale: false,
    annotation_dropped_legs: 0,
    date: '2026-10-25',
    duration_min: 45,
    max_depth_m: 18,
    site: null,
    tags: [],
    tanks: [],
    buddies: [],
    attachments: [],
    computer: [],
    same_day: [],
    context_facts: [],
    buddy_notes: [],
    body_md: '',
    body_html: '',
    ...fields,
  }) as unknown as Dive;

let destroy: (() => void)[] = [];
afterEach(() => {
  for (const end of destroy) end();
  destroy = [];
});
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function show<Props extends Record<string, unknown>>(
  component: Parameters<typeof render<Props>>[0],
  props: Props,
) {
  const shown = render(component, props);
  destroy.push(shown.destroy);
  return shown.target;
}
const page = (fields: Partial<Dive>) =>
  show(DiveDetailPage, {
    data: { page: 'dive', dive: dive(fields), editHref: '', signing: null, owner: null },
  });
const drawing = (target: HTMLElement) => target.querySelector('svg.sitemap')!.outerHTML;

describe('an overlay of before, on the map it was drawn on', () => {
  it.each([
    ['a route with a track and a note', OLD],
    ['a free track with a turn', LAKE],
    ['a route without a turn', { ...OLD, turn: null, path: [] }],
  ])('looks exactly as it did: %s', (_, annotation) => {
    // What the page gave the view before overlays had parts.
    const before = fitAnnotation(CAVE, annotation);
    const as = show(SiteMapView, {
      map: { ...CAVE, ...normalizeSiteMap(CAVE) },
      title: 'Route of dive 9',
      route: routeKeys(before),
      legs: before.route,
      path: before.path,
      pathTurn: before.turn_at,
      turn: before.turn,
      pins: before.pins,
      endAt: overlayView(CAVE, annotation).endAt,
    });
    expect(overlayView(CAVE, annotation)).toMatchObject({
      shown: before,
      phases: null,
      pieces: [],
      turnAt: null,
    });
    const now = page({ map: CAVE as Dive['map'], map_annotation: annotation as never });
    expect(drawing(now)).toBe(drawing(as));

    const thumb = show(SiteMapThumb, { map: CAVE, annotation: before });
    const small = now.querySelector('svg.thumb');
    if (small) expect(small.outerHTML).toBe(thumb.querySelector('svg.thumb')!.outerHTML);
  });

  it('keeps its text whole when no station has a name', () => {
    const target = page({ map: CAVE as Dive['map'], map_annotation: OLD as never });
    const text = target.querySelector('.map-summary')!.textContent!;
    expect(text).toMatch(/^\d+ m swum/);
    expect(text).toContain('The deepest point on the route is 11 m.');
    expect(text).not.toMatch(/ at\s*[.·]?$/);
  });
});

describe('an overlay on a map that changed', () => {
  const overlay = { state: 'look', reason: 'x', was: CAVE, old_map: false } as never;

  it('is drawn in one stroke when a station of it was removed', () => {
    const view = overlayView(WITHOUT_B, { ...OLD, path: [] }, CAVE);
    expect(view.pieces.map((p) => p.points.map((q) => q.x))).toEqual([
      [0, 30, 60],
      [60, 30],
    ]);
    expect(view.pieces.map((p) => p.phase)).toEqual(['in', 'out']);
    const target = page({
      map: WITHOUT_B as Dive['map'],
      map_annotation: { ...OLD, path: [] } as never,
      overlay,
    });
    expect(target.querySelectorAll('.pieces .piece')).toHaveLength(2);
    expect(target.querySelector('.map-summary')!.textContent).toContain('m swum');
  });

  it('says so when the dive lies on an older map', () => {
    const target = page({
      map: CAVE as Dive['map'],
      map_annotation: OLD as never,
      overlay: { state: 'look', reason: 'x', was: null, old_map: true } as never,
    });
    expect(target.textContent).toContain('This is the one that the dive was drawn on.');
    expect(target.querySelectorAll('.edge.on-route')).toHaveLength(2);
  });

  it('is among all dived lines, but not when it belongs on an older map', () => {
    const maps = [{ ref: 'drawn:m', collection: 'drawn', title: 'Lines', public: true }];
    const route = (number: number, old_map: boolean) => ({
      number,
      date: '2026-02-11',
      title: '',
      annotation: { ...OLD, path: [] },
      overlay: { state: 'look', reason: 'x', was: CAVE, old_map },
    });
    const target = show(MapPanel, {
      maps: maps.map((m) => ({ ...m, drawn: WITHOUT_B })) as unknown as MapRef[],
      siteName: 'Cave',
      routes: [route(5, false), route(6, true)] as unknown as SiteDiveRoute[],
    });
    expect(target.querySelectorAll('.track-leg.all')).toHaveLength(3);
    const chips = target.querySelectorAll<HTMLButtonElement>('.dives button');
    chips[2].click();
    return Promise.resolve().then(() => {
      expect(target.textContent).toContain('This dive was drawn on an older map.');
      expect(target.querySelectorAll('.piece')).toHaveLength(0);
    });
  });
});

describe('an overlay with parts', () => {
  const parts: DiveMapAnnotation = {
    ...OLD,
    route: [],
    path: [],
    turn: null,
    pins: [],
    parts: [
      {
        id: '1',
        points: [
          { x: 0, y: 0, node: 'a' },
          { x: 30, y: 8, node: 'b' },
          { x: 45, y: 4, edge: { from: 'b', to: 'c', at: 0.5 } },
          { x: 30, y: 8, node: 'b' },
          { x: 30, y: 30 },
        ],
        legs: [{ at: 3, kind: 'surface' }],
      },
    ],
    turned: { part: '1', point: 2 },
  };

  it('draws whole lines as lines, and the rest as pieces with their kind', () => {
    const view = overlayView(CAVE, parts);
    expect(view.shown.route).toEqual([{ from: 'a', to: 'b' }]);
    expect(view.pieces.map((p) => [p.phase, p.kind])).toEqual([
      ['in', null],
      ['out', null],
      ['out', 'surface'],
    ]);
    expect(view.turnAt).toEqual({ x: 45, y: 4 });
    const target = page({ map: CAVE as Dive['map'], map_annotation: parts as never });
    expect(target.querySelectorAll('.piece.surface')).toHaveLength(1);
    expect(target.querySelectorAll('.turn-ring')).toHaveLength(1);
  });

  const ridden: DiveMapAnnotation = {
    ...parts,
    pins: [
      { id: 'p1', x: 10, y: 4, note: 'Eel' },
      { id: 'p2', x: 60, y: 4, note: 'on the rope', kind: 'scooter_left' },
    ],
    parts: [
      {
        id: '1',
        points: [
          { x: 0, y: 0, node: 'a' },
          { x: 30, y: 8, node: 'b' },
          { x: 60, y: 0, node: 'c' },
          { x: 30, y: 8, node: 'b' },
        ],
        legs: [{ at: 1, kind: 'scooter' }],
      },
    ],
    turned: { part: '1', point: 2 },
  };

  it('shows legs and marks with a kind as the editor does, and explains just those', () => {
    const target = page({ map: CAVE as Dive['map'], map_annotation: ridden as never });
    const view = target.querySelector('svg.sitemap')!;
    expect(view.querySelectorAll('.piece.scooter')).toHaveLength(1);
    expect(view.querySelectorAll('.core')).toHaveLength(1);
    const pins = [...view.querySelectorAll('.pin')];
    expect(pins.map((pin) => !!pin.querySelector('.mark'))).toEqual([false, true]);
    expect(pins.map((pin) => pin.querySelector('.pin-number')?.textContent)).toEqual(['1 ', '2 ']);
    // The number is on the corner of the flag, clear of the sign, which is 24 wide and 22 high.
    const plate = pins[1].querySelector('.plate')!;
    const unit = Number(pins[1].querySelector('.pin-number')!.getAttribute('font-size')) / 11;
    const [left, top, high] = ['x', 'y', 'height'].map((a) => Number(plate.getAttribute(a)) / unit);
    const [x, y, r] = [left + high / 2, top + high / 2, high / 2];
    expect(Math.hypot(x - 12, y + 30)).toBeGreaterThan(r);
    expect(pins[1].getAttribute('aria-label')).toBe('2 Scooter left: on the rope');
    const key = target.querySelector('.legend')!.textContent!;
    expect(key).toContain('By scooter');
    expect(key).toContain('Scooter left');
    expect(key).not.toMatch(/surface|picked up|Note/);
    expect(target.querySelector('.map-summary')!.textContent).toMatch(
      /^62 m swum, 31 m by scooter\. /,
    );
  });

  it('keeps both ways in sight on a line gone by scooter and swum back', () => {
    const view = overlayView(CAVE, ridden);
    expect(view.shown.route).toEqual([{ from: 'a', to: 'b' }]);
    expect(view.pieces.map((p) => [p.phase, p.kind, !!p.both, p.lines])).toEqual([
      ['in', 'scooter', false, ['b|c']],
      ['out', null, true, ['b|c']],
    ]);
    const target = page({ map: CAVE as Dive['map'], map_annotation: ridden as never });
    const dimmed = [...target.querySelectorAll('.node.off-route')];
    expect(dimmed.map((node) => node.getAttribute('data-id'))).toEqual(['d']);
  });

  it('has no kinds in the key without any', () => {
    const target = page({ map: CAVE as Dive['map'], map_annotation: OLD as never });
    expect(target.querySelector('.legend')!.textContent).not.toMatch(/scooter|surface|Note/i);
    expect(target.querySelector('.mark')).toBeNull();
  });

  it('is drawn on an empty sheet when the site has no drawn map', () => {
    const free = parts.parts![0].points.map(({ x, y }) => ({ x, y }));
    const target = page({
      map: null,
      map_annotation: {
        ...parts,
        map_id: 'locator',
        locator: { lat: 1, lon: 2 },
        parts: [{ id: '1', points: free }],
      } as never,
    });
    expect(target.querySelectorAll('.piece')).toHaveLength(2);
    expect(target.textContent).toContain('Drawn where the site is');
  });
});

describe('What a dive has beyond its map', () => {
  function frameOf(props: Partial<ComponentProps<typeof SiteMapView>> = {}) {
    const { target, destroy } = render(SiteMapView, { map: CAVE, title: 'Map', ...props });
    const [x, y, w, h] = target
      .querySelector('svg[aria-label="Map"]')!
      .getAttribute('viewBox')!
      .split(' ')
      .map(Number);
    destroy();
    return { minX: x, minY: y, maxX: x + w, maxY: y + h };
  }

  it('is in view: a mark with its number, and a part of the route', () => {
    const plain = frameOf();
    const marked = frameOf({
      pins: [{ id: 'p', x: 45, y: plain.minY - 40, kind: 'seen', note: '' }],
    });
    expect(marked.minY).toBeLessThan(plain.minY - 45);
    const points = [
      { x: 90, y: 0 },
      { x: plain.maxX + 50, y: 0 },
    ];
    const swum = frameOf({ pieces: [{ points, phase: 'in', kind: null }] });
    expect(swum.maxX).toBeGreaterThan(plain.maxX + 50);
  });

  it('has the whole drop of a note at the edge of the map in view, with room for words beside it', () => {
    const plain = frameOf();
    const noted = frameOf({ pins: [{ id: 'p', x: 45, y: plain.minY + 1, note: 'the platform' }] });
    const px = (plain.maxX - plain.minX) / 360;
    expect(noted.minY).toBeLessThan(plain.minY + 1 - 27 * px);
  });

  it.each([null, 'seen'])('has a mark (%s) over the route whole in the opening view', (kind) => {
    const lake = draw({ a: [0, 0], b: [400, 0], c: [400, 400], d: [0, 400] }, ['a-b', 'c-d']);
    const points = [
      { x: 180, y: 360 },
      { x: 200, y: 100 },
      { x: 220, y: 360 },
    ];
    const pin = { id: 'p', x: 200, y: 60, kind, note: 'the platform' };
    const { target } = render(SiteMapView, {
      map: lake,
      title: 'Map',
      pieces: [{ points, phase: 'in', kind: null }],
      pins: [pin],
    });
    const box = target.querySelector('svg[aria-label="Map"]')!.getAttribute('viewBox')!;
    const [, top, width] = box.split(' ').map(Number);
    const view = target.querySelector('g.view')!.getAttribute('transform')!;
    const [scale, , , , , f] = view.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
    expect(scale).toBeGreaterThan(1.1);
    const fromTop = (scale * pin.y + f - top) / (width / 360);
    expect(fromTop).toBeGreaterThan(kind ? 46 : 28);
  });

  it('is in the same frame on a phone that is turned, so the zoom stays', () => {
    const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get');
    const pins = [{ id: 'p', x: 45, y: -30, kind: 'seen', note: '' }];
    const [upright, turned] = [393, 852].map((width) => {
      wide.mockReturnValue(width);
      return frameOf({ pins });
    });
    wide.mockRestore();
    expect(turned).toEqual(upright);
  });

  it('leaves the frame as it was for notes and routes on the map', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 90, y: 0 },
    ];
    const pins = [{ id: 'p', x: 45, y: 0, note: 'Eel' }];
    expect(frameOf({ pins, pieces: [{ points, phase: 'in', kind: null }] })).toEqual(frameOf());
  });

  const FREE = {
    pieces: [
      {
        points: [
          { x: 90, y: 80 },
          { x: 90, y: 0 },
          { x: 10, y: 40 },
        ],
        phase: 'in' as const,
        kind: null,
      },
    ],
  };
  const ALONG = {
    legs: [
      { from: 'c', to: 'b' },
      { from: 'b', to: 'a' },
    ],
  };

  /** The scale, the shift and the frame of the opening view. */
  function opening(target: HTMLElement) {
    const svg = target.querySelector('svg[aria-label="Map"]')!;
    const [left, top, width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const view = target.querySelector('g.view')!.getAttribute('transform')!;
    const [scale, , , , e, f] = view.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
    return { left, top, width, height, scale, e, f };
  }

  it('has the north arrow top right, or top left when the dive is there', () => {
    const compassAt = (to: { x: number; y: number }) => {
      const lake = draw({ a: [0, 0], b: [90, 0], c: [90, 80], d: [0, 80] }, ['a-b', 'c-d']);
      const pieces = [{ points: [{ x: 5, y: 78 }, to], phase: 'in' as const, kind: null }];
      const { target, destroy } = render(SiteMapView, { map: lake, title: 'Map', pieces });
      const { left, width } = opening(target);
      const shift = target.querySelector('.compass')!.getAttribute('transform')!;
      destroy();
      return (Number(shift.match(/-?[\d.]+/)![0]) - left) / width;
    };
    expect(compassAt({ x: 90, y: 0 })).toBeGreaterThan(0.9);
    expect(compassAt({ x: 130, y: 0 })).toBeLessThan(0.1);
  });

  it('has arrows where they can be told apart, or else one line with them', () => {
    const lines = ['a-b', 'b-c', 'c-d'];
    const legs = [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'b' },
    ];
    const arrowsOn = (b: number) => {
      const cave = draw({ a: [0, 0], b: [b, 0], c: [100, 0], d: [100, 90] }, lines);
      const { target, destroy } = render(SiteMapView, { map: cave, title: 'Map', legs });
      const count = target.querySelectorAll('.route-arrow').length;
      destroy();
      return count;
    };
    expect(arrowsOn(50)).toBe(3);
    expect(arrowsOn(1), 'none on the short line').toBe(2);
  });

  it('shows where a one-way dive ended, and nothing for one that came back', () => {
    const view = (route: DiveMapAnnotation['route'], turn: string | null) =>
      overlayView(CAVE, { ...OLD, route, turn, path: [], pins: [] }).endAt;
    const there = [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ];
    const back = [
      { from: 'c', to: 'b' },
      { from: 'b', to: 'a' },
    ];
    expect(view(there, null)).toEqual({ x: 60, y: 0 });
    expect(view([...there, ...back], 'c')).toBeNull();
    expect(view(there, 'c'), 'only the way there is drawn').toBeNull();
    const endAt = view(there, null);
    const { target } = render(SiteMapView, { map: CAVE, title: 'Map', legs: there, endAt });
    expect(target.querySelector('.end-ring')?.getAttribute('cx')).toBe('60');
  });

  it('is large enough to read when the dive was short and the cave is long', () => {
    const cave = draw({ a: [0, 0], b: [50, 10], c: [100, 0], d: [4000, 0] }, ['a-b', 'b-c', 'c-d']);
    const { target } = render(SiteMapView, {
      map: cave,
      title: 'Map',
      legs: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' },
      ],
    });
    const { width, scale } = opening(target);
    expect((100 * scale) / width).toBeGreaterThan(0.25);
  });

  it.each([
    ['a free route', FREE],
    ['a route along lines', ALONG],
    ['a place on a map without a dive', {}],
  ])('%s is not under the zoom buttons when the page opens', (_, route) => {
    vi.useFakeTimers();
    const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(360);
    const high = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(290);
    const place = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return this.matches('svg') ? new DOMRect(0, 0, 360, 290) : new DOMRect(212, 238, 140, 44);
    });
    const lake = draw({ a: [0, 0], b: [90, 0], c: [90, 80], d: [0, 80] }, ['a-b', 'b-c', 'c-d']);
    const start = { x: 90, y: 80 };
    const { target } = render(SiteMapView, { map: lake, title: 'Map', ...route });
    const onScreen = () => {
      const { left, top, width, height, scale, e, f } = opening(target);
      const unit = Math.max(width / 360, height / 290);
      return {
        x: (scale * start.x + e - left) / unit + (360 - width / unit) / 2,
        y: (scale * start.y + f - top) / unit + (290 - height / unit) / 2,
      };
    };
    const covered = ({ x, y }: { x: number; y: number }) => x > 212 && x < 352 && y > 238;
    expect(covered(onScreen()), 'it would lie under them').toBe(true);
    vi.advanceTimersByTime(500);
    flushSync();
    expect(covered(onScreen())).toBe(false);
    expect(onScreen().y).toBeGreaterThan(0);
    for (const spy of [wide, high, place]) spy.mockRestore();
    vi.useRealTimers();
  });

  it('stays in sight when the frame is not higher than its zoom buttons', () => {
    vi.useFakeTimers();
    const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(360);
    const high = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(50);
    const place = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return this.matches('svg') ? new DOMRect(0, 0, 360, 50) : new DOMRect(8, 3, 344, 44);
    });
    const lake = draw({ a: [0, 0], b: [90, 0], c: [90, 80] }, ['a-b', 'b-c']);
    const { target } = render(SiteMapView, { map: lake, title: 'Map' });
    vi.advanceTimersByTime(500);
    flushSync();
    const { scale } = opening(target);
    for (const spy of [wide, high, place]) spy.mockRestore();
    vi.useRealTimers();
    expect(scale).toBeGreaterThan(0.5);
    expect(target.innerHTML).not.toContain('Infinity');
  });

  it('has the whole route in its small picture, also past the drawing', () => {
    const past = [
      { x: 0, y: 0 },
      { x: 40, y: -300 },
    ];
    const pieces = [{ phase: 'in' as const, points: past }];
    const { target, destroy } = render(SiteMapThumb, { map: CAVE, pieces } as never);
    const [, top] = target.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
    destroy();
    expect(top).toBeLessThan(-300);
  });

  it('never writes a length over the arrow of a leg', () => {
    const cave = draw({ a: [0, 0], b: [12, 0], c: [100, 0] }, ['a-b', 'b-c']);
    const legs = [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ];
    const route = routeKeys({ ...OLD, route: legs });
    const { target, destroy } = render(SiteMapView, { map: cave, title: 'Map', legs, route });
    const pixel = opening(target).width / 800 / opening(target).scale;
    const lengths = [...target.querySelectorAll('.distance')].map((text) =>
      Number(text.getAttribute('x')),
    );
    const arrows = [...target.querySelectorAll('.route-arrow')].map((arrow) => {
      const [x, , , along] = arrow
        .getAttribute('transform')!
        .match(/-?[\d.]+(?:e-?\d+)?/g)!
        .map(Number);
      return x + along;
    });
    destroy();
    expect(lengths).toContain(56);
    for (const at of lengths)
      for (const arrow of arrows) expect(Math.abs(at - arrow) / pixel).toBeGreaterThan(28);
  });
});
