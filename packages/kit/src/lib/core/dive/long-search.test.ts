import { describe, expect, it, vi } from 'vitest';
import MiniSearch from 'minisearch';
import { searchNumbers } from './filter.js';
import type { DiveListItem } from './types.js';

const dives = [{ number: 1, search_text: 'cenote tortuga' }] as DiveListItem[];

describe('a long search', () => {
  it('searches only the start of the text, and long words exactly', () => {
    const search = vi.spyOn(MiniSearch.prototype, 'search');
    expect(searchNumbers(dives, 'tortgua'.padEnd(7))).not.toBeNull();
    searchNumbers(dives, 'a'.repeat(15_000));
    expect((search.mock.calls[1][0] as string).length).toBe(100);
    search.mockRestore();
  });

  it('matches a long word only as written', () => {
    const word = 'abcdefghijklmnopqrstuvwxyzabcd';
    const list = [{ number: 2, search_text: word }] as DiveListItem[];
    expect(searchNumbers(list, word)?.has(2)).toBe(true);
    expect(searchNumbers(list, `${word.slice(0, -1)}x`)?.size).toBe(0);
  });
});
