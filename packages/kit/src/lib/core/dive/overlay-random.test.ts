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
  moveSide,
  numbered,
  randomDive,
  traced,
  type Traced,
} from './__fixtures__/overlay-random.js';
import type { DiveMapAnnotation, MapPoint } from './sitemap.js';
import { caseOverlay } from './__fixtures__/overlay-cases.js';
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

/** Stations of the dive that are shown at another one, which is not in the same place either. */
function mixedUp(placed: PlacedOverlay, map: Traced, dive: DiveMapAnnotation): string[] {
  return placed.parts.flatMap((part) =>
    part.points.flatMap(({ node, source, x, y }) => {
      const drawn = dive.parts!.find((p) => p.id === part.id)!.points[source ?? -1];
      if (!node || !drawn?.node || map.nodes.get(node)?.first === drawn.node) return [];
      return Math.hypot(x - drawn.x, y - drawn.y) > 0.5 ? [`${drawn.node} at ${node}`] : [];
    }),
  );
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
      expect(mixedUp(placed, now, dive), `seed ${seed}, dive ${n}, change ${i}`).toEqual([]);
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
  it('never do so on the drawn maps of this computer either', (test) => {
    if (!real.length) {
      console.warn('NOT CHECKED on real maps: ~/repos has no repository with drawn maps');
      test.skip('no drawn maps on this computer');
    }
    real.forEach(({ map }, i) => shake(map, 1000 + i, i === 0 ? 10 : 2, 10));
  }, 120_000);
});

describe('a side of a map that moved', () => {
  it('takes along what was drawn there, and nothing else', () => {
    let [sure, look] = [0, 0];
    for (let seed = 1; seed <= 300; seed++) {
      const roll = dice(seed);
      const map = madeUpCave(8 + Math.floor(roll() * 40), seed);
      const { now, moved } = moveSide(map, roll);
      const spot = () => {
        const n = map.nodes[Math.floor(roll() * map.nodes.length)];
        return { x: n.x + (roll() - 0.5) * 8, y: n.y + (roll() - 0.5) * 8 };
      };
      const points = [spot(), spot()];
      const placed = placeOverlay(now, caseOverlay({ parts: [{ id: '1', points }] }), map);
      if (placed.state === 'look') {
        look++;
        continue;
      }
      sure++;
      const mark = `seed ${seed}`;
      placed.parts[0].points.forEach((p, i) => {
        const [is, was] = [moved(points[i]), points[i]];
        expect(Math.hypot(p.x - was.x - is.x, p.y - was.y - is.y), mark).toBeLessThan(1);
      });
    }
    expect(Math.min(sure, look)).toBeGreaterThan(20);
  });
});

describe('a corner of an area that is corrected', () => {
  it('leaves what was drawn inside it where it is', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const roll = dice(seed);
      const count = 5 + Math.floor(roll() * 20);
      const ring = Array.from({ length: count }, (_, i) => ({
        x: 100 * Math.cos((i / count) * 6.283),
        y: 100 * Math.sin((i / count) * 6.283),
      }));
      const corner = Math.floor(roll() * count);
      const other = ring.map((p, i) =>
        i === corner ? { x: p.x + 5 + roll() * 90, y: p.y - roll() * 90 } : p,
      );
      const lake = (points: MapPoint[], revision: number): PlaceMap => ({
        revision,
        nodes: [],
        edges: [],
        lines: [],
        areas: [{ id: 'lake', points }],
      });
      const [far, way] = [roll() * 60, roll() * 6.283];
      const point = { x: far * Math.cos(way), y: far * Math.sin(way), on: ['lake'] };
      const beside = { ...ring[corner], on: ['lake'] };
      const placed = placeOverlay(
        lake(other, 2),
        caseOverlay({ parts: [{ id: '1', points: [point, beside] }] }),
        lake(ring, 1),
      );
      const [inside, edge] = placed.parts[0].points;
      expect([inside.x, inside.y], `seed ${seed}`).toEqual([point.x, point.y]);
      expect(edge.x).toBeCloseTo(other[corner].x);
      expect(edge.y).toBeCloseTo(other[corner].y);
    }
  });
});

describe('a map that was numbered again', () => {
  it('never takes a dive to a station that has the id now', () => {
    const maps = [...Array(40).keys()].map((seed) => madeUpCave(5 + seed, seed));
    maps.push(...drawnMaps().map(({ map }) => map));
    maps.forEach((map, seed) => {
      const roll = dice(seed);
      if (map.edges.length < 4) return;
      for (let round = 0; round < 5; round++) {
        const [was, now] = numbered(map, roll);
        const place = new Map(was.nodes.map((n) => [n.id, n]));
        const dive = randomDive(traced(was), roll);
        const route = dive.parts!.filter((p) => p.id === '1');
        const placed = placeOverlay(now, { ...dive, parts: route }, was);
        for (const part of placed.parts)
          for (const { node, source, x, y } of part.points) {
            const drawn = place.get(route[0].points[source ?? -1]?.node ?? '');
            if (node && drawn)
              expect(Math.hypot(x - drawn.x, y - drawn.y), `map ${seed}`).toBeLessThan(0.5);
          }
      }
    });
  });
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
