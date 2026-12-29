import { describe, expect, it } from 'vitest';

const sources = import.meta.glob('/src/lib/**/*.svelte', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('photo fields', () => {
  it('never ask for any image, which an iPhone answers with a HEIC', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    const open = Object.entries(sources).filter(([, text]) => text.includes('image/*'));
    expect(open.map(([path]) => path)).toEqual([]);
  });
});
