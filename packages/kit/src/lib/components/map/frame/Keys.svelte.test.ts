import { describe, expect, it, vi } from 'vitest';
import Keys from './Keys.svelte';
import { render } from '../../ui/__fixtures__/test-utils.js';

describe('Keys', () => {
  it('lists the letters of the editor it serves', () => {
    const { target, destroy } = render(Keys, { overlay: true, letters: true, onletters: () => {} });
    expect(target.textContent).toContain('Select, Route, Mark');
    expect(target.textContent).not.toContain('Select all');
    destroy();
  });

  it('leaves the letters out when they are off, and switches them', () => {
    const onletters = vi.fn();
    const { target, destroy } = render(Keys, { letters: false, onletters });
    expect(target.textContent).toContain('Select all');
    expect(target.textContent).not.toContain('V A L R O');
    target.querySelector<HTMLInputElement>('input')!.click();
    expect(onletters).toHaveBeenCalledWith(true);
    destroy();
  });
});
