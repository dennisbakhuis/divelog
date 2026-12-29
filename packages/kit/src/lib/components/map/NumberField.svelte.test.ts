import { describe, expect, it } from 'vitest';
import NumberField from './NumberField.svelte';
import { render } from '../ui/__fixtures__/test-utils.js';

const field = (framed: boolean) =>
  render(NumberField, { label: 'Depth, m', value: 5, of: 'a', framed, oninput: () => {} });

describe('NumberField', () => {
  it('takes the look of the frame when asked, and its own otherwise', () => {
    const framed = field(true);
    expect(framed.target.querySelector('label')!.className).toContain('dl-field');
    framed.destroy();
    const plain = field(false);
    expect(plain.target.querySelector('label')!.classList.contains('number')).toBe(true);
    expect(plain.target.querySelector('label')!.className).not.toContain('dl-field');
    plain.destroy();
  });

  it('takes the whole number on the first click, and leaves the caret on the second', () => {
    const { target, destroy } = field(true);
    document.body.append(target);
    const input = target.querySelector('input')!;
    const click = () => {
      input.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      input.focus();
      const up = new MouseEvent('mouseup', { bubbles: true, cancelable: true });
      input.dispatchEvent(up);
      return up.defaultPrevented;
    };
    expect(click()).toBe(true);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 1]);
    expect(click()).toBe(false);
    destroy();
  });
});
