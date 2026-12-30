import { expect, it } from 'vitest';
import type { PlacedOverlay } from '../dive/overlay.js';
import { normalizeSiteMap } from '../dive/sitemap.js';
import { readMap } from './read.js';

const map = normalizeSiteMap({
  to_scale: true,
  nodes: [
    { id: 'far', x: 60, y: 0, depth: 18 },
    { id: 'bus', x: 5, y: 9, type: 'object', object_kind: 'bus', label: 'Old bus' },
    { id: 'in', x: 0, y: 0, type: 'entrance', label: 'Pool', depth: 3 },
    { id: 't', x: 30, y: 0, type: 't', depth: 12 },
    { id: 'side', x: 30, y: 20, label: 'Side room' },
    { id: 'loose', x: 90, y: 90 },
  ],
  edges: [
    { from: 't', to: 'far' },
    { from: 'in', to: 't' },
    { from: 't', to: 'side' },
  ],
  areas: [
    { id: 'a', kind: 'zone', label: 'Reeds', points: [0, 1, 2].map((x) => ({ x, y: x * x })) },
  ],
});

it('reads the stations from the entrance on, each line to its end', () => {
  const { stations } = readMap(map);
  expect(stations[0]).toContain('Pool');
  expect(stations[1]).toMatch(/^T, 12 metres.*, 30 metres further$/);
  expect(stations[2]).toMatch(/18 metres.*, 30 metres further$/);
  expect(stations[3]).toMatch(/^Side room.*, 20 metres from number 2$/);
  expect(stations).toHaveLength(5);
});

it('has the objects and shapes apart, and no dive without one', () => {
  const read = readMap(map);
  expect(read.objects).toEqual(['Old bus, bus']);
  expect(read.shapes).toHaveLength(1);
  expect(read.shapes[0]).toContain('Reeds');
  expect(read.dive).toEqual([]);
});

it('reads the way of a dive by names and numbers, with the turn and the marks', () => {
  const at = (id: string) => {
    const { x, y } = map.nodes.find((n) => n.id === id)!;
    return { x, y, node: id };
  };
  const dive = {
    parts: [{ id: 'p', points: [at('in'), at('t'), at('far')], legs: [] }],
    turn: { node: 'far', part: 0, point: 2 },
    pins: [{ id: 'm', x: 31, y: 19, note: 'Left the camera' }],
  } as unknown as PlacedOverlay;
  expect(readMap(map, dive).dive).toEqual([
    'The route: Pool, number 2, number 3',
    'Turned at number 3',
    'Mark 1, Left the camera, near Side room',
  ]);
});

it('names the legs and marks that have a kind', () => {
  const dive = {
    parts: [
      {
        id: 'p',
        points: [
          { x: 0, y: 0, node: 'in' },
          { x: 30, y: 0, node: 't' },
          { x: 60, y: 0, node: 'far' },
          { x: 60, y: 10 },
        ],
        legs: [
          { how: 'follows', kind: 'scooter' },
          { how: 'follows', kind: 'scooter' },
          { how: 'follows', kind: 'surface' },
        ],
      },
    ],
    turn: null,
    pins: [{ id: 'm', x: 31, y: 19, note: '', kind: 'scooter_left' }],
  } as unknown as PlacedOverlay;
  expect(readMap(map, dive).dive).toEqual([
    'The route: Pool, number 2, number 3',
    'By scooter, 60 metres, from Pool to number 3',
    'At the surface, 10 metres, from number 3 to near number 3',
    'Mark 1, Scooter left, near Side room',
  ]);
});

it('ends on a map with loops', () => {
  const loop = { ...map, edges: [...map.edges, { ...map.edges[0], from: 'far', to: 'side' }] };
  expect(readMap(loop).stations).toHaveLength(5);
});
