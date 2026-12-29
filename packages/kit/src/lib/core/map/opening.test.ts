import { expect, it } from 'vitest';
import { normalizeSiteMap } from '../dive/sitemap.js';
import { openingBox, spanAround } from './opening.js';

const nodes = Array.from({ length: 50 }, (_, i) => ({ id: `n${i}`, x: i * 10, y: 0 }));
const edges = nodes.slice(1).map((n, i) => ({ from: `n${i}`, to: n.id }));
const cave = normalizeSiteMap({ nodes, edges });

it('opens a long cave at the station, with its neighbours a finger apart', () => {
  const box = openingBox(cave, 'n0', 360, 600)!;
  // Ten metres between two stations, on a drawing 360 pixels wide.
  expect((10 * 360) / (box.maxX - box.minX)).toBeCloseTo(44);
  expect(box.minX).toBeLessThan(0);
  expect(box.maxX).toBeGreaterThan(60);
});

it('shows all of a map that fits, has no lines, or not that station', () => {
  expect(openingBox(cave, 'n0', 5000, 5000)).toBeNull();
  expect(openingBox({ ...cave, edges: [] }, 'n0', 360, 600)).toBeNull();
  expect(openingBox(cave, null, 360, 600)).toBeNull();
});

it('shows a station that is found with its nearest neighbours', () => {
  expect(spanAround(cave.nodes, cave.nodes[0])).toBe(150);
  expect(spanAround(cave.nodes.slice(0, 1), cave.nodes[0])).toBe(50);
  const close = cave.nodes.map((n) => ({ ...n, x: n.x / 100 }));
  expect(spanAround(close, close[0])).toBe(20);
});
