import { expect, it } from 'vitest';
import { copyableOn } from './dive-info.js';
import { CAVE, drawn } from './__fixtures__/overlay.js';
import type { DiveAdmin } from '#lib/core/dive/types.js';

const annotation = {
  map_id: 'one',
  revision: 2,
  route: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
  turn: null,
  pins: [],
  path: [],
  turn_at: null,
  note: '',
};
const old = {
  ...CAVE,
  revision: 2,
  nodes: CAVE.nodes.map((n) => (n.id === 'c' ? { ...n, y: -40 } : n)),
};
const dive = (overlay: unknown, map: unknown = null) =>
  ({
    number: 9,
    title: '',
    date: '2024-01-01',
    map_annotation: annotation,
    overlay,
    map,
  }) as unknown as DiveAdmin;
const spots = (found: ReturnType<typeof copyableOn>) =>
  found?.annotation.parts?.[0].points.map((p) => [p.x, p.y, p.node]);

it('gives the route of a dive on an older map as it lies on the map of now', () => {
  const found = copyableOn(CAVE, dive({ state: 'follows', reason: '', old_map: false, was: old }));
  expect(spots(found)).toEqual([
    [0, 0, 'a'],
    [100, 0, 'b'],
    [200, 0, 'c'],
  ]);
  expect(found).toMatchObject({ look: false, annotation: { revision: 3 } });
});

it('knows from the old map where a station was that is gone now', () => {
  const between = drawn({ a: [0, 0], b: [100, 0], m: [150, 0], c: [200, 0] }, [
    'a-b',
    'b-m',
    'm-c',
  ]);
  const route = [
    { from: 'b', to: 'm' },
    { from: 'm', to: 'c' },
  ];
  const help = { state: 'follows', reason: '', old_map: false, was: { ...between, revision: 2 } };
  const other = { ...dive(help), map_annotation: { ...annotation, route } } as DiveAdmin;
  const found = copyableOn(CAVE, other);
  expect(spots(found)).toEqual([
    [100, 0, 'b'],
    [150, 0, undefined],
    [200, 0, 'c'],
  ]);
  expect(found?.look).toBe(false);
});

it('says that a route needs a look when its line is gone', () => {
  const now = { ...CAVE, edges: CAVE.edges.filter((e) => e.to !== 'c') };
  const found = copyableOn(now, dive({ state: 'look', reason: '', old_map: false, was: old }));
  expect(found?.look).toBe(true);
});

it('places a route of a map that was drawn anew, or leaves the dive out', () => {
  const help = { state: 'look', reason: '', old_map: true };
  const anew = drawn({ s: [10, 10], x: [110, 10], y: [210, 10] }, ['s-x', 'x-y']);
  const named = {
    ...anew,
    nodes: anew.nodes.map((n, i) => ({ ...n, label: ['A', 'B', 'C'][i] })),
  };
  expect(spots(copyableOn(named, dive(help, old)))).toEqual([
    [10, 10, 's'],
    [110, 10, 'x'],
    [210, 10, 'y'],
  ]);
  expect(copyableOn(named, dive(help, old))?.look).toBe(true);
  const strange = drawn({ q: [0, 0], r: [9, 9] }, ['q-r']);
  expect(copyableOn(strange, dive(help, old))).toBeNull();
  expect(copyableOn(named, dive(help))).toBeNull();
});
