import { describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import AnnotationStale from './AnnotationStale.svelte';

function said(help: unknown): string {
  const target = document.createElement('div');
  const app = mount(AnnotationStale, { target, props: { help: help as never } });
  flushSync();
  const text = target.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  unmount(app);
  return text;
}

describe('AnnotationStale', () => {
  it('asks to have a look and says why when the drawing could not follow the map', () => {
    expect(said({ state: 'look', reason: 'A station is gone.' })).toBe(
      'The map has changed since this dive was drawn: have a look. A station is gone.',
    );
  });

  it('stays silent for a drawing that is right, follows by itself or does not exist', () => {
    for (const help of [{ state: 'as-drawn', reason: '' }, { state: 'follows', reason: '' }, null])
      expect(said(help)).toBe('');
  });
});
