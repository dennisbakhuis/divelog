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
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

function editor(
  maps: SiteMapOut[],
  initial: DiveMapAnnotation | null = null,
  siteId = 'site',
  number?: number,
) {
  const state = $state({ value: initial });
  const onChange = vi.fn((a: DiveMapAnnotation | null) => (state.value = a));
  const onSaved = vi.fn((a: DiveMapAnnotation | null) => (state.value = a));
  const target = document.createElement('div');
  document.body.append(target);
  const app = mount(DiveRouteEditor, {
    target,
    props: {
      maps,
      siteId,
      number,
      onSaved,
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
    onSaved,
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

describe('A drawing that was closed without saving', () => {
  const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
  };
  const keep = () =>
    localStorage.setItem(
      'dl-overlay-draft:7',
      JSON.stringify({ overlay: drawn, base: 'null', savedAt: 5 }),
    );
  function server(stored: DiveMapAnnotation | null, status = 200) {
    const puts: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_: string, init: RequestInit = {}) => {
        const body = init.body ? JSON.parse(String(init.body)) : null;
        if (body) puts.push(body.map_annotation);
        const map_annotation = body ? body.map_annotation : stored;
        return new Response(JSON.stringify({ map_annotation }), { status });
      }),
    );
    return puts;
  }
  const words = (ed: ReturnType<typeof editor>) =>
    ed.target.querySelector('.route-editor')!.textContent;

  it('is said in the form as soon as the editor closes, with a way back to it', () => {
    const ed = editor([lake], drawn, 'site', 7);
    expect(words(ed)).not.toContain('not saved yet');
    ed.button('Draw on the map')!.click();
    flushSync();
    const dialog = ed.target.querySelector('dialog')!;
    const press = (name: string) => {
      [...dialog.querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name)!
        .click();
      flushSync();
    };
    press('More');
    const field = [...dialog.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('What happened'))!
      .querySelector('input')!;
    field.value = 'cold';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    press('Close');
    expect(dialog.open).toBe(false);
    expect(words(ed)).toContain('The drawing is not saved yet.');
    ed.button('Go on drawing')!.click();
    flushSync();
    expect(dialog.open).toBe(true);
    ed.destroy();
  });

  it('is said after a reload and stored from the form', async () => {
    keep();
    const puts = server(null);
    const ed = editor([lake], null, 'site', 7);
    expect(words(ed)).toContain('The drawing is not saved yet.');
    ed.button('Save the drawing')!.click();
    await settle();
    expect(puts).toEqual([drawn]);
    expect(ed.onSaved).toHaveBeenCalledWith(drawn);
    expect(localStorage.getItem('dl-overlay-draft:7')).toBeNull();
    expect(words(ed)).not.toContain('not saved yet');
    ed.destroy();
  });

  it('stays, and says why, when it cannot be stored', async () => {
    keep();
    server(null, 401);
    const ed = editor([lake], null, 'site', 7);
    ed.button('Save the drawing')!.click();
    await settle();
    expect(words(ed)).toContain('Log in again to save.');
    expect(ed.button('Save the drawing')).toBeDefined();
    ed.destroy();
  });

  it('opens the editor for the choice when the dive was drawn elsewhere', async () => {
    keep();
    const puts = server({ ...drawn, note: 'theirs' });
    const ed = editor([lake], null, 'site', 7);
    ed.button('Save the drawing')!.click();
    await settle();
    const dialog = ed.target.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain('changed elsewhere');
    expect(puts).toEqual([]);
    ed.destroy();
  });
});
