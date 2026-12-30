/** Maps with names, depths and lengths close together, and where the view and the sheet put them. */
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import SiteMapView from '../SiteMapView.svelte';
import { mapSheet, overlayShapes } from '#lib/core/map/sheet.js';
import { overlayView } from '#lib/core/dive/overlay-view.js';
import {
  normalizeSiteMap,
  routeKeys,
  type DiveMapAnnotation,
  type SiteMap,
} from '#lib/core/dive/sitemap.js';

/** One level line: every name goes above its station. */
export const LEVEL = normalizeSiteMap({
  kind: 'stickmap',
  to_scale: true,
  nodes: [
    { id: 'a', x: 0, y: 0, type: 'entrance', label: 'Way in', depth: 3 },
    { id: 'b', x: 20, y: 0, label: 'Arch', depth: 6 },
    { id: 'c', x: 32, y: 0, type: 't' },
    { id: 'd', x: 45, y: 0, label: 'Big room', depth: 8 },
    { id: 'e', x: 63, y: 0, type: 'end', label: 'Far end', depth: 10 },
    { id: 'f', x: 34, y: 8, depth: 9 },
    { id: 'g', x: 36, y: 17, depth: 11 },
  ],
  edges: ['a-b', 'b-c', 'c-d', 'd-e', 'c-f', 'f-g'].map((line) => {
    const [from, to] = line.split('-');
    return { from, to };
  }),
});

/** A lake with a long name at its left side, and little beside it. */
export const LAKE = normalizeSiteMap({
  kind: 'sitemap',
  to_scale: true,
  nodes: [
    ['house', 0, 0, 'house', 'The underwater house'],
    ['deck', 24, 1, 'platform', 'Platform'],
    ['bus', 2, 30, 'bus', 'Bus'],
    ['boat', 30, 22, 'boat', 'Sloop'],
    ['tree', 33, 27, 'tree', 'Christmas tree'],
  ].map(([id, x, y, object_kind, label], i) => ({
    id,
    x,
    y,
    type: 'object',
    object_kind,
    label,
    depth: i % 2 ? 6 + i : null,
  })),
  edges: [
    { from: 'house', to: 'bus', style: 'route' },
    { from: 'bus', to: 'boat', distance: 31 },
  ],
  areas: [
    { id: 'r', kind: 'reeds', label: 'Reeds', points: [8, 20, 14].map((x) => ({ x, y: x })) },
  ],
  lines: [
    { id: 's', kind: 'depth', depth: 5, points: [0, 20, 40].map((x) => ({ x, y: 12 + x / 9 })) },
  ],
});

/** A dive of before the kinds of legs and marks: a route out and back, a turn and two notes. */
export const PLAIN: DiveMapAnnotation = {
  map_id: 'm',
  revision: 1,
  route: ['a-b', 'b-c', 'c-d', 'd-c', 'c-b'].map((leg) => {
    const [from, to] = leg.split('-');
    return { from, to };
  }),
  turn: 'd',
  pins: [
    { id: 'p', x: 24, y: 4, note: 'An eel' },
    { id: 'q', x: 45, y: 2, note: '' },
  ],
  path: [],
  turn_at: null,
  note: '',
};

export const PHONE = [390, 420] as const;
export const MAC = [900, 560] as const;

/** Give everything this size, as jsdom has no layout; the caller restores the mocks. */
export async function drawnAt(
  [width, height]: readonly [number, number],
  props: ComponentProps<typeof SiteMapView>,
  zoom = 1,
) {
  const sizes = { clientWidth: width, clientHeight: height };
  const before = Object.keys(sizes).map((key) => {
    const own = Object.getOwnPropertyDescriptor(Element.prototype, key)!;
    Object.defineProperty(Element.prototype, key, {
      configurable: true,
      get: () => sizes[key as keyof typeof sizes],
    });
    return [key, own] as const;
  });
  const target = document.createElement('div');
  const app = mount(SiteMapView, { target, props });
  const settled = async (ms: number) => {
    flushSync();
    await new Promise((done) => setTimeout(done, ms));
    flushSync();
  };
  await settled(5);
  if (zoom !== 1) {
    app.zoomIn(zoom);
    await settled(140);
  }
  const k = app.pixel();
  const labels = [...target.querySelectorAll<SVGTextElement>('g.view text')].map((text) => ({
    text: text.textContent!.trim(),
    x: Math.round((Number(text.getAttribute('x')) / k) * 10) / 10,
    y: Math.round((Number(text.getAttribute('y')) / k) * 10) / 10,
    anchor: text.getAttribute('text-anchor'),
    /** The station or object it belongs to; `x` and `y` are pixels from that. */
    of: text.closest('.node')?.getAttribute('data-id') ?? null,
  }));
  void unmount(app);
  for (const [key, own] of before) Object.defineProperty(Element.prototype, key, own);
  return labels;
}

/** Every text of the public view and the sheet of the maps above, with its place. */
export async function publicLabels(): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  const view = overlayView(LEVEL as Parameters<typeof overlayView>[0], PLAIN);
  const { shown } = view;
  const dive = { route: routeKeys(shown), legs: shown.route, turn: shown.turn, pins: shown.pins };
  const cases: [string, SiteMap, object][] = [
    ['level', LEVEL, {}],
    ['level with a dive', LEVEL, dive],
    ['lake', LAKE, {}],
  ];
  for (const [name, map, extra] of cases) {
    for (const [device, size] of Object.entries({ phone: PHONE, mac: MAC }))
      for (const zoom of [1, 1.6])
        out[`${name}, ${device} x${zoom}`] = (await drawnAt(size, { map, ...extra }, zoom)).map(
          ({ text, x, y, anchor }) => `${text} | ${x} ${y} ${anchor}`,
        );
    const overlay = 'legs' in extra ? overlayShapes(map, view) : [];
    const { svg } = mapSheet({ map, overlay, sign: () => '' });
    out[`${name}, sheet`] = [...svg.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*>([^<]*)/g)].map(
      ([, x, y, text]) => `${text} | ${x} ${y}`,
    );
  }
  return out;
}
