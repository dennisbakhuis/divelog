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
});
