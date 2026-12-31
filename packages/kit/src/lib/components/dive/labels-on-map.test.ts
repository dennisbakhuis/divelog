import { beforeAll, describe, expect, it } from 'vitest';
import BEFORE from './__fixtures__/public-labels.json';
import { edgeKey, normalizeSiteMap } from '#lib/core/dive/sitemap.js';
import { drawnAt, LAKE, LEVEL, MAC, PHONE, publicLabels } from './__fixtures__/labels.js';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const editor = { steady: true, fill: true, onact: () => {}, selection: [] };

describe('the labels of a map', () => {
  // Written again on 31 December 2026, when entries and wrecks came to keep their names.
  it('stay where they were on the public pages and on paper', async () => {
    expect(await publicLabels()).toEqual(BEFORE);
  });

  it.each([
    ['a phone', PHONE],
    ['a Mac', MAC],
  ])('leave every station in sight in an editor on %s', async (_, size) => {
    const labels = await drawnAt(size, { map: LEVEL, ...editor });
    const own = labels.filter((label) => label.of);
    expect(own.map((label) => label.text)).toEqual(
      expect.arrayContaining(['Way in', '↓3 m', 'Arch', '↓6 m', 'Big room', '↓8 m', 'Far end']),
    );
    // The baseline of a text over its station is well above it, of one under it below its dot.
    const over = own.filter(({ anchor, y }) => anchor === 'middle' && y > -9 && y < 18);
    expect(over).toEqual([]);
  });

  it('keep the depth off the station under a name that was dragged to just above it', async () => {
    const [first, ...rest] = LEVEL.nodes;
    const nodes = [{ ...first, label_dx: 0, label_dy: -4 }, ...rest];
    const labels = await drawnAt(PHONE, { map: { ...LEVEL, nodes }, ...editor });
    const [name, depth] = ['Way in', '↓3 m'].map((text) => labels.find((l) => l.text === text)!);
    expect(depth.y).toBeLessThan(name.y);
  });

  it('drop the lengths of legs before a depth in an editor', async () => {
    const around = { n: [0, -62], e: [62, 0], s: [0, 62], w: [-62, 0] };
    const map = normalizeSiteMap({
      kind: 'stickmap',
      to_scale: true,
      nodes: [
        { id: 'mid', x: 0, y: 0, depth: 9 },
        ...Object.entries(around).map(([id, [x, y]]) => ({ id, x, y })),
        { id: 'far', x: 260, y: 0 },
        { id: 'back', x: -100, y: 0 },
      ],
      edges: Object.keys(around).map((to) => ({ from: 'mid', to, distance: 62 })),
    });
    const route = new Set(map.edges.map((edge) => edgeKey(edge.from, edge.to)));
    const labels = await drawnAt(PHONE, { map, route, ...editor });
    expect(labels.map((label) => label.text)).toContain('↓9 m');
  });

  it('find room for a long name at the side of a phone in an editor', async () => {
    const labels = await drawnAt(PHONE, { map: LAKE, ...editor });
    expect(labels.map((label) => label.text)).toContain('The underwater house');
  });
});
