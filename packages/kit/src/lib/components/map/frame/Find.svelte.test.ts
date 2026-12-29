import { describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import Find from './Find.svelte';
import { key, render, settle } from '../../ui/__fixtures__/test-utils.js';

const items = Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, name: `Ton ${i}`, about: '' }));

function find(field: boolean) {
  const onpick = vi.fn();
  const onleave = vi.fn();
  const mounted = render(Find, { find: { items, onpick }, field, onleave });
  const input = () => mounted.target.querySelector<HTMLInputElement>('input')!;
  const options = () => [...mounted.target.querySelectorAll('[role="option"]')];
  return { ...mounted, onpick, onleave, input, options };
}

describe('Find', () => {
  it('lists everything, then at most eight, and moves with the arrows', async () => {
    const { target, input, options, onpick, onleave, destroy } = find(false);
    target.querySelector<HTMLButtonElement>('[aria-label="Find"]')!.click();
    await settle();
    expect(options()).toHaveLength(12);
    input().value = 'ton';
    input().dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(options()).toHaveLength(8);
    key(input(), 'ArrowDown');
    expect(options()[1].getAttribute('aria-selected')).toBe('true');
    key(input(), 'Enter');
    expect(onpick).toHaveBeenCalledWith(items[1], { enter: true });
    expect(onleave).toHaveBeenCalled();
    expect(options()).toHaveLength(0);
    destroy();
  });

  it('closes when the focus leaves a field in the bar', () => {
    const { input, options, destroy } = find(true);
    input().focus();
    flushSync();
    expect(options()).toHaveLength(12);
    input().dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }),
    );
    flushSync();
    expect(options()).toHaveLength(0);
    destroy();
  });

  it('does not pull the focus back when it is on its way elsewhere', () => {
    const next = document.createElement('button');
    document.body.append(next);
    const { input, destroy } = find(true);
    input().focus();
    flushSync();
    input().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: next }));
    input().blur();
    flushSync();
    expect(document.activeElement).toBe(document.body);
    next.remove();
    destroy();
  });
});
