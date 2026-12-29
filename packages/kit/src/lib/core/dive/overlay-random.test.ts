import { describe, expect, it } from 'vitest';
import {
  asMap,
  dice,
  divedLines,
  drawnMaps,
  edgeOf,
  edit,
  madeUpCave,
  maze,
  randomDive,
  traced,
  type Traced,
} from './__fixtures__/overlay-random.js';
import { placeOverlay, type PlacedOverlay, type PlaceMap } from './overlay.js';

/**
 * Every line of the first map that the picture runs over without the dive having been there.
 * A passage that was not on the first map at all is no proof either way: it counts only when it
 * lies further from the line that was dived than the rules allow, which `strays` looks after.
 */
function notDived(placed: PlacedOverlay, map: Traced, dived: Set<string>): string[] {
  const lines = new Map(map.edges.map((e) => [edgeOf(e.from, e.to), e.made]));
  const wrong: string[] = [];
  for (const part of placed.parts) {
    if (part.id !== '1') continue;
    part.legs.forEach((leg, i) => {
      if (leg.how === 'drawn') return;
      const [a, b] = [part.points[i].node, part.points[i + 1].node];
      const made = a && b ? lines.get(edgeOf(a, b)) : undefined;
      if (made?.size && ![...made].some((id) => dived.has(id))) wrong.push(`${a}-${b}`);
    });
  }
  return wrong;
}

/** Placed legs much longer or shorter than the leg that was drawn, on a map that never moved. */
function strays(placed: PlacedOverlay, points: { x: number; y: number }[], slack: number): number {
  let count = 0;
  for (const part of placed.parts) {
    if (part.id !== '1') continue;
    const metres = new Map<number, number>();
    part.legs.forEach((leg, i) => {
      if (leg.how === 'drawn') return;
      const [a, b] = [part.points[i], part.points[i + 1]];
      metres.set(leg.source, (metres.get(leg.source) ?? 0) + Math.hypot(a.x - b.x, a.y - b.y));
    });
    for (const [i, now] of metres) {
      const then = Math.hypot(points[i].x - points[i + 1].x, points[i].y - points[i + 1].y);
      if (Math.abs(now - then) > Math.max(5, 0.15 * (then + slack)) + slack) count++;
    }
  }
  return count;
}

function shake(map: PlaceMap, seed: number, dives: number, changes: number) {
  const roll = dice(seed);
  const first = traced(map);
  const was = asMap(first, 1);
  const seen = { 'as-drawn': 0, follows: 0, look: 0 };
  for (let n = 0; n < dives; n++) {
    const dive = randomDive(first, roll);
    const dived = divedLines(dive);
    let now = first;
    for (let i = 1; i <= changes; i++) {
      now = edit(now, roll);
      const placed = placeOverlay(asMap(now, i + 1), dive, was);
      seen[placed.state]++;
      expect(notDived(placed, now, dived), `seed ${seed}, dive ${n}, change ${i}`).toEqual([]);
      for (const part of placed.parts) {
        expect(part.legs).toHaveLength(part.points.length - 1);
        expect(part.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
      }
      const { a, b } = placed.moved;
      if (dive.parts!.length > 1 && a === 1 && b === 0)
        expect(strays(placed, dive.parts![0].points, 6 * 1.5 * 2 * i)).toBe(0);
    }
    const back = placeOverlay(asMap(first, changes + 2), dive, was);
    expect(back.state, 'undoing every change undoes it for the dive').toBe('as-drawn');
  }
  return seen;
}

describe('random changes of a map', () => {
  it('never draw a dive through a line it did not dive', () => {
    const total = { 'as-drawn': 0, follows: 0, look: 0 };
    for (let seed = 1; seed <= 12; seed++) {
      const seen = shake(madeUpCave(20 + seed * 10, seed), seed, 6, 12);
      for (const state of ['as-drawn', 'follows', 'look'] as const) total[state] += seen[state];
    }
    // The changes are of every sort, so all three have to turn up often.
    expect(Math.min(...Object.values(total))).toBeGreaterThan(20);
  });

  it('nor in a maze, where another passage is always near', () => {
    for (let seed = 1; seed <= 12; seed++) shake(maze(6, 3 + seed), 100 + seed, 10, 12);
  });

  const real = drawnMaps();
  it.skipIf(!real.length)(
    'never do so on the drawn maps of this computer either',
    () => {
      real.forEach(({ map }, i) => shake(map, 1000 + i, i === 0 ? 10 : 2, 10));
    },
    120_000,
  );
});

describe('the largest map', () => {
  it('places a long dive in less than 20 ms, also with a T in every line', () => {
    const first = traced(madeUpCave(466, 7));
    const now: Traced = { ...first, nodes: new Map(first.nodes), edges: [] };
    first.edges.forEach((e, i) => {
      const [a, b] = [first.nodes.get(e.from)!, first.nodes.get(e.to)!];
      now.nodes.set(`t${i}`, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, type: 't' });
      now.edges.push({ ...e, to: `t${i}` }, { ...e, from: `t${i}` });
    });
    const roll = dice(3);
    let dive = randomDive(first, roll);
    while (dive.parts![0].points.length < 40) dive = randomDive(first, roll);
    const [was, map] = [asMap(first, 1), asMap(now, 2)];
    const times = Array.from({ length: 15 }, () => {
      const start = performance.now();
      const placed = placeOverlay(map, dive, was);
      expect(placed.state).toBe('follows');
      return performance.now() - start;
    });
    expect(times.sort((a, b) => a - b)[7]).toBeLessThan(20);
  });
});
