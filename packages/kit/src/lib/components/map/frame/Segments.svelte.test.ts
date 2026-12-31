import { describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import Segments from './Segments.svelte';
import { key, render } from '../../ui/__fixtures__/test-utils.js';

const picture = createRawSnippet(() => ({ render: () => '<path d="M2 3H42" />' }));

describe('Segments', () => {
  it('is one tab stop that the arrows walk, choosing on the way', () => {
    const onchange = vi.fn();
    const { target, destroy } = render(Segments, {
      label: 'Kind of stretch',
      items: [
        { value: 'swum', label: 'Swum', picture },
        { value: 'scooter', label: 'Scooter' },
      ],
      value: 'scooter',
      onchange,
    });
    const [swum, scooter] = target.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    expect([swum.tabIndex, scooter.tabIndex]).toEqual([-1, 0]);
    expect(scooter.getAttribute('aria-checked')).toBe('true');
    expect(swum.querySelector('svg path')).not.toBeNull();
    scooter.focus();
    expect(key(scooter, 'ArrowRight').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(swum);
    expect(onchange).toHaveBeenCalledWith('swum');
    destroy();
  });
});
