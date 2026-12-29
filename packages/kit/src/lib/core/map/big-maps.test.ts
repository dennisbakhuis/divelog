import { describe, expect, it, vi } from 'vitest';
import { emptySiteMap, mapBounds, normalizeSiteMap, type SiteMap } from '../dive/sitemap.js';
import { boundsOf } from '../dive/overlap.js';
import { mapThumb } from './thumb.js';
import { placeLabels, type LabelCandidate, type Segment } from './labels.js';

const many = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i % 100, y: i % 70 }));
const huge: SiteMap = {
  ...emptySiteMap('sitemap'),
  lines: [{ id: 'l', kind: 'line', label: '', depth: null, closed: false, points: many(300_000) }],
};

describe('very large and broken maps', () => {
  it('finds the bounds of any number of points', () => {
    expect(mapBounds(huge, 0)).toEqual({ minX: 0, minY: 0, maxX: 99, maxY: 69 });
    expect(boundsOf([many(300_000)])).toEqual({ minX: 0, minY: 0, maxX: 99, maxY: 69 });
  });

  it('gives a huge map no card outline', () => {
    expect(mapThumb(huge)).toBeNull();
  });

  it('leaves out points no dive site could have', () => {
    const map = normalizeSiteMap({
      nodes: [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 1e20, y: 0 },
      ],
      lines: [
        {
          id: 'l',
          points: [
            { x: 0, y: 0 },
            { x: 0, y: -1e20 },
          ],
        },
      ],
    });
    expect(map.nodes.map((n) => n.id)).toEqual(['a']);
    expect(map.lines).toEqual([]);
  });

  it('checks for a doubled leg without comparing every pair', () => {
    const nodes = Array.from({ length: 2000 }, (_, i) => ({ id: `n${i}`, x: i, y: 0 }));
    const edges = Array.from({ length: 40_000 }, (_, i) => ({
      from: `n${i % 2000}`,
      to: `n${(i + 1 + Math.floor(i / 2000)) % 2000}`,
    }));
    const started = performance.now();
    const map = normalizeSiteMap({ nodes, edges: [...edges, { from: 'n1', to: 'n0' }] });
    expect(map.edges).toHaveLength(40_000);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('places a bounded number of labels', () => {
    const candidates: LabelCandidate[] = Array.from({ length: 3000 }, (_, i) => ({
      id: `${i}`,
      priority: 1,
      options: [{ slot: 'centre', box: { x: i * 20, y: 0, w: 10, h: 10 } }],
    }));
    expect(placeLabels(candidates).size).toBe(1500);
  });

  it('stops weighing crossed lines when there are too many to check', () => {
    const read = vi.fn(() => 1);
    const segment: Segment = {
      a: { x: -5, y: 5 },
      b: { x: 50, y: 5 },
      get weight() {
        return read();
      },
    };
    const candidate: LabelCandidate = {
      id: 'a',
      priority: 1,
      options: [{ slot: 'centre', box: { x: 0, y: 0, w: 10, h: 10 } }],
    };
    placeLabels([candidate], [], { segments: Array(5_000_001).fill(segment) });
    expect(read).not.toHaveBeenCalled();
  });
});
