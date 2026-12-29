import { describe, expect, it } from 'vitest';
import {
  addTiedLine,
  allThings,
  canRemovePoint,
  changeMap,
  changeThings,
  cleanStroke,
  dragHandle,
  duplicateObject,
  extendLine,
  guessDepth,
  insertPoint,
  labelAnchor,
  moveLabel,
  objectHandle,
  removePoint,
  removePoints,
  removeStation,
  sizeObject,
  splitEdge,
  thingsInside,
  turnObject,
  useLengthForMap,
} from './map-edit.js';
import {
  findNode,
  mapBounds,
  moveLinePoint,
  moveNode,
  normalizeSiteMap,
  removeNode,
  toLatLon,
  type SiteMap,
} from './sitemap.js';

const LINE = [
  { x: 0, y: 20 },
  { x: 10, y: 20 },
  { x: 20, y: 30 },
];

/** Entrance, two stations and an end in a row, a bus and a car beside it, a line, an area. */
function cave(): SiteMap {
  return normalizeSiteMap({
    kind: 'stickmap',
    nodes: [
      { id: 'ent', x: 0, y: 0, type: 'entrance', depth: 2 },
      { id: 'a', x: 10, y: 0, depth: 6 },
      { id: 'b', x: 30, y: 0, depth: 10 },
      { id: 'end', x: 40, y: 0, type: 'end' },
      { id: 'bus', x: 10, y: 20, type: 'object', object_kind: 'bus', label: 'Bus' },
      { id: 'car', x: 50, y: 20, type: 'object', object_kind: 'car' },
    ],
    edges: [
      { from: 'ent', to: 'a', distance: 12 },
      { from: 'a', to: 'b', distance: 24, azimuth: 90, note: 'low' },
      { from: 'b', to: 'end' },
    ],
    lines: [{ id: 'l1', kind: 'line', points: LINE }],
    areas: [{ id: 'a1', kind: 'sand', points: LINE }],
    origin: { lat: 50, lon: 5 },
  });
}

const line = (map: SiteMap, id = 'l1') => map.lines.find((l) => l.id === id)!;
const saved = (map: SiteMap) => normalizeSiteMap(JSON.parse(JSON.stringify(map)));

describe('a map without the new fields', () => {
  it('is read without them', () => {
    expect(JSON.stringify(cave())).not.toMatch(/"(turn|size|label_dx|label_dy|on)"/);
  });

  it('drops values that are no turn, size, place or tie', () => {
    const map = normalizeSiteMap({
      nodes: [{ id: 'a', x: 0, y: 0, turn: 'x', size: -1, label_dx: 5e6 }],
      lines: [{ id: 'l', points: LINE, on: ['gone', 3, null] }],
    });
    expect(map.nodes[0]).not.toHaveProperty('turn');
    expect(map.nodes[0]).not.toHaveProperty('size');
    expect(map.nodes[0]).not.toHaveProperty('label_dx');
    expect(map.lines[0]).not.toHaveProperty('on');
  });

  it('keeps the ties beside their points when a point is left out', () => {
    const map = normalizeSiteMap({
      nodes: [{ id: 'a', x: 0, y: 0 }],
      lines: [{ id: 'l', points: [{ x: 9e9, y: 0 }, ...LINE], on: [null, null, 'a'] }],
    });
    expect(map.lines[0].on).toEqual([null, 'a', null]);
  });
});

describe('objects', () => {
  it('turns and sizes an object, and puts it back', () => {
    const map = sizeObject(turnObject(cave(), 'bus', -90), 'bus', 11);
    expect(findNode(map, 'bus')).toMatchObject({ turn: 270, size: 11 });
    expect(saved(map)).toEqual(map);
    expect(sizeObject(turnObject(map, 'bus', null), 'bus', null)).toEqual(cave());
    expect(mapBounds(sizeObject(cave(), 'car', 100), 0).maxX).toBe(100);
  });

  it('does not turn a station or take a size that is none', () => {
    const map = cave();
    expect(turnObject(map, 'a', 10)).toBe(map);
    expect(sizeObject(map, 'bus', 0)).toBe(map);
    expect(sizeObject(map, 'bus', NaN)).toBe(map);
  });

  it('follows its handle', () => {
    const map = dragHandle(cave(), 'bus', { x: 10, y: 26 });
    expect(findNode(map, 'bus')).toMatchObject({ turn: 90, size: 12 });
    const handle = objectHandle(findNode(map, 'bus')!, 1);
    expect(handle.x).toBeCloseTo(10);
    expect(handle.y).toBeCloseTo(26);
  });

  it('puts copies beside each other in a row', () => {
    const one = duplicateObject(cave(), 'bus', 5);
    const two = duplicateObject(one.map, 'bus', 5);
    expect(findNode(two.map, one.id)).toMatchObject({ x: 15, y: 20, label: 'Bus' });
    expect(findNode(two.map, two.id)).toMatchObject({ x: 20, y: 20, object_kind: 'bus' });
    expect(two.map.edges).toEqual(cave().edges);
    expect(duplicateObject(cave(), 'a', 5).id).toBe('');
  });
});

describe('names', () => {
  it.each(['node', 'line', 'area'] as const)('moves the name of a %s and back', (kind) => {
    const id = { node: 'bus', line: 'l1', area: 'a1' }[kind];
    const map = moveLabel(cave(), { kind, id }, { dx: 3, dy: -2 });
    expect(JSON.stringify(map)).toContain('"label_dx":3,"label_dy":-2');
    expect(saved(map)).toEqual(map);
    expect(moveLabel(map, { kind, id }, null)).toEqual(cave());
  });

  it('knows where a name hangs from', () => {
    expect(labelAnchor(cave(), { kind: 'node', id: 'bus' })).toEqual({ x: 10, y: 20 });
    expect(labelAnchor(cave(), { kind: 'line', id: 'l1' })).toEqual({ x: 15, y: 25 });
    expect(labelAnchor(cave(), { kind: 'area', id: 'gone' })).toBeNull();
  });
});

describe('a line from object to object', () => {
  const tiedMap = () =>
    addTiedLine(cave(), 'line', [
      { x: 11, y: 21, on: 'bus' },
      { x: 30, y: 25 },
      { x: 49, y: 20, on: 'car' },
    ]);

  it('lands on the objects and follows them', () => {
    const { map, id } = tiedMap();
    expect(line(map, id)).toMatchObject({
      on: ['bus', null, 'car'],
      points: [{ x: 10, y: 20 }, {}, {}],
    });
    expect(saved(map)).toEqual(map);
    const moved = moveNode(map, 'bus', -5, 2);
    expect(line(moved, id).points).toEqual([
      { x: -5, y: 2 },
      { x: 30, y: 25 },
      { x: 50, y: 20 },
    ]);
  });

  it('stays where it is when an object goes, or when its own point is moved', () => {
    const { map, id } = tiedMap();
    const without = removeNode(map, 'bus');
    expect(line(without, id)).toMatchObject({
      on: [null, null, 'car'],
      points: [{ x: 10, y: 20 }, {}, {}],
    });
    expect(line(removeNode(without, 'car'), id)).not.toHaveProperty('on');
    expect(line(moveLinePoint(map, id, 0, 1, 1), id).on).toEqual([null, null, 'car']);
  });

  it('goes on from either end', () => {
    const { map, id } = tiedMap();
    const on = extendLine(map, id, [
      { x: 60, y: 60 },
      { x: 0, y: 0, on: 'ent' },
    ]);
    expect(line(on, id).on).toEqual(['bus', null, 'car', null, 'ent']);
    const before = extendLine(
      map,
      id,
      [
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ],
      'start',
    );
    expect(line(before, id).points.slice(0, 3)).toEqual([
      { x: 2, y: 2 },
      { x: 1, y: 1 },
      { x: 10, y: 20 },
    ]);
    expect(line(before, id).on).toEqual([null, null, 'bus', null, 'car']);
  });

  it('is not tied when nothing was tapped on', () => {
    const { map, id } = addTiedLine(cave(), 'line', LINE);
    expect(line(map, id)).not.toHaveProperty('on');
  });

  it('does not go on with a closed line', () => {
    const { map, id } = addTiedLine(cave(), 'shoreline', LINE, true);
    expect(extendLine(map, id, [{ x: 0, y: 0 }])).toBe(map);
  });
});

describe('points', () => {
  it('puts a bend in a line and in the closing side of an area', () => {
    expect(line(insertPoint(cave(), 'line', 'l1', 0, { x: 5, y: 15 })).points[1]).toEqual({
      x: 5,
      y: 15,
    });
    const area = insertPoint(cave(), 'area', 'a1', 2, { x: 5, y: 30 }).areas[0];
    expect(area.points.at(-1)).toEqual({ x: 5, y: 30 });
    const map = cave();
    expect(insertPoint(map, 'line', 'l1', 2, { x: 5, y: 30 })).toBe(map);
  });

  it('keeps ties beside their points', () => {
    const { map, id } = addTiedLine(cave(), 'line', [
      { x: 0, y: 0, on: 'bus' },
      { x: 9, y: 9 },
      { x: 0, y: 0, on: 'car' },
    ]);
    expect(line(insertPoint(map, 'line', id, 0, { x: 1, y: 1 }), id).on).toEqual([
      'bus',
      null,
      null,
      'car',
    ]);
    expect(line(removePoint(map, 'line', id, 0), id).on).toEqual([null, 'car']);
  });

  it('removes a point, but not one a line or area cannot do without', () => {
    const map = removePoint(cave(), 'line', 'l1', 1);
    expect(line(map).points).toEqual([LINE[0], LINE[2]]);
    expect(canRemovePoint(map, 'line', 'l1')).toBe(false);
    expect(removePoint(map, 'line', 'l1', 0)).toBe(map);
    expect(canRemovePoint(cave(), 'area', 'a1')).toBe(false);
  });

  it('removes several at once, and the line or area when too few are left', () => {
    const { map, id } = addTiedLine(
      cave(),
      'line',
      [
        { x: 0, y: 0, on: 'bus' },
        { x: 9, y: 9 },
        { x: 0, y: 0, on: 'car' },
        { x: 5, y: 40 },
      ],
      true,
    );
    const open = line(removePoints(map, 'line', id, [3, 1]), id);
    expect(open).toMatchObject({ on: ['bus', 'car'], closed: false });
    expect(open.points).toHaveLength(2);
    expect(line(removePoints(map, 'line', id, [0]), id).closed).toBe(true);
    expect(removePoints(cave(), 'line', 'l1', [0, 1]).lines).toEqual([]);
    expect(removePoints(cave(), 'area', 'a1', [0]).areas).toEqual([]);
    expect(removePoints(map, 'line', id, [])).toBe(map);
  });
});

describe('a line drawn by hand', () => {
  it('keeps the corners and little else', () => {
    const stroke = [
      ...Array.from({ length: 50 }, (_, i) => ({ x: i, y: Math.sin(i) * 0.2 })),
      ...Array.from({ length: 50 }, (_, i) => ({ x: 49 + Math.sin(i) * 0.2, y: i })),
    ];
    const { points, closed } = cleanStroke(stroke, 1);
    expect(closed).toBe(false);
    expect(points).toHaveLength(3);
    expect(Math.hypot(points[1].x - 49, points[1].y)).toBeLessThan(1.5);
  });

  it('closes a ring, and keeps its shape', () => {
    const ring = Array.from({ length: 100 }, (_, i) => ({
      x: 50 * Math.cos((i / 100) * 2 * Math.PI),
      y: 50 * Math.sin((i / 100) * 2 * Math.PI),
    }));
    const { points, closed } = cleanStroke(ring, 1);
    expect(closed).toBe(true);
    expect(points.length).toBeGreaterThan(8);
    expect(points.length).toBeLessThan(40);
    const beside = (p: { x: number; y: number }) =>
      Math.min(
        ...points.map((a, i) => {
          const b = points[(i + 1) % points.length];
          const [dx, dy] = [b.x - a.x, b.y - a.y];
          const share = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
          const on = Math.min(1, Math.max(0, share));
          return Math.hypot(a.x + on * dx - p.x, a.y + on * dy - p.y);
        }),
      );
    for (const p of ring) expect(beside(p)).toBeLessThan(3.2);
  });

  it('never has more points than a shape can hold, and survives a tap', () => {
    const wild = Array.from({ length: 5000 }, (_, i) => ({ x: i, y: (i % 2) * 10 }));
    expect(cleanStroke(wild, 0.1, 200).points.length).toBeLessThanOrEqual(200);
    expect(
      cleanStroke(
        [
          { x: 1, y: 1 },
          { x: 1, y: 1 },
        ],
        1,
      ).points,
    ).toEqual([{ x: 1, y: 1 }]);
    expect(cleanStroke([], 1).points).toEqual([]);
  });
});

describe('stations in a line', () => {
  it('puts one in, shares out the length and guesses the depth without writing it', () => {
    const { map, id, depth } = splitEdge(cave(), { from: 'a', to: 'b' }, 0.25);
    expect(findNode(map, id)).toMatchObject({ x: 15, y: 0, type: 'station', depth: null });
    expect(depth).toBe(7);
    expect(guessDepth(map, id)).toBe(7);
    expect(guessDepth(saved(map), id)).toBe(7);
    expect(map.edges.slice(1, 3)).toEqual([
      { from: 'a', to: id, distance: 6, azimuth: 90, note: '', style: 'line' },
      { from: id, to: 'b', distance: 18, azimuth: 90, note: 'low', style: 'line' },
    ]);
  });

  it('takes the edge from either side', () => {
    const { map, id } = splitEdge(cave(), { from: 'b', to: 'a' }, 0.25);
    expect(findNode(map, id)).toMatchObject({ x: 25 });
  });

  it('puts nothing on top of a station or in a line that is not there', () => {
    const map = cave();
    expect(splitEdge(map, { from: 'a', to: 'b' }, 0).map).toBe(map);
    expect(splitEdge(map, { from: 'a', to: 'end' }, 0.5).id).toBe('');
  });

  it('guesses past a neighbour without a depth, and not where it cannot know', () => {
    const one = splitEdge(cave(), { from: 'a', to: 'b' }, 0.5);
    const two = splitEdge(one.map, { from: 'a', to: one.id }, 0.5);
    expect(guessDepth(two.map, one.id)).toBe(8);
    expect(guessDepth(two.map, two.id)).toBe(7);
    expect(guessDepth(cave(), 'end')).toBeNull();
    expect(guessDepth(cave(), 'a')).toBeNull();
    const last = splitEdge(cave(), { from: 'b', to: 'end' }, 0.5);
    expect(last.depth).toBeNull();
    expect(guessDepth(last.map, last.id)).toBeNull();
  });

  it('undoes itself when the station is taken out again', () => {
    const { map, id } = splitEdge(cave(), { from: 'a', to: 'b' }, 0.3);
    const back = removeStation(map, id);
    expect(back.edges).toEqual(cave().edges.map((e) => (e.azimuth ? { ...e, azimuth: null } : e)));
  });

  it('joins the neighbours of a station in the middle', () => {
    expect(removeStation(cave(), 'a').edges[0]).toEqual({
      from: 'ent',
      to: 'b',
      distance: 36,
      azimuth: null,
      note: 'low',
      style: 'line',
    });
    expect(removeStation(cave(), 'b').edges[1]).toMatchObject({
      from: 'a',
      to: 'end',
      distance: null,
    });
    expect(removeStation(cave(), 'end').edges).toHaveLength(2);
  });

  it('does not double a line, nor claim one where there was a jump', () => {
    const loop = {
      ...cave(),
      edges: [...cave().edges, { ...cave().edges[0], from: 'ent', to: 'b' }],
    };
    expect(removeStation(loop, 'a').edges).toHaveLength(2);
    const jump = cave();
    jump.edges[1].style = 'jump';
    expect(removeStation(jump, 'a').edges[0].style).toBe('jump');
  });
});

describe('several things at once', () => {
  it('moves what is selected and the points tied to it', () => {
    const { map, id } = addTiedLine(cave(), 'line', [
      { x: 0, y: 0, on: 'bus' },
      { x: 0, y: 0, on: 'car' },
    ]);
    const next = changeThings(map, { nodes: ['bus'], areas: ['a1'] }, { dx: 5, dy: 1 });
    expect(findNode(next, 'bus')).toMatchObject({ x: 15, y: 21 });
    expect(findNode(next, 'car')).toMatchObject({ x: 50, y: 20 });
    expect(line(next, id)).toMatchObject({
      on: ['bus', 'car'],
      points: [
        { x: 15, y: 21 },
        { x: 50, y: 20 },
      ],
    });
    expect(next.areas[0].points[0]).toEqual({ x: 5, y: 21 });
    expect(line(next).points).toEqual(LINE);
  });

  it('lets a line go of an object that stays behind', () => {
    const { map, id } = addTiedLine(cave(), 'line', [
      { x: 0, y: 0, on: 'bus' },
      { x: 0, y: 0, on: 'car' },
    ]);
    expect(line(changeThings(map, { lines: [id] }, { dx: 1, dy: 1 }), id)).not.toHaveProperty('on');
    expect(line(changeThings(map, { nodes: ['bus'], lines: [id] }, { dx: 1 }), id).on).toEqual([
      'bus',
      null,
    ]);
  });

  it('turns about a point, with the turn, size and name of an object', () => {
    let map = sizeObject(turnObject(cave(), 'bus', 300), 'bus', 10);
    map = moveLabel(map, { kind: 'node', id: 'bus' }, { dx: 4, dy: 0 });
    const next = changeThings(
      map,
      { nodes: ['bus'] },
      { turn: 90, scale: 2, about: { x: 0, y: 20 } },
    );
    expect(findNode(next, 'bus')).toMatchObject({
      x: 0,
      y: 40,
      turn: 30,
      size: 20,
      label_dx: 0,
      label_dy: 8,
    });
  });

  it('selects by a box', () => {
    const map = cave();
    expect(thingsInside(map, { x: 41, y: 31 }, { x: -1, y: 15 })).toEqual({
      nodes: ['bus'],
      lines: ['l1'],
      areas: ['a1'],
    });
  });

  it('does not move anything off the map or by nonsense', () => {
    const map = cave();
    expect(changeThings(map, allThings(map), { dx: 2e6 })).toBe(map);
    expect(changeThings(map, allThings(map), { scale: 0 })).toBe(map);
    expect(changeThings(map, allThings(map), { dx: NaN })).toBe(map);
  });
});

describe('the whole map', () => {
  it('moves over the ground, or stays in its place with its origin and north changed', () => {
    const ground = changeMap(cave(), { dx: 100 });
    expect(ground.origin).toEqual(cave().origin);
    const change = { dx: 100, dy: 40, turn: 30 };
    const kept = changeMap(cave(), change, true);
    expect(kept.north).toBe(330);
    for (const id of ['ent', 'end', 'car']) {
      const before = toLatLon(cave(), findNode(cave(), id)!)!;
      const after = toLatLon(kept, findNode(kept, id)!)!;
      expect(after.lat).toBeCloseTo(before.lat, 5);
      expect(after.lon).toBeCloseTo(before.lon, 5);
    }
  });

  it('takes the picture it is traced from along', () => {
    const map = {
      ...cave(),
      underlay: { ref: 'x', scale: 0.5, dx: 10, dy: 0, rotation: 0, opacity: 1 },
    };
    expect(changeMap(map, { turn: 90, scale: 2 }).underlay).toMatchObject({
      scale: 1,
      rotation: 90,
      dy: 20,
    });
  });

  it('gets its true size from one length', () => {
    const map = useLengthForMap(
      { ...cave(), to_scale: false },
      { edge: { from: 'b', to: 'a' } },
      40,
    );
    expect(findNode(map, 'end')).toMatchObject({ x: 80 });
    expect(map.to_scale).toBe(true);
    expect(map.edges.map((e) => e.distance)).toEqual([12, 24, null]);
    expect(map.origin).toEqual(cave().origin);
    expect(line(useLengthForMap(cave(), { line: 'l1' }, 10 + Math.hypot(10, 10))).points).toEqual(
      LINE,
    );
    const same = cave();
    expect(useLengthForMap(same, { edge: { from: 'a', to: 'gone' } }, 40)).toBe(same);
    expect(useLengthForMap(same, { edge: { from: 'a', to: 'b' } }, 0)).toBe(same);
  });
});
