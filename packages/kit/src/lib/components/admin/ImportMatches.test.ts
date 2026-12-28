import { describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import ImportMatches, { matchLine } from './ImportMatches.svelte';
import type { ImportMatch } from '#lib/core/dive/types.js';

const match: ImportMatch = {
  index: 3,
  agrees: 'number',
  in_file: {
    number: 120,
    date: '2024-05-08',
    time_in: '10:30',
    duration_min: 84,
    max_depth_m: 40.2,
    site: 'Émergence du Ressel',
  },
  logged: {
    number: 120,
    date: '2019-07-01',
    time_in: null,
    duration_min: null,
    max_depth_m: 12,
    site: null,
  },
  can_attach: true,
  choice: 'new',
};

function show(matches: ImportMatch[], onchoose = vi.fn()) {
  const target = document.createElement('div');
  document.body.append(target);
  const app = mount(ImportMatches, { target, props: { matches, onchoose } });
  flushSync();
  return { target, onchoose, done: () => unmount(app) };
}

describe('ImportMatches', () => {
  it('shows both dives and starts on "new draft"', () => {
    const { target, done } = show([match]);
    expect(target.textContent).toContain('#120 · 2024-05-08 10:30 · Émergence du Ressel');
    expect(target.textContent).toContain('#120 · 2019-07-01 · 12 m');
    expect(target.querySelector<HTMLInputElement>(':checked')?.value).toBe('new');
    void done();
  });

  it('tells which dive was chosen for what', () => {
    const { target, onchoose, done } = show([match]);
    target.querySelector<HTMLInputElement>('[value="attach"]')!.click();
    expect(onchoose).toHaveBeenCalledExactlyOnceWith(3, 'attach');
    void done();
  });

  it('offers no attaching when there is nothing to attach, and nothing without matches', () => {
    const none = show([{ ...match, can_attach: false }]);
    expect(none.target.querySelector('[value="attach"]')).toBeNull();
    void none.done();
    const empty = show([]);
    expect(empty.target.querySelector('section')).toBeNull();
    void empty.done();
  });

  it('leaves out what is not known', () => {
    expect(matchLine({ ...match.logged, number: null })).toBe('no number · 2019-07-01 · 12 m');
  });
});
