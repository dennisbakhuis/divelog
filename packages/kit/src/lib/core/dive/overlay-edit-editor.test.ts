import { describe, expect, it } from 'vitest';
import { freePoints, orderMarks, pointAt, removeLegs } from './overlay-edit.js';
import type { DiveMapAnnotation } from './sitemap.js';
import type { PlaceMap } from './overlay.js';

const map: PlaceMap = {
  revision: 1,
  nodes: [
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 10, y: 0 },
  ],
  edges: [{ from: 'a', to: 'b' }],
  lines: [],
  areas: [],
};

const overlay = (xs: number[], extra: Partial<DiveMapAnnotation> = {}): DiveMapAnnotation => ({
  map_id: 'm',
  revision: 1,
  route: [],
  turn: null,
  pins: [],
  path: [],
  turn_at: null,
  note: '',
  parts: [{ id: '1', points: xs.map((x) => ({ x, y: 0 })) }],
  ...extra,
});

const xs = (o: DiveMapAnnotation) => o.parts!.map((p) => p.points.map((q) => q.x));

describe('removeLegs', () => {
  it('leaves two parts when a leg in the middle goes, and the turn with its point', () => {
    const out = removeLegs(
      overlay([0, 10, 20, 30], { turned: { part: '1', point: 3 } }),
      '1',
      1,
      1,
    );
    expect(xs(out)).toEqual([
      [0, 10],
      [20, 30],
    ]);
    expect(out.turned).toEqual({ part: out.parts![1].id, point: 1 });
  });

  it('shortens a part when its first leg goes, and drops a part of nothing', () => {
    expect(xs(removeLegs(overlay([0, 10, 20]), '1', 0, 0))).toEqual([[10, 20]]);
    expect(xs(removeLegs(overlay([0, 10]), '1', 0, 0))).toEqual([]);
  });
});

describe('pointAt', () => {
  it('gives the point that is there, or puts one on the line', () => {
    const on: DiveMapAnnotation = overlay([], {
      parts: [
        {
          id: '1',
          points: [
            { x: 0, y: 0, node: 'a' },
            { x: 10, y: 0, node: 'b' },
          ],
        },
      ],
    });
    expect(pointAt(map, on, { part: '1', leg: 0, at: 1 }).point).toBe(1);
    const half = pointAt(map, on, { part: '1', leg: 0, at: 0.5 });
    expect(half.point).toBe(1);
    expect(half.overlay.parts![0].points[1]).toEqual({
      x: 5,
      y: 0,
      edge: { from: 'a', to: 'b', at: 0.5 },
    });
  });
});

describe('freePoints', () => {
  it('lets go of stations that are not on the map', () => {
    const out = freePoints(
      overlay([], {
        parts: [
          {
            id: '1',
            points: [
              { x: 0, y: 0, node: 'n1' },
              { x: 1, y: 0, node: 'a' },
            ],
          },
        ],
        pins: [{ id: 'p1', x: 0, y: 0, note: '', node: 'n1' }],
      }),
      ['n1'],
    );
    expect(out.parts![0].points).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0, node: 'a' },
    ]);
    expect(out.pins).toEqual([{ id: 'p1', x: 0, y: 0, note: '' }]);
  });
});

describe('orderMarks', () => {
  it('numbers the marks along the route, and leaves them when they are in order', () => {
    const marked = overlay([0, 100], {
      pins: [
        { id: 'far', x: 90, y: 0, note: '' },
        { id: 'near', x: 10, y: 0, note: '' },
      ],
    });
    expect(orderMarks(marked, 2).pins.map((p) => p.id)).toEqual(['near', 'far']);
    const sorted = orderMarks(marked, 2);
    expect(orderMarks(sorted, 2)).toBe(sorted);
  });
});
