import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import DiveRouteEditor from './DiveRouteEditor.svelte';
import { fakeMap } from '#lib/testing/sharing.js';
import type { DiveMapAnnotation, SiteMapOut } from '#lib/core/dive/sitemap.js';

const lake = fakeMap({ id: 'lake-1', kind: 'sitemap', title: 'Lake', edges: [] });
const drawn: DiveMapAnnotation = {
  map_id: 'lake-1',
  revision: lake.revision,
  route: [],
  turn: null,
  pins: [{ id: 'p1', x: 3, y: 3, note: '' }],
  path: [],
  turn_at: null,
  note: '',
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  document.body.innerHTML = '';
});

function editor(maps: SiteMapOut[], initial: DiveMapAnnotation | null = null, siteId = 'site') {
  const state = $state({ value: initial });
  const onChange = vi.fn((a: DiveMapAnnotation | null) => (state.value = a));
  const target = document.createElement('div');
  document.body.append(target);
  const app = mount(DiveRouteEditor, {
    target,
    props: {
      maps,
      siteId,
      get value() {
        return state.value;
      },
      onChange,
    },
  });
  flushSync();
  const outer = () => target.querySelector('.route-editor')!;
  return {
    target,
    onChange,
    button: (name: string) =>
      [...outer().querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
      ),
    note: () => outer().querySelector<HTMLInputElement>('.note input')!,
    preview: () => outer().querySelector('.preview svg'),
    destroy: () => unmount(app),
  };
}

describe('DiveRouteEditor', () => {
  it('opens the editor full screen with "Draw on the map"', () => {
    const ed = editor([lake]);
    const dialog = ed.target.querySelector('dialog')!;
    expect(dialog.open).toBe(false);
    ed.button('Draw on the map')!.click();
    flushSync();
    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-label')).toBe('Overlay editor');
    ed.destroy();
  });

  it('cannot draw before a site is chosen', () => {
    const ed = editor([], null, '');
    expect(ed.button('Draw on the map')!.disabled).toBe(true);
    ed.destroy();
  });

  it('shows what is drawn, and takes it away with Remove route', () => {
    const ed = editor([lake], drawn);
    expect(ed.preview()).not.toBeNull();
    ed.button('Remove route')!.click();
    flushSync();
    expect(ed.onChange).toHaveBeenLastCalledWith(null);
    expect(ed.preview()).toBeNull();
    expect(ed.button('Remove route')).toBeUndefined();
    ed.destroy();
  });

  it('writes the dive note as it is typed', () => {
    const ed = editor([lake]);
    ed.note().value = 'cold';
    ed.note().dispatchEvent(new Event('input', { bubbles: true }));
    expect(ed.onChange.mock.calls.at(-1)![0]).toMatchObject({ map_id: 'lake-1', note: 'cold' });
    ed.destroy();
  });
});
