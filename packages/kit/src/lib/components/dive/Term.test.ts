import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import Term from './Term.svelte';
import { render } from '../ui/__fixtures__/test-utils.js';

afterEach(() => vi.restoreAllMocks());

describe('Term', () => {
  it('keeps the explanation of a word near the right edge on the page', () => {
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(393);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(166, 0, 260, 40),
    );
    const { target, destroy } = render(Term, { id: 'dpv' });
    target.querySelector('button')!.click();
    flushSync();
    expect(target.querySelector<HTMLElement>('.tip')!.style.left).toBe('-45px');
    destroy();
  });
});
