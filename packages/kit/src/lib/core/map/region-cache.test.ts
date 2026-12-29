import { describe, expect, it, vi } from 'vitest';

const measured = vi.hoisted(() => vi.fn());
vi.mock('d3-geo', async (original) => {
  const d3 = await original<typeof import('d3-geo')>();
  return {
    ...d3,
    geoBounds: (object: Parameters<typeof d3.geoBounds>[0]) => {
      measured();
      return d3.geoBounds(object);
    },
  };
});

import { makeRegionMap } from './world.js';

describe('region panels', () => {
  it('measures each country once, however many panels are asked for', async () => {
    await makeRegionMap('a', 'A', [{ lon: 5, lat: 52 }]);
    const first = measured.mock.calls.length;
    const panel = await makeRegionMap('b', 'B', [{ lon: -68, lat: 12 }]);
    expect(first).toBeGreaterThan(200);
    expect(measured.mock.calls.length).toBe(first);
    expect(panel?.id).toBe('b');
  });
});
