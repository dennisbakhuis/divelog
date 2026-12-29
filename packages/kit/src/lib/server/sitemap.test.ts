import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG } from '#lib/core/dive/config.js';
import { createDivelog } from './divelog.js';
import { diveSitemapEntries } from './sitemap.js';
import { fakeDivelog } from '../testing/fake.js';

describe('diveSitemapEntries', () => {
  it('lists trips then dives at priority 0.5', async () => {
    const divelog = fakeDivelog({
      '/api/v1/dive/dives': { dives: [{ number: 3 }, { number: 1 }] },
      '/api/v1/dive/trips': [{ slug: 'red-sea' }],
    });
    expect(await diveSitemapEntries(divelog, fetch)).toEqual([
      { path: '/dive/trips/red-sea', priority: '0.5' },
      { path: '/dive/3', priority: '0.5' },
      { path: '/dive/1', priority: '0.5' },
    ]);
  });

  it("asks without the visitor's cookie", async () => {
    const divelog = createDivelog({ backendUrl: 'http://backend', config: DEFAULT_CONFIG });
    const fetchFn = vi.fn<typeof fetch>(async (input) =>
      Response.json(String(input).endsWith('/dives') ? { dives: [{ number: 3 }] } : []),
    );
    expect(await diveSitemapEntries(divelog, fetchFn)).toHaveLength(1);
    const asked = fetchFn.mock.calls.filter(([input]) => String(input).includes('/dive/'));
    expect(asked.map(([, init]) => init?.credentials)).toEqual(['omit', 'omit']);
  });

  it('is empty when the backend is down', async () => {
    const divelog = fakeDivelog({
      '/api/v1/dive/dives': new Error('down'),
      '/api/v1/dive/trips': [],
    });
    expect(await diveSitemapEntries(divelog, fetch)).toEqual([]);
  });
});
