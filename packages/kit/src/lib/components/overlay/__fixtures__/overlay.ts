/** A small cave and a small lake to draw on, and the acts of a finger on them. */

import { normalizeSiteMap, type MapKind, type SiteMapOut } from '#lib/core/dive/sitemap.js';
import type { Act, Hit } from '#lib/core/map/act.js';

type Stations = Record<string, [number, number]>;

export function drawn(
  stations: Stations,
  lines: string[],
  kind: MapKind = 'stickmap',
  extra: Record<string, unknown> = {},
): SiteMapOut {
  const map = normalizeSiteMap({
    kind,
    to_scale: true,
    nodes: Object.entries(stations).map(([id, [x, y]], i) => ({
      id,
      type: i === 0 ? 'entrance' : 'station',
      x,
      y,
      depth: i * 5,
      label: id.toUpperCase(),
    })),
    edges: lines.map((line) => {
      const [from, to] = line.split('-');
      return { from, to };
    }),
    ...extra,
  } as never);
  return {
    ...map,
    id: 'one',
    site_id: 'site',
    sort: 0,
    revision: 3,
    title: '',
    changelog: [],
    updated_at: null,
    from_commons: false,
  };
}

/** A main line a-b-c-d of 100 m each leg, with a side passage b-e. */
export const CAVE = drawn({ a: [0, 0], b: [100, 0], c: [200, 0], d: [300, 0], e: [100, 100] }, [
  'a-b',
  'b-c',
  'c-d',
  'b-e',
]);

export const LAKE = drawn({ shore: [0, 0] }, [], 'sitemap', {
  lines: [
    {
      id: 'contour',
      kind: 'depth',
      depth: 10,
      points: [
        { x: 0, y: 200 },
        { x: 100, y: 220 },
        { x: 200, y: 200 },
      ],
    },
  ],
});

const NOTHING: Hit = { on: 'nothing' };

export function tap(x: number, y: number, hit: Hit = NOTHING, under: Hit[] = []): Act {
  return { type: 'tap', x, y, hit, under, pointer: 'touch', shift: false };
}

export const node = (id: string): Hit => ({ on: 'node', id });

export function tapNode(map: SiteMapOut, id: string): Act {
  const found = map.nodes.find((n) => n.id === id)!;
  return tap(found.x, found.y, node(id));
}

export function drag(
  phase: 'start' | 'move' | 'end' | 'cancel',
  hit: Hit,
  x: number,
  y: number,
  dx = 0,
  dy = 0,
): Act {
  return { type: 'drag', phase, hit, x, y, dx, dy, under: [], pointer: 'touch', shift: false };
}

export function stroke(points: { x: number; y: number }[]): Act {
  const at = points.at(-1)!;
  return {
    type: 'stroke',
    phase: 'end',
    points,
    ...at,
    hit: NOTHING,
    under: [],
    pointer: 'touch',
    shift: false,
  };
}
