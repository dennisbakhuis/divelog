import { describe, expect, it } from 'vitest';
import { arrowsAlong } from './signs.js';

describe('arrowsAlong', () => {
  const line = (bends: number) =>
    Array.from({ length: bends + 2 }, (_, i) => ({ x: (400 * i) / (bends + 1), y: 0 }));

  it('spreads the arrows evenly, however many points bend the route', () => {
    const [few, many] = [arrowsAlong(line(1), 1), arrowsAlong(line(60), 1)];
    expect(few.map((arrow) => arrow.x)).toEqual([80, 160, 240, 320]);
    expect(many).toHaveLength(4);
    many.forEach((arrow, i) => expect(arrow.x).toBeCloseTo(few[i].x));
  });

  it('has fewer arrows on a smaller picture, and turns them with the route', () => {
    const corner = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 300 },
    ];
    expect(arrowsAlong(corner, 2)).toEqual([
      { x: 100, y: expect.closeTo(100 / 3), angle: 90 },
      { x: 100, y: expect.closeTo(500 / 3), angle: 90 },
    ]);
    expect(arrowsAlong(corner, 20)).toEqual([]);
    expect(arrowsAlong([{ x: 1, y: 1 }], 1)).toEqual([]);
  });
});
