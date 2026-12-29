import { describe, expect, it } from 'vitest';
import { addNode, emptySiteMap, updateEdge, updateNode, type SiteMap } from './sitemap.js';
import { dragHandle, guessDepth, splitEdge } from './map-edit.js';

function line(north = 0): SiteMap {
  let map = { ...emptySiteMap('stickmap'), north };
  const a = addNode(map, 0, 0);
  map = addNode(a.map, 100, 0, a.id).map;
  return updateEdge(map, 'n1', 'n2', { distance: 120, note: 'silty', style: 'unsurveyed' });
}

/** A station a quarter of the way along the line. */
const split = (map: SiteMap) => splitEdge(map, map.edges[0], 0.25);

describe('splitEdge', () => {
  it('puts the station in the line, both halves keeping the style, the note once, on the longer one', () => {
    const { map, id } = split(line());
    expect(map.nodes.at(-1)).toMatchObject({ id, type: 'station', x: 25, y: 0, depth: null });
    expect(map.edges).toEqual([
      expect.objectContaining({ from: 'n1', to: id, distance: 30, style: 'unsurveyed', note: '' }),
      expect.objectContaining({
        from: id,
        to: 'n2',
        distance: 90,
        style: 'unsurveyed',
        note: 'silty',
      }),
    ]);
  });

  it('leaves an unmeasured line unmeasured', () => {
    const { map } = split(updateEdge(line(), 'n1', 'n2', { distance: null }));
    expect(map.edges.map((e) => e.distance)).toEqual([null, null]);
  });

  it('keeps an azimuth that agrees with the line, also with a turned north', () => {
    const east = split(updateEdge(line(), 'n1', 'n2', { azimuth: 92 }));
    expect(east.map.edges.map((e) => e.azimuth)).toEqual([92, 92]);
    const turned = split(updateEdge(line(270), 'n1', 'n2', { azimuth: 1 }));
    expect(turned.map.edges.map((e) => e.azimuth)).toEqual([1, 1]);
  });

  it('drops an azimuth that no longer describes the line', () => {
    const { map } = split(updateEdge(line(), 'n1', 'n2', { azimuth: 140 }));
    expect(map.edges.map((e) => e.azimuth)).toEqual([null, null]);
  });
});

describe('guessDepth', () => {
  it('takes it from both sides, by how far each is', () => {
    let map = updateNode(line(), 'n1', { depth: 10 });
    map = updateNode(map, 'n2', { depth: 18 });
    const { map: next, id } = split(map);
    expect(guessDepth(next, id)).toBe(12);
  });

  it('guesses nothing from one side', () => {
    const map = updateNode(line(), 'n1', { depth: 10 });
    const { map: next, id } = split(map);
    expect(guessDepth(next, id)).toBeNull();
    expect(guessDepth(next, 'n1')).toBeNull();
  });
});

describe('dragHandle', () => {
  const boat = () => {
    const { map, id } = addNode(emptySiteMap('sitemap'), 0, 0);
    return { map: updateNode(map, id, { type: 'object', object_kind: 'boat' }), id };
  };

  it('only turns while the hand stays as far from the middle', () => {
    const { map, id } = boat();
    const next = dragHandle(map, id, { x: 0, y: 11 }, { x: 10, y: 0 }).nodes[0];
    expect(next).toMatchObject({ turn: 90 });
    expect(next.size ?? null).toBeNull();
  });

  it('sizes once it is pulled clearly in or out', () => {
    const { map, id } = boat();
    expect(dragHandle(map, id, { x: 13, y: 0 }, { x: 10, y: 0 }).nodes[0].size).toBe(26);
  });
});
