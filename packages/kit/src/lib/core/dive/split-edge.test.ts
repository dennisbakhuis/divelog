import { describe, expect, it } from 'vitest';
import { addNode, emptySiteMap, updateEdge, updateNode, type SiteMap } from './sitemap.js';
import { edgeAt, guessDepth, splitEdge } from './split-edge.js';

function line(north = 0): SiteMap {
  let map = { ...emptySiteMap('stickmap'), north };
  const a = addNode(map, 0, 0);
  map = addNode(a.map, 100, 0, a.id).map;
  return updateEdge(map, 'n1', 'n2', { distance: 120, note: 'silty', style: 'unsurveyed' });
}

describe('edgeAt', () => {
  it('finds the line beside a tap, and the place on it', () => {
    expect(edgeAt(line(), 25, 4, 5)).toMatchObject({ at: 0.25, x: 25, y: 0 });
  });

  it('finds none too far aside, past an end or close to a station', () => {
    expect(edgeAt(line(), 25, 6, 5)).toBeNull();
    expect(edgeAt(line(), 130, 0, 5)).toBeNull();
    expect(edgeAt(line(), 3, 0, 5)).toBeNull();
  });
});

describe('splitEdge', () => {
  const split = (map: SiteMap) => splitEdge(map, edgeAt(map, 25, 0, 5)!);

  it('puts the station in the line, both halves keeping style and note', () => {
    const { map, id } = split(line());
    expect(map.nodes.at(-1)).toMatchObject({ id, type: 'station', x: 25, y: 0, depth: null });
    expect(map.edges).toEqual([
      expect.objectContaining({ from: 'n1', to: id, distance: 30, note: 'silty' }),
      expect.objectContaining({ from: id, to: 'n2', distance: 90, style: 'unsurveyed' }),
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
    const { map: next, id } = splitEdge(map, edgeAt(map, 25, 0, 5)!);
    expect(guessDepth(next, id)).toBe(12);
  });

  it('guesses nothing from one side', () => {
    const map = updateNode(line(), 'n1', { depth: 10 });
    const { map: next, id } = splitEdge(map, edgeAt(map, 25, 0, 5)!);
    expect(guessDepth(next, id)).toBeNull();
    expect(guessDepth(next, 'n1')).toBeNull();
  });
});
