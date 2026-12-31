import { afterEach, describe, expect, it, vi } from 'vitest';

const anime = vi.hoisted(() => ({ animate: vi.fn() }));
vi.mock('animejs', () => anime);

import DiveProfile from './DiveProfile.svelte';
import { render, settle } from '../ui/__fixtures__/test-utils.js';

afterEach(() => vi.unstubAllGlobals());

describe('DiveProfile', () => {
  it('can be left while the profile is still being drawn', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    Object.assign(SVGElement.prototype, { getTotalLength: () => 100 });
    const samples = [0, 60, 120].map((t) => ({ t, d: t / 10 }));
    const { destroy } = render(DiveProfile, { samples, maxDepth: 12, avgDepth: 6 } as never);
    await vi.waitFor(() => expect(anime.animate).toHaveBeenCalled());
    const { onComplete } = anime.animate.mock.calls[0][1] as { onComplete: () => void };
    destroy();
    await settle();
    expect(onComplete).not.toThrow();
  });
});
