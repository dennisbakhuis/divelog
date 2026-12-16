import { describe, expect, it } from 'vitest';
import { THUMB_SIZE, mapThumb, simplify } from './thumb.js';
import type { MapNode, SiteMap } from '$lib/core/dive/sitemap.js';

function node(id: string, x: number, y: number, type: MapNode['type'] = 'station'): MapNode {
  return {
    id,
    x,
    y,
    type,
    label: '',
    depth: null,
    object_kind: null,
    left: null,
    right: null,
    color: null,
  };
}

const base: SiteMap = {
  version: 3,
  kind: 'stickmap',
  title: 'Lines',
  north: 0,
  nodes: [],
  edges: [],
  areas: [],
  lines: [],
  notes: '',
  origin: null,
  underlay: null,
  to_scale: true,
};

describe('simplify', () => {
  it('drops points that sit on the line and keeps the corners', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 5, y: 0.1 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    expect(simplify(points, 0.5)).toEqual([points[0], points[2], points[3]]);
  });
});

describe('mapThumb', () => {
  it('is null for a map with nothing to draw', () => {
    expect(mapThumb(base)).toBeNull();
  });

  it('chains a survey line into one path inside the frame', () => {
    const map: SiteMap = {
      ...base,
      nodes: [node('a', 0, 0, 'entrance'), node('b', 30, 0), node('c', 60, 30), node('d', 30, 30)],
      edges: [
        { from: 'a', to: 'b', distance: null, azimuth: null, note: '', style: 'line' },
        { from: 'b', to: 'c', distance: null, azimuth: null, note: '', style: 'line' },
        { from: 'b', to: 'd', distance: null, azimuth: null, note: '', style: 'jump' },
      ],
    };
    const thumb = mapThumb(map)!;
    expect(Math.max(thumb.w, thumb.h)).toBe(THUMB_SIZE);
    expect(thumb.edges?.match(/M/g)).toHaveLength(1);
    expect(thumb.jumps).toBeTruthy();
    expect(thumb.entries).toBe('M4 4h0');
    const [x0, y0, ...steps] = (thumb.edges ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
    expect([x0, y0, ...steps].every(Number.isInteger)).toBe(true);
    let [x, y] = [x0, y0];
    for (let i = 0; i < steps.length; i += 2) {
      x += steps[i];
      y += steps[i + 1];
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(Math.max(x, y)).toBeLessThanOrEqual(THUMB_SIZE);
    }
    expect([x, y]).toEqual([116, 60]);
  });

  it('shrinks a long traced shoreline to a handful of points', () => {
    const points = Array.from({ length: 500 }, (_, i) => ({
      x: i,
      y: Math.sin(i / 80) * 100 + (i % 2) * 0.01,
    }));
    const thumb = mapThumb({
      ...base,
      kind: 'sitemap',
      lines: [{ id: 'l', kind: 'shoreline', label: '', depth: null, closed: false, points }],
    })!;
    expect(thumb.shore!.length).toBeLessThan(400);
  });

  it('sorts areas into water, green and ground', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ];
    const area = (id: string, kind: SiteMap['areas'][number]['kind']) => ({
      id,
      kind,
      label: '',
      depth: null,
      points: square,
    });
    const thumb = mapThumb({
      ...base,
      kind: 'sitemap',
      areas: [area('a', 'depth'), area('b', 'reeds'), area('c', 'sand')],
    })!;
    expect(thumb.water).toMatch(/z$/);
    expect(thumb.green).toMatch(/z$/);
    expect(thumb.ground).toMatch(/z$/);
  });
});
