import { cleanStroke } from './map-edit.js';
import { describe, expect, it } from 'vitest';
import {
  acceptPlaced,
  addPoint,
  closeOverlay,
  closePart,
  copyRoute,
  drawPoints,
  drawTo,
  followShape,
  movePoint,
  moveParts,
  newPart,
  openOverlay,
  partToMap,
  passesAt,
  placeOnMap,
  removePart,
  removeRoutePoint,
  replaceBetween,
  setLegKind,
  setTurned,
  shorten,
  shortenSpot,
  spotAt,
  stationSpot,
  wayAlong,
} from './overlay-edit.js';
import { placeOverlay } from './overlay.js';
import { overlayEnds, overlayMetres, overlaySentences } from './overlay-text.js';
import {
  normalizeSiteMap,
  type DiveMapAnnotation,
  type SiteMap,
  type SiteMapOut,
} from './sitemap.js';

type Stations = Record<string, [number, number, string?, number?]>;

function draw(stations: Stations, lines: string[], extra: Partial<SiteMap> = {}): SiteMapOut {
  const map = normalizeSiteMap({
    version: 3,
    kind: 'stickmap',
    nodes: Object.entries(stations).map(([id, [x, y, label = '', depth = null]]) => ({
      id,
      x,
      y,
      type: 'station',
      label,
      depth,
    })),
    edges: lines.map((line) => {
      const [from, to] = line.split('-');
      return { from, to };
    }),
    ...extra,
  });
  return { ...map, id: 'm', site_id: 's', sort: 0, revision: 3 } as SiteMapOut;
}

/**
 *      p
 *    /   \
 *  a - b - c - d     with e off c
 */
const CAVE = draw(
  {
    a: [0, 0, 'Pool'],
    b: [20, 0],
    c: [40, 0, '', 12],
    d: [60, 0, 'End', 9],
    e: [40, 30],
    p: [20, 15],
  },
  ['a-b', 'b-c', 'c-d', 'c-e', 'a-p', 'p-c'],
);

const EMPTY: DiveMapAnnotation = {
  map_id: 'm',
  revision: 3,
  route: [],
  turn: null,
  pins: [],
  path: [],
  turn_at: null,
  note: '',
  parts: [],
};

const on = (id: string, map = CAVE) => stationSpot(map, id)!;
const via = (...ids: string[]) => ids.reduce((overlay, id) => drawTo(CAVE, overlay, on(id)), EMPTY);
const names = (overlay: DiveMapAnnotation, part = 0) =>
  overlay.parts![part].points.map(
    (p) => p.node ?? (p.edge ? `${p.edge.from}${p.edge.to}` : `${p.x},${p.y}`),
  );

describe('drawing along the line', () => {
  it('passes every station on the way there and back', () => {
    expect(names(via('a', 'd', 'a'))).toEqual(['a', 'b', 'c', 'd', 'c', 'b', 'a']);
  });

  it('takes the side of a loop that was tapped first, and goes on from there', () => {
    expect(names(via('a', 'p', 'c'))).toEqual(['a', 'p', 'c']);
    const long = draw({ a: [0, 0], p: [5, 9], q: [30, 9], c: [30, 0] }, [
      'a-p',
      'p-q',
      'q-c',
      'a-c',
    ]);
    let overlay = drawTo(long, EMPTY, on('a', long));
    overlay = drawTo(long, overlay, on('p', long));
    expect(names(drawTo(long, overlay, on('c', long)))).toEqual(['a', 'p', 'q', 'c']);
  });

  it('goes back to the junction for the next passage', () => {
    expect(names(via('b', 'd', 'e'))).toEqual(['b', 'c', 'd', 'c', 'e']);
  });

  it('turns halfway a line', () => {
    const spot = spotAt(CAVE, { x: 50, y: 0.5 }, 1);
    expect(spot).toEqual({ x: 50, y: 0, edge: { from: 'c', to: 'd', at: 0.5 } });
    const overlay = drawTo(CAVE, drawTo(CAVE, via('b'), spot), on('b'));
    expect(names(overlay)).toEqual(['b', 'c', 'cd', 'c', 'b']);
  });

  it('goes straight to a spot off the line, and from there to a station', () => {
    const overlay = drawTo(CAVE, drawTo(CAVE, via('a', 'b'), { x: 25, y: -9 }), on('d'));
    expect(names(overlay)).toEqual(['a', 'b', '25,-9', 'd']);
    expect(names(drawTo(CAVE, via('a'), on('d'), { free: true }))).toEqual(['a', 'd']);
  });

  it('draws backwards from the start, and keeps the turn and the kinds in place', () => {
    let overlay = drawTo(CAVE, via('b', 'c'), on('d'), { kind: 'scooter' });
    overlay = setTurned(overlay, { part: '1', point: 2 });
    overlay = drawTo(CAVE, overlay, on('a'), { end: 'start' });
    expect(names(overlay)).toEqual(['a', 'b', 'c', 'd']);
    expect(overlay.turned).toEqual({ part: '1', point: 3 });
    expect(overlay.parts![0].legs).toEqual([{ at: 2, kind: 'scooter' }]);
  });

  it('starts somewhere else, and starts a second part', () => {
    const other = newPart(via('a'), on('e')).overlay;
    expect(other.parts).toHaveLength(1);
    const two = drawTo(CAVE, newPart(via('a', 'b'), on('e')).overlay, on('c'));
    expect([names(two, 0), names(two, 1)]).toEqual([
      ['a', 'b'],
      ['e', 'c'],
    ]);
    expect(new Set(two.parts!.map((p) => p.id)).size).toBe(2);
  });

  it('has no way between stations that no line joins', () => {
    const apart = draw({ a: [0, 0], b: [9, 0] }, []);
    expect(wayAlong(apart, on('a', apart), on('b', apart))).toBeNull();
  });

  it('closes a round: along the line, or straight', () => {
    expect(names(closePart(CAVE, via('a', 'b', 'c'), '1'))).toEqual(['a', 'b', 'c', 'p', 'a']);
    const free = drawPoints(EMPTY, [
      { x: 0, y: 5 },
      { x: 9, y: 5 },
      { x: 9, y: 9 },
    ]);
    const round = closePart(CAVE, free, '1');
    expect(round.parts![0].closed).toBe(true);
    expect(placeOverlay(CAVE, round).parts[0].points).toHaveLength(4);
    expect(names(drawTo(CAVE, round, { x: 1, y: 1 }))).toHaveLength(5);
  });
});

describe('correcting', () => {
  const free = drawPoints(EMPTY, [
    { x: 0, y: 5 },
    { x: 9, y: 5 },
    { x: 9, y: 9 },
    { x: 20, y: 9 },
  ]);

  it('moves, adds and removes a bend', () => {
    expect(names(movePoint(CAVE, free, '1', 1, { x: 8, y: 4 }))[1]).toBe('8,4');
    const turned = setTurned(setLegKind(free, '1', 1, 1, 'scooter'), { part: '1', point: 2 });
    const more = addPoint(turned, '1', 1, { x: 10, y: 7 });
    expect(names(more)).toEqual(['0,5', '9,5', '10,7', '9,9', '20,9']);
    expect(more.turned).toEqual({ part: '1', point: 3 });
    expect(more.parts![0].legs).toEqual([
      { at: 1, kind: 'scooter' },
      { at: 2, kind: 'scooter' },
    ]);
    const fewer = removeRoutePoint(more, '1', 2);
    expect(fewer).toEqual(turned);
    expect(removeRoutePoint(fewer, '1', 2).turned).toBeNull();
    expect(names(removeRoutePoint(free, '1', 3))).toHaveLength(3);
    expect(removePart(free, '1').parts).toEqual([]);
  });

  it('never changes what it was given', () => {
    const before = JSON.stringify(free);
    movePoint(CAVE, free, '1', 0, on('a'));
    shorten(CAVE, free, { part: '1', leg: 1, at: 0.5 });
    moveParts(free, 1, 1);
    expect(JSON.stringify(free)).toBe(before);
  });

  it('takes the other passage in the middle of a cave route', () => {
    const route = setTurned(via('a', 'b', 'd', 'b'), { part: '1', point: 3 });
    const other = replaceBetween(CAVE, route, '1', 0, 2, [on('p')]);
    expect(names(other)).toEqual(['a', 'p', 'c', 'd', 'c', 'b']);
    expect(other.turned).toEqual({ part: '1', point: 3 });
    expect(names(movePoint(CAVE, route, '1', 1, on('p')))).toEqual(names(other));
    expect(
      movePoint(CAVE, setTurned(route, { part: '1', point: 1 }), '1', 1, on('p')).turned,
    ).toEqual({ part: '1', point: 1 });
  });

  it('shortens at the end and at the start, where least goes', () => {
    const there = setTurned(via('a', 'd', 'a'), { part: '1', point: 3 });
    const tap = { x: 20, y: 1 };
    expect(passesAt(there, tap, 2)).toHaveLength(2);
    const end = shorten(CAVE, there, shortenSpot(there, tap, 2)!);
    expect(names(end)).toEqual(['a', 'b', 'c', 'd', 'c', 'b']);
    expect(end.turned).toEqual({ part: '1', point: 3 });
    const start = shorten(CAVE, there, shortenSpot(there, tap, 2, 'start')!, 'start');
    expect(names(start)).toEqual(['b', 'c', 'd', 'c', 'b', 'a']);
    expect(start.turned).toEqual({ part: '1', point: 2 });
    const half = shorten(CAVE, via('a', 'd'), { part: '1', leg: 2, at: 0.25 });
    expect(half.parts![0].points.at(-1)).toEqual({
      x: 45,
      y: 0,
      edge: { from: 'c', to: 'd', at: 0.25 },
    });
    expect(shorten(CAVE, there, { part: '1', leg: 0, at: 0.5 }).turned).toBeNull();
  });

  it('moves a whole part off the line', () => {
    const moved = moveParts(via('a', 'b'), 3, 4);
    expect(moved.parts![0].points).toEqual([
      { x: 3, y: 4 },
      { x: 23, y: 4 },
    ]);
  });
});

describe('shapes', () => {
  const contour = {
    id: 'l1',
    closed: true,
    points: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ],
  };

  it('follows a contour the short way, or the other way round', () => {
    const [a, b] = [
      { x: 5, y: -1 },
      { x: 11, y: 5 },
    ];
    const at = (points: { x: number; y: number }[]) => points.map((p) => [p.x, p.y]);
    expect(at(followShape(contour, a, b))).toEqual([
      [5, 0],
      [10, 0],
      [10, 5],
    ]);
    expect(at(followShape(contour, b, a))).toEqual([
      [10, 5],
      [10, 0],
      [5, 0],
    ]);
    const round = [
      [5, 0],
      [0, 0],
      [0, 10],
      [10, 10],
      [10, 5],
    ];
    expect(at(followShape(contour, a, b, true))).toEqual(round);
    expect(at(followShape(contour, b, a, true))).toEqual(round.toReversed());
    expect(followShape(contour, a, b)[0].on).toEqual(['l1']);
  });

  it('makes a clean line of a stroke', () => {
    const stroke = Array.from({ length: 101 }, (_, i) => ({
      x: Math.min(i, 50),
      y: Math.max(0, i - 50) + (i % 2) * 0.2,
    }));
    const clean = cleanStroke(stroke, 1).points;
    expect(clean).toHaveLength(3);
    expect(clean[0]).toEqual(stroke[0]);
    expect(clean[2]).toEqual(stroke[100]);
  });
});

describe('opening and saving', () => {
  const old: DiveMapAnnotation = {
    ...EMPTY,
    parts: undefined,
    route: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'b' },
    ],
    turn: 'c',
    path: [
      { x: 1, y: 40 },
      { x: 5, y: 44 },
    ],
  };

  it('gives an old overlay parts and brings it back the same', () => {
    const open = openOverlay(CAVE, old);
    expect([names(open, 0), names(open, 1)]).toEqual([
      ['a', 'b', 'c', 'b'],
      ['1,40', '5,44'],
    ]);
    const saved = closeOverlay(CAVE, open);
    expect(saved).toMatchObject({ route: old.route, turn: 'c', path: old.path, turn_at: null });
    expect(openOverlay(CAVE, saved)).toBe(saved);
    expect(closeOverlay(CAVE, saved)).toEqual(saved);
  });

  it('keeps a turn at a station that the route does not pass', () => {
    const open = openOverlay(CAVE, { ...old, turn: 'e' });
    expect(open.parts!.at(-1)).toMatchObject({ points: [{ node: 'e' }] });
    expect(open.turned).toEqual({ part: open.parts!.at(-1)!.id, point: 0 });
  });

  it('shows an older version the whole lines and the longest free piece', () => {
    const half = spotAt(CAVE, { x: 50, y: 0 }, 1);
    let overlay = drawTo(CAVE, drawTo(CAVE, via('b'), half), on('b'));
    overlay = setTurned(overlay, { part: '1', point: 2 });
    const saved = closeOverlay(CAVE, overlay);
    expect(saved.route).toEqual([
      { from: 'b', to: 'c' },
      { from: 'c', to: 'b' },
    ]);
    expect(saved.turn).toBe('c');
    expect(saved.path.map((p) => p.x)).toEqual([40, 50, 40]);
    // Right over a line, with a stop halfway, is that whole line.
    const over = closeOverlay(CAVE, drawTo(CAVE, drawTo(CAVE, via('c'), half), on('d')));
    expect([over.route, over.path]).toEqual([[{ from: 'c', to: 'd' }], []]);
  });

  it('opens an overlay of an older map on the line as it is now', () => {
    const now = draw(
      { a: [0, 0], b: [20, 0], t: [30, 0], c: [40, 0], d: [60, 0], e: [40, 30], p: [20, 15] },
      ['a-b', 'b-t', 't-c', 'c-d', 'c-e', 'a-p', 'p-c'],
    );
    const dive = drawTo(CAVE, via('a', 'b'), spotAt(CAVE, { x: 25, y: 0 }, 1));
    const open = openOverlay({ ...now, revision: 4 }, dive, CAVE);
    expect(open.revision).toBe(4);
    expect(open.parts![0].points.at(-1)).toMatchObject({ x: 25, edge: { from: 'b', to: 't' } });
    const again = placeOverlay({ ...now, revision: 4 }, open);
    expect(again.state).toBe('as-drawn');
  });

  it('keeps the shape when a line is gone, and is settled then', () => {
    const now = { ...draw({ a: [0, 0], b: [20, 0], d: [60, 0] }, ['a-b']), revision: 4 };
    const open = openOverlay(now, via('a', 'd'), CAVE);
    expect(open.parts![0].points.map((p) => p.x)).toEqual([0, 20, 40, 60]);
    expect(placeOverlay(now, open).state).toBe('as-drawn');
  });
});

describe('from one to another', () => {
  it('copies the route of another dive without its notes', () => {
    const other = {
      ...via('a', 'c'),
      note: 'Lovely',
      pins: [{ id: 'p', x: 1, y: 1, note: 'Eel' }],
    };
    const copy = copyRoute(CAVE, other);
    expect([names(copy), copy.pins, copy.note]).toEqual([['a', 'b', 'c'], [], '']);
  });

  it('goes to another map by the names of the stations, and lists what has no place', () => {
    const other = {
      ...draw({ n1: [100, 0, 'Pool'], n2: [100, 30], n3: [100, 60, 'End'] }, ['n1-n2', 'n2-n3']),
      id: 'other',
      revision: 7,
    };
    let overlay = drawTo(CAVE, via('a', 'd'), { x: 60, y: 10 });
    overlay = { ...overlay, pins: [{ id: 'p', x: 60, y: 10, note: 'Eel' }] };
    const { overlay: placed, missing } = placeOnMap(CAVE, overlay, other);
    expect([placed.map_id, placed.revision, missing]).toEqual(['other', 7, []]);
    // Turned a quarter and half the size: 10 m below the end is 5 m beside it.
    const { points } = placed.parts![0];
    expect(points[0].node).toBe('n1');
    expect(points.some((p) => p.node === 'n3')).toBe(true);
    expect(placed.pins[0].x).toBeCloseTo(points.at(-1)!.x);

    const nothing = { ...draw({ z: [0, 0, 'Pool'] }, []), id: 'other', revision: 1 };
    const lost = placeOnMap(CAVE, overlay, nothing);
    expect(names(lost.overlay)).toEqual(['z']);
    expect(lost.missing.map((m) => m.what)).toEqual(['route', 'note']);
    expect(lost.missing[1].text).toContain('Eel');
  });

  it('goes by position when both maps have one', () => {
    const origin = { lat: 45, lon: 5 };
    const from = { ...CAVE, origin };
    const to = {
      ...draw({ z: [0, 0] }, [], { north: 90, origin: { lat: 45 + 10 / 111320, lon: 5 } }),
      id: 'other',
      revision: 1,
    };
    const overlay = drawPoints(EMPTY, [
      { x: 0, y: -10 },
      { x: 20, y: -10 },
    ]);
    const { overlay: placed } = placeOnMap(from, overlay, to);
    // 10 m north of the first origin is the second; its up is east.
    expect(placed.parts![0].points[0].x).toBeCloseTo(0);
    expect(placed.parts![0].points[0].y).toBeCloseTo(0);
    expect(placed.parts![0].points[1].x).toBeCloseTo(0);
    expect(placed.parts![0].points[1].y).toBeCloseTo(-20);
  });

  it('turns a free piece into lines of the map, and lies on them', () => {
    const half = spotAt(CAVE, { x: 50, y: 0 }, 1);
    let overlay = drawTo(CAVE, via('a', 'c'), half);
    overlay = drawTo(CAVE, overlay, { x: 50, y: -20 });
    overlay = drawTo(CAVE, overlay, { x: 70, y: -20 });
    overlay = { ...overlay, parts: [...overlay.parts!, { id: '2', points: [on('c'), on('d')] }] };
    const { map, overlay: next, stations } = partToMap(CAVE, overlay, '1');
    expect(stations).toHaveLength(3);
    expect(map.edges).toHaveLength(CAVE.edges.length + 1 + 2);
    expect(next.revision).toBe(4);
    expect(names(next, 0)).toEqual(['a', 'b', 'c', ...stations]);
    expect(names(next, 1)).toEqual(['c', stations[0], 'd']);
    const saved = { ...map, revision: 4 };
    expect(placeOverlay(saved, next).state).toBe('as-drawn');
    expect(closeOverlay(saved, next).path).toEqual([]);
    expect(closeOverlay(saved, next).route).toHaveLength(7);
  });
});

describe('the text under the map', () => {
  const say = (overlay: DiveMapAnnotation, map = CAVE) =>
    overlaySentences(map, placeOverlay(map, overlay));

  it('says how far, where the dive turned and what was deepest', () => {
    const dive = setTurned(via('a', 'd', 'a'), { part: '1', point: 3 });
    expect(say(dive)).toEqual([
      '120 m swum.',
      'Turned at End (9 m), 60 m from the start.',
      'The deepest point on the route is 12 m near End.',
    ]);
  });

  it('says that the way back is not in the metres when nothing is drawn after the turn', () => {
    const there = setTurned(via('a', 'd'), { part: '1', point: 3 });
    expect(say(there).slice(0, 2)).toEqual([
      '60 m swum in, and back.',
      'Turned at End (9 m), 60 m from the start.',
    ]);
    expect(say(via('a', 'd'))[0]).toBe('60 m swum.');
  });

  it('never breaks off when no station has a name', () => {
    const bare = draw({ a: [0, 0], b: [20, 0, '', 11] }, ['a-b']);
    const dive = setTurned(drawTo(bare, drawTo(bare, EMPTY, on('a', bare)), on('b', bare)), {
      part: '1',
      point: 1,
    });
    expect(say(dive, bare)).toEqual([
      '20 m swum in, and back.',
      'Turned 20 m from the start, at 11 m.',
      'The deepest point on the route is 11 m.',
    ]);
  });

  it('has numbers that add up, and no swimming where there was none', () => {
    const line = draw({ a: [0, 0], b: [10.4, 0], c: [20.8, 0], d: [31.2, 0] }, []);
    const ride = drawTo(line, drawTo(line, EMPTY, on('a', line)), on('b', line), {
      kind: 'scooter',
    });
    expect(say(ride, line)).toEqual(['10 m by scooter.']);
    const up = drawTo(line, ride, on('c', line), { kind: 'surface' });
    // 10.4 of each is 31 together.
    expect(say(drawTo(line, up, on('d', line)), line)[0]).toBe(
      '11 m swum, 10 m by scooter, 10 m at the surface.',
    );
  });

  it('tells scooter and surface apart, and counts notes and marks', () => {
    let dive = drawTo(CAVE, via('a', 'b'), on('d'), { kind: 'scooter' });
    dive = drawTo(CAVE, newPart(dive, on('e')).overlay, on('c'), { kind: 'surface' });
    dive = {
      ...dive,
      pins: [
        { id: 'p', x: 0, y: 0, note: 'x' },
        { id: 'q', x: 0, y: 0, note: '', kind: 'stage' },
      ],
    };
    const lines = say(dive);
    expect(lines[0]).toBe('20 m swum, 40 m by scooter, 30 m at the surface, in 2 parts.');
    expect(lines.at(-1)).toBe('1 note and 1 mark are on the map.');
    expect(say(EMPTY)).toEqual([]);
  });

  it('knows the length, the ends and the way it goes', () => {
    const { parts } = placeOverlay(CAVE, via('a', 'd'));
    expect(overlayMetres(CAVE, parts).total).toBe(60);
    const [ends] = overlayEnds(parts);
    expect([ends.start.node, ends.end.node, ends.middle]).toEqual([
      'a',
      'd',
      { x: 30, y: 0, heading: 0 },
    ]);
  });
});

describe('accepting', () => {
  it('drops nothing of what a later version marks', () => {
    const pin = { id: 'p', x: 1, y: 1, note: '', kind: 'seahorse', minute: 0 };
    const dive = { ...via('a', 'b'), revision: 1, pins: [pin] };
    expect(acceptPlaced(CAVE, dive, placeOverlay(CAVE, dive, CAVE)).pins).toEqual([pin]);
  });
});

describe('what the server refuses', () => {
  const mark = (i: number) => ({ id: `n${i}`, x: i / 100, y: 0, type: 'object' as const });
  const lake = draw({}, []);
  const map = {
    ...lake,
    nodes: Array.from({ length: 12 }, (_, i) => ({ ...CAVE.nodes[0], ...mark(i + 1) })),
  };

  it('is a loose point on more than 8 things, so only the nearest 8 are kept', () => {
    expect(spotAt(map, { x: 0, y: 0 }, 1, true).on).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `n${i}`),
    );
  });

  it('is a station with the id of one that was taken off', () => {
    const points = [
      { x: 0, y: 50 },
      { x: 9, y: 50 },
    ];
    const known = { ...lake, retired_nodes: ['n1'], renamed_nodes: { n2: 'n3' } };
    const overlay = { ...EMPTY, parts: [{ id: '1', points }] };
    expect(partToMap(known, overlay, '1').stations).toEqual(['n4', 'n5']);
  });
});
