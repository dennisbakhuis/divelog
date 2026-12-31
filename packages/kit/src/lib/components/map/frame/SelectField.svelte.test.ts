import { describe, expect, it, vi } from 'vitest';
import SelectField from './SelectField.svelte';
import { render } from '../../ui/__fixtures__/test-utils.js';

describe('SelectField', () => {
  it('shows its choice and reports another', () => {
    const onchange = vi.fn();
    const { target, destroy } = render(SelectField, {
      label: 'Map of',
      value: 'water',
      options: [
        { value: 'cave', label: 'A cave' },
        { value: 'water', label: 'Open water' },
      ],
      onchange,
    });
    const select = target.querySelector('select')!;
    expect(select.value).toBe('water');
    select.value = 'cave';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onchange).toHaveBeenCalledWith('cave');
    destroy();
  });
});
