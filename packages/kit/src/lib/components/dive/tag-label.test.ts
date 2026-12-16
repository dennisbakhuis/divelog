import { describe, expect, it } from 'vitest';
import { tagLabel } from './tag-label';

describe('tagLabel', () => {
  it('renames dpv to scooter', () => {
    expect(tagLabel('dpv')).toBe('scooter');
  });

  it('leaves other tags alone', () => {
    expect(tagLabel('cave')).toBe('cave');
  });
});
