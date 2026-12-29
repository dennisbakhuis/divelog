import { describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import TextField from './TextField.svelte';
import { key, render } from '../../ui/__fixtures__/test-utils.js';

describe('TextField', () => {
  it('reports each input, keeps a space being typed and follows another thing', () => {
    const state = $state({ value: 'Bus', of: 'a' });
    const oninput = vi.fn((text: string) => (state.value = text.trim()));
    const onenter = vi.fn();
    const { target, destroy } = render(TextField, {
      label: 'Name',
      oninput,
      onenter,
      get value() {
        return state.value;
      },
      get of() {
        return state.of;
      },
    });
    const input = target.querySelector('input')!;
    input.focus();
    input.value = 'Bus ';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(oninput).toHaveBeenCalledWith('Bus ');
    expect(input.value).toBe('Bus ');
    key(input, 'Enter');
    expect(onenter).toHaveBeenCalled();
    expect(document.activeElement).not.toBe(input);
    state.of = 'b';
    state.value = 'Car';
    flushSync();
    expect(input.value).toBe('Car');
    destroy();
  });
});
