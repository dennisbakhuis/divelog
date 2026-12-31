import { describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import Chips from './Chips.svelte';
import { render } from '../../ui/__fixtures__/test-utils.js';

const sign = createRawSnippet(() => ({ render: () => '<circle r="8" />' }));

describe('Chips', () => {
  it('picks a choice, also the one already chosen', () => {
    const onpick = vi.fn();
    const { target, destroy } = render(Chips, {
      label: 'Objects',
      items: [
        { value: 'boat', label: 'Boat', sign },
        { value: 'tree', label: 'Tree' },
      ],
      value: 'boat',
      onpick,
    });
    const [boat, tree] = target.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    expect(boat.querySelector('svg circle')).not.toBeNull();
    expect(tree.classList.contains('dl-chip')).toBe(true);
    boat.click();
    tree.click();
    expect(onpick.mock.calls).toEqual([['boat'], ['tree']]);
    destroy();
  });
});
