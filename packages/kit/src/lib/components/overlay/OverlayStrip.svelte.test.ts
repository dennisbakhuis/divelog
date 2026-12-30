import { describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import OverlayStrip from './OverlayStrip.svelte';
import { CAVE, tapNode } from './__fixtures__/overlay.js';
import { OverlayState } from './state.svelte.js';
import { route } from './tools/route.js';
import { render } from '../ui/__fixtures__/test-utils.js';

describe('OverlayStrip', () => {
  it('answers "did the dive end there?" also when a chosen end is drawn on', () => {
    const desk = new OverlayState();
    desk.load(CAVE, null);
    route.act(tapNode(CAVE, 'c'), desk);
    desk.use('route');
    desk.set({ resume: { part: desk.parts[0].id, end: 'end' } });
    route.act(tapNode(CAVE, 'b'), desk);
    const { target, destroy } = render(OverlayStrip, {
      state: desk,
      oncopy: () => {},
      onadd: () => {},
      onallmarks: () => {},
    });
    flushSync();
    const button = [...target.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'End here instead',
    )!;
    button.click();
    flushSync();
    expect(desk.parts[0].points.map((p) => p.node)).toEqual(['a', 'b']);
    destroy();
  });
});
