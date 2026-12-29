// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

const render = vi.hoisted(() => ({ renderPng: vi.fn() }));
vi.mock('./render.js', () => ({ ...render, OG_CACHE: 'public' }));

import { MAX_RENDERS, pngFor } from './cache.js';
import { diveOg } from './index.js';
import { fakeDivelog, fakeEvent } from '../testing/fake.js';

const png = new Uint8Array([1]);
afterEach(() => render.renderPng.mockReset());

describe('card rendering', () => {
  it('renders a drawing once', async () => {
    render.renderPng.mockResolvedValue(png);
    await Promise.all([pngFor('same'), pngFor('same')]);
    await pngFor('same');
    expect(render.renderPng).toHaveBeenCalledTimes(1);
  });

  it('turns requests away while too many cards are being drawn', async () => {
    const done: ((value: Uint8Array) => void)[] = [];
    render.renderPng.mockImplementation(() => new Promise((resolve) => done.push(resolve)));
    const running = Array.from({ length: MAX_RENDERS }, (_, i) => pngFor(`busy ${i}`));
    const dive = {
      number: 3,
      title: '',
      date: '2024-02-10',
      duration_min: 1,
      max_depth_m: 1,
      water_temp_c: null,
      site: null,
      profile: null,
    };
    const divelog = fakeDivelog({ '/api/v1/dive/dives/3': dive });
    const response = await diveOg(divelog, 'dive', '3', fakeEvent());
    expect(response.status).toBe(503);
    done.forEach((resolve) => resolve(png));
    await Promise.all(running);
    render.renderPng.mockResolvedValue(png);
    expect((await diveOg(divelog, 'dive', '3', fakeEvent())).status).toBe(200);
  });

  it('forgets a rendering that failed', async () => {
    render.renderPng.mockRejectedValueOnce(new Error('no')).mockResolvedValue(png);
    await expect(pngFor('flaky')).rejects.toThrow('no');
    await expect(pngFor('flaky')).resolves.toBe(png);
  });
});
