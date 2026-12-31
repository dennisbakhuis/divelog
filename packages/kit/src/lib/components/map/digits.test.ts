import { afterEach, expect, it, vi } from 'vitest';
import { digitsWithReturn } from './digits.js';

afterEach(() => {
  Reflect.deleteProperty(document, 'execCommand');
});

it('types a point for a comma, which a number field of an iPhone drops', () => {
  const typed = vi.fn();
  Object.assign(document, { execCommand: typed });
  const field = digitsWithReturn(true);
  if (field.type !== 'number') throw new Error('no number field');
  const comma = new KeyboardEvent('keydown', { key: ',', cancelable: true });
  field.onkeydowncapture(comma);
  expect(comma.defaultPrevented).toBe(true);
  expect(typed).toHaveBeenCalledWith('insertText', false, '.');

  const digit = new KeyboardEvent('keydown', { key: '5', cancelable: true });
  field.onkeydowncapture(digit);
  expect(digit.defaultPrevented).toBe(false);
});

it('leaves the field of a Mac a text field', () => {
  expect(digitsWithReturn(false)).toEqual({ type: 'text', inputmode: 'decimal' });
});
