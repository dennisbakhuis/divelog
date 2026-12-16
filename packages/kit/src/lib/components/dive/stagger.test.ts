import { describe, expect, it } from 'vitest';
import { staggerFor } from './stagger';

describe('staggerFor', () => {
  it('keeps the full step for short lists', () => {
    expect(staggerFor(5)).toBe(25);
    expect(staggerFor(1)).toBe(25);
    expect(staggerFor(0)).toBe(25);
  });

  it('caps the whole cascade at the budget for long lists', () => {
    const step = staggerFor(99);
    expect(step * 98).toBeLessThanOrEqual(400);
    expect(step).toBeLessThan(5);
  });
});
