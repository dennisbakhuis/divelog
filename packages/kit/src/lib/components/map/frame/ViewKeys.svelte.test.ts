import { describe, expect, it, vi } from 'vitest';
import ViewKeys from './ViewKeys.svelte';
import { render } from '../../ui/__fixtures__/test-utils.js';

const view = () => ({
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  fit: vi.fn(),
  turnBy: vi.fn(),
  panBy: vi.fn(),
});

describe('ViewKeys', () => {
  it('asks the drawing to zoom, show all and turn, and switches the ruler', () => {
    const v = view();
    const onruler = vi.fn();
    const { target, destroy } = render(ViewKeys, { view: v, turns: true, ruler: true, onruler });
    const press = (name: string) =>
      target.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!.click();
    ['Zoom in', 'Zoom out', 'Whole map', 'Turn left', 'Turn right', 'Ruler'].forEach(press);
    expect(v.zoomIn).toHaveBeenCalled();
    expect(v.zoomOut).toHaveBeenCalled();
    expect(v.fit).toHaveBeenCalled();
    expect(v.turnBy.mock.calls).toEqual([[-15], [15]]);
    expect(onruler).toHaveBeenCalled();
    expect(target.querySelector('[aria-label="Ruler"]')!.getAttribute('aria-pressed')).toBe('true');
    destroy();
  });

  it('has no ruler or turning unless asked for', () => {
    const { target, destroy } = render(ViewKeys, { view: view() });
    expect(target.querySelectorAll('button')).toHaveLength(3);
    destroy();
  });
});
