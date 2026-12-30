import { createPointing } from './pointing.js';
import { describe, expect, it } from 'vitest';
import { normalizeSiteMap, type SiteMap } from '../dive/sitemap.js';
import type { Act, Extra, Hit } from './act.js';
import {
  handlesOf,
  heldAt,
  hitsAt,
  indexMap,
  joinsAt,
  nextThing,
  nextUnder,
  type HitOptions,
  type HoldOptions,
  type Scene,
  type TextBox,
} from './hit.js';

const point = (x: number, y: number) => ({ x, y });
const square = (x: number, y: number, size: number) => [
  point(x, y),
  point(x + size, y),
  point(x + size, y + size),
  point(x, y + size),
];

/** One metre is one pixel at `k` 1. */
const map: SiteMap = normalizeSiteMap({
  kind: 'sitemap',
  nodes: [
    { id: 'a', x: 0, y: 0, type: 'station' },
    { id: 'b', x: 90, y: 0, type: 'station' },
    { id: 'bus', x: 0, y: 200, type: 'object', object_kind: 'bus' },
  ],
  edges: [{ from: 'a', to: 'b' }],
  lines: [
    { id: 'wall', kind: 'wall', points: [point(0, 300), point(100, 300)] },
    { id: 'shore', kind: 'shoreline', points: [point(0, 360), point(100, 360)] },
  ],
  areas: [
    { id: 'lake', kind: 'outline', points: square(-500, -500, 2000) },
    { id: 'band', kind: 'depth', points: square(400, 400, 200) },
  ],
});
const texts: TextBox[] = [
  { of: { on: 'node', id: 'a' }, part: 'name', x: 40, y: -40, w: 40, h: 16, angle: 0 },
];
const scene = (more: Partial<Scene> = {}): Scene => ({
  index: indexMap(map),
  pins: [{ id: 'p', x: 200, y: 200, note: '' }],
  extras: [],
  texts,
  ...more,
});
const touch: HitOptions = { k: 1, pointer: 'touch' };
const mouse: HitOptions = { k: 1, pointer: 'mouse' };
const best = (x: number, y: number, options: HitOptions, more?: Partial<Scene>) =>
  hitsAt(scene(more), x, y, options)[0];

const node = (id: string): Hit => ({ on: 'node', id });
const wall: Hit = { on: 'line', id: 'wall' };
const band: Hit = { on: 'area', id: 'band' };
const lake: Hit = { on: 'area', id: 'lake' };
const route: Extra = { id: 'route', points: [point(0, 700), point(200, 700)] };

describe('what wins, row by row', () => {
  it.each([
    ['a station', -21, 0, touch, 'node'],
    ['beside a station', -23, 0, touch, 'area'],
    ['a station, mouse', -9, 0, mouse, 'node'],
    ['beside a station, mouse', -11, 0, mouse, 'area'],
    ['an object, from the edge of its sign', 0, 235, touch, 'node'],
    ['beside an object', 0, 236, touch, 'area'],
    ['the tip of a mark', 200, 200, mouse, 'pin'],
    ['the sign of a mark above its tip', 200, 178, mouse, 'pin'],
    ['a drawn line', 50, 313, touch, 'line'],
    ['beside a drawn line', 50, 315, touch, 'area'],
    ['a drawn line, mouse', 50, 306, mouse, 'line'],
    ['beside a drawn line, mouse', 50, 308, mouse, 'area'],
    ['the edge of an area', 500, 390, touch, 'area'],
    ['a text', 40, -40, touch, 'text'],
    ['the room around a text', 63, -29, touch, 'text'],
    ['beside a text', 65, -40, touch, 'area'],
  ] as const)('%s', (_, x, y, options, on) => {
    expect(best(x, y, options)?.on).toBe(on);
  });

  it('has nothing to say of an empty spot', () => {
    expect(hitsAt(scene(), 5000, 5000, touch)).toEqual([]);
  });

  it('takes the station from 12 px beside it, also on its line and zoomed out', () => {
    expect(best(12, 0, touch)).toEqual(node('a'));
    expect(best(23, 0, touch)?.on).toBe('edge');
    expect(best(-120, 0, { ...touch, k: 10 }, { texts: [] })?.on).toBe('node');
  });

  it('gives the middle third of a long line to the line, and says where on it', () => {
    const small = indexMap({ ...map, nodes: map.nodes.map((n) => ({ ...n, x: n.x * 0.4 })) });
    const at = (x: number) => hitsAt(scene({ index: small, texts: [] }), x, 0, touch)[0];
    expect(at(18)).toEqual({ on: 'edge', from: 'a', to: 'b', at: 0.5 });
    expect(at(11)?.on).toBe('node');
    const short = indexMap({ ...map, nodes: map.nodes.map((n) => ({ ...n, x: n.x * 0.3 })) });
    expect(hitsAt(scene({ index: short, texts: [] }), 13, 0, touch)[0]?.on).toBe('node');
  });

  it('lets the topmost area win inside, the others under it', () => {
    expect(hitsAt(scene(), 500, 500, touch)).toEqual([band, lake]);
  });

  it('prefers a route to a line just beside it, and tells how far along', () => {
    const over = { extras: [{ ...route, points: [point(0, 301), point(100, 301)] }] };
    expect(best(50, 300, touch, over)).toEqual({ on: 'extra', id: 'route', at: 0.5 });
    expect(hitsAt(scene(over), 50, 300, touch)[1]).toEqual(wall);
  });

  it('uses the reach an extra asks for', () => {
    const wide = { extras: [{ ...route, reach: { touch: 40, mouse: 3 } }] };
    expect(best(50, 735, touch, wide)?.on).toBe('extra');
    expect(best(50, 705, mouse, wide)?.on).toBe('area');
  });

  it('puts a handle of the selection before everything', () => {
    const end: Hit = { on: 'point', of: 'line', id: 'wall', index: 0 };
    expect(best(-11, 300, { ...touch, selection: [wall] })).toEqual(end);
    expect(best(-11, 300, touch)).toEqual(wall);
    expect(best(-8, 300, { ...mouse, selection: [end] })).toEqual(end);
    const near = indexMap({ ...map, nodes: [{ ...map.nodes[0], y: 300, x: -11 }] });
    expect(best(-11, 300, { ...touch, selection: [wall] }, { index: near })).toEqual(end);
  });

  it('turns the texts and marks with the view', () => {
    const turned = { ...mouse, turn: 90 };
    expect(best(40, -60, turned)?.on).toBe('text');
    expect(best(62, -40, turned)?.on).toBe('area');
    expect(best(178, 200, turned)?.on).toBe('pin');
  });

  it('lets a true size count, with what lies on it before it', () => {
    const large = indexMap({
      ...map,
      nodes: [
        ...map.nodes,
        { ...map.nodes[2], id: 'ship', x: 0, y: 900, size: 200, turn: 90 },
        { ...map.nodes[0], id: 'mast', x: 0, y: 950 },
      ] as SiteMap['nodes'],
    });
    const at = (x: number, y: number) => best(x, y, mouse, { index: large });
    expect(at(0, 990)).toEqual(node('ship'));
    expect(at(90, 900)?.on).toBe('area');
    expect(at(0, 953)).toEqual(node('mast'));
  });
});

describe('a placing tool', () => {
  const join: HitOptions = { ...touch, join: true };

  it.each([
    [-14, 0, touch.pointer, true],
    [-15, 0, touch.pointer, false],
    [-8, 0, mouse.pointer, true],
    [-9, 0, mouse.pointer, false],
    [45, 13, touch.pointer, true],
    [45, 15, touch.pointer, false],
  ] as const)('joins only close by: %d, %d with %s', (x, y, pointer, joins) => {
    expect(hitsAt(scene(), x, y, { ...join, pointer }).length > 0).toBe(joins);
  });

  it('lets texts, areas and marks pass', () => {
    expect(hitsAt(scene(), 40, -40, join)).toEqual([]);
    expect(hitsAt(scene(), 400, 500, join)).toEqual([]);
    expect(hitsAt(scene(), 200, 200, join)).toEqual([]);
  });

  it('still has the points of a shape being drawn, to close it', () => {
    const extras: Extra[] = [{ ...route, drag: 'never' }];
    expect(best(0, 712, join, { extras })).toEqual({
      on: 'point',
      of: 'extra',
      id: 'route',
      index: 0,
    });
  });
});

describe('what a drag takes', () => {
  const held = (x: number, y: number, options: HoldOptions, more?: Partial<Scene>) =>
    heldAt(scene(more), x, y, options);

  it('takes with a finger only what is selected, from 28 px', () => {
    expect(held(0, 0, touch)).toBeNull();
    expect(held(-27, 0, { ...touch, selection: [node('a')] })).toEqual(node('a'));
    expect(held(-29, 0, { ...touch, selection: [node('a')] })).toBeNull();
    expect(held(90, 0, { ...touch, selection: [node('a')] })).toBeNull();
  });

  it('takes the name beside the chosen thing alone with a finger', () => {
    const name: Hit = { on: 'text', of: node('a'), part: 'name' };
    expect(held(40, -40, { ...touch, selection: [node('a')] })).toEqual(name);
    expect(held(0, 0, { ...touch, selection: [node('a')] })).toEqual(node('a'));
    expect(held(40, -40, touch), 'not chosen: the finger pans').toBeNull();
    expect(held(40, -40, { ...touch, selection: [node('a'), node('b')] })).not.toEqual(name);
  });

  it('moves a name from its own middle, wherever on it the pointer went down', () => {
    const acts: Act[] = [];
    const { gesture } = createPointing({
      toMap: ({ x, y }) => ({ x, y }),
      scene: () => scene(),
      view: () => ({ k: 1, turn: 0, visible: { minX: -99, minY: -99, maxX: 99, maxY: 99 } }),
      selection: () => [],
      empty: () => 'pan',
      join: () => false,
      act: (act) => void acts.push(act),
      change: () => {},
      busy: () => {},
    });
    const down = { id: 1, x: 30, y: -36, kind: 'mouse' as const, button: 0, shift: false };
    gesture.down(down);
    gesture.move(1, { x: 10, y: -46 });
    gesture.up(1, { x: 10, y: -46 });
    expect(acts.at(-1)).toMatchObject({ type: 'drag', phase: 'end', x: 20, y: -50 });
  });

  it('takes stations, objects, marks, names and a wall at once with a mouse, a shore when selected', () => {
    expect(held(0, 0, mouse)).toEqual(node('a'));
    expect(held(0, 200, mouse)).toEqual(node('bus'));
    expect(held(200, 200, mouse)?.on).toBe('pin');
    expect(held(40, -40, mouse)?.on).toBe('text');
    expect(held(45, 0, mouse)).toBeNull();
    expect(held(20, 300, mouse)).toEqual(wall);
    expect(held(20, 360, mouse), 'the ground pans').toBeNull();
    const shore: Hit = { on: 'line', id: 'shore' };
    expect(held(20, 360, { ...mouse, selection: [shore] })).toEqual(shore);
    expect(held(20, 300, { ...mouse, selection: [wall] })).toEqual(wall);
  });

  it('draws over everything that is not selected in a drawing tool', () => {
    expect(held(0, 0, { ...mouse, drawing: true })).toBeNull();
    expect(held(0, 0, { ...mouse, drawing: true, selection: [node('a')] })).toEqual(node('a'));
  });

  it('takes the thing picked under another one', () => {
    const over = { extras: [{ ...route, points: [point(0, 300), point(100, 300)] }] };
    expect(held(20, 300, { ...mouse, selection: [wall] }, over)).toEqual(wall);
  });

  it('moves an area by its inside only when it is all in view', () => {
    const selection = [band];
    const box = (size: number) => ({ minX: 390, minY: 390, maxX: 390 + size, maxY: 390 + size });
    expect(held(470, 500, { ...touch, selection, visible: box(300) })).toEqual(band);
    expect(held(470, 500, { ...touch, selection, visible: box(100) })).toBeNull();
    expect(held(402, 470, { ...touch, selection, visible: box(100) })).toEqual(band);
  });

  it('bends a route by the middle of a leg at once with a mouse, not near its ends', () => {
    const extras = [{ ...route, pull: true, handles: [], closed: false }];
    const bend = { on: 'mid', of: 'extra', id: 'route', index: 0 };
    expect(held(110, 702, mouse, { extras })).toEqual(bend);
    expect(held(20, 702, mouse, { extras })).toBeNull();
    expect(held(110, 702, touch, { extras })).toBeNull();
    expect(held(110, 702, mouse, { extras: [{ ...extras[0], pull: false }] })).toBeNull();
  });

  it('follows what an extra allows', () => {
    const at = (drag: Extra['drag'], options: HoldOptions, y = 700) =>
      held(100, y, options, { extras: [{ ...route, drag, handles: [], closed: false }] });
    const selection: Hit[] = [{ on: 'extra', id: 'route' }];
    expect(at(undefined, touch)).toBeNull();
    expect(at(undefined, { ...touch, selection })?.on).toBe('extra');
    expect(at('at-once', touch)?.on).toBe('extra');
    expect(at('never', { ...touch, selection })).toBeNull();
    const picture: Extra = {
      id: 'pic',
      points: square(0, 700, 300),
      closed: true,
      drag: 'at-once',
    };
    expect(held(90, 800, touch, { extras: [picture] })).toEqual({ on: 'extra', id: 'pic' });
  });
});

describe('handles', () => {
  const kinds = (options: HitOptions, extras: Extra[] = []) =>
    handlesOf(scene({ extras }), options).map(({ hit }) => `${hit.on} ${hit.index}`);

  it('has points, and dots only where the leg is long enough', () => {
    const selection = [wall];
    expect(kinds({ ...touch, selection })).toEqual(['point 0', 'point 1', 'mid 0']);
    expect(kinds({ ...touch, k: 2.5, selection })).toEqual(['point 0', 'point 1']);
    expect(kinds({ ...mouse, k: 2.5, selection })).toEqual(['point 0', 'point 1', 'mid 0']);
    expect(kinds({ ...touch, selection: [band] })).toHaveLength(8);
  });

  it('shows none for a line among several things', () => {
    expect(kinds({ ...touch, selection: [wall, node('a')] })).toEqual([]);
    const one: Hit = { on: 'point', of: 'line', id: 'wall', index: 1 };
    expect(kinds({ ...touch, selection: [one, node('a')] })).toEqual(['point 1']);
  });

  it('shows those of an extra once it is selected, or always', () => {
    const extra: Extra = { ...route, handles: [1], mids: [0] };
    expect(kinds(touch, [extra])).toEqual([]);
    expect(kinds({ ...touch, selection: [{ on: 'extra', id: 'route' }] }, [extra])).toEqual([
      'point 1',
      'mid 0',
    ]);
    expect(kinds(touch, [{ ...extra, drag: 'at-once' }])).toHaveLength(2);
  });
});

it('goes to the next thing under the same spot, and round again', () => {
  const act = { hit: node('a'), under: [wall, lake] };
  expect(nextUnder(act, null)).toEqual(node('a'));
  expect(nextUnder(act, node('a'))).toEqual(wall);
  expect(nextUnder(act, lake)).toEqual(node('a'));
  expect(nextUnder(act, node('b'))).toEqual(node('a'));
});

it('offers what a dragged station could join, never itself or its own lines', () => {
  const near = scene();
  expect(joinsAt(near, point(0, 0), node('a'), touch)).toEqual([]);
  expect(joinsAt(near, point(88, 0), node('a'), touch)).toEqual([node('b')]);
  expect(joinsAt(near, point(45, 3), node('bus'), touch)[0]?.on).toBe('edge');
});

it('goes from thing to thing in a direction of the screen', () => {
  const from = point(0, 0);
  const except = node('a');
  expect(nextThing(scene(), from, { dx: 1, dy: 0 }, { except })).toEqual(node('b'));
  expect(nextThing(scene(), from, { dx: 0, dy: 1 }, { except })).toEqual(node('bus'));
  expect(nextThing(scene(), from, { dx: -1, dy: 0 }, { except })).toBeNull();
  expect(nextThing(scene(), from, { dx: 0, dy: -1 }, { except, turn: -90 })).toEqual(node('b'));
});

it('finds a thing on the largest map well within a frame', () => {
  const across = 22;
  const nodes = Array.from({ length: 466 }, (_, i) => ({
    id: `n${i}`,
    x: (i % across) * 20,
    y: Math.floor(i / across) * 20,
  }));
  const edges = nodes.slice(1).map((n, i) => ({ from: `n${i}`, to: n.id }));
  const lines = Array.from({ length: 40 }, (_, l) => ({
    id: `l${l}`,
    points: Array.from({ length: 100 }, (__, i) => point(i * 5, l * 11 + (i % 7))),
  }));
  const big = normalizeSiteMap({ nodes, edges, lines });
  const started = performance.now();
  const large = scene({ index: indexMap(big) });
  expect(performance.now() - started).toBeLessThan(100);
  for (const k of [0.1, 1, 5]) {
    const from = performance.now();
    for (let i = 0; i < 100; i++) hitsAt(large, i * 4, i * 4, { ...mouse, k });
    expect((performance.now() - from) / 100).toBeLessThan(16);
  }
});
