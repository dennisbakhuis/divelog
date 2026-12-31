import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';

const nav = vi.hoisted(() => ({
  goto: vi.fn(),
  guard: null as null | ((n: unknown) => void),
}));
vi.mock('$app/navigation', () => ({
  goto: nav.goto,
  beforeNavigate: (guard: (n: unknown) => void) => (nav.guard = guard),
}));

import AdminDiveMapPage from './AdminDiveMapPage.svelte';
import { toast } from '#lib/components/stores/toast.svelte.js';
import { LAKE } from '#lib/components/overlay/__fixtures__/overlay.js';
import { render, settle } from '#lib/components/ui/__fixtures__/test-utils.js';
import type { Dive } from '#lib/core/dive/types.js';
import { drawnRef, fakeSite } from '#lib/testing/sharing.js';

const drawn = {
  map_id: 'one',
  revision: 3,
  route: [],
  turn: null,
  pins: [{ id: 'p1', x: 1, y: 1, note: '' }],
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

beforeEach(() => {
  localStorage.setItem(
    'dl-overlay-draft:640',
    JSON.stringify({ overlay: drawn, base: 'null', savedAt: 5 }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  nav.goto.mockClear();
  localStorage.clear();
  document.body.innerHTML = '';
  for (const item of [...toast.items]) toast.dismiss(item.id);
});

async function page() {
  const site = fakeSite({ maps: [drawnRef(LAKE)] });
  const dive = { number: 640, map_annotation: null, attachments: [], tanks: [] };
  const view = render(AdminDiveMapPage, {
    data: { dive: dive as unknown as Dive, site } as never,
  });
  await settle();
  return view;
}

const leave = () => {
  const cancel = vi.fn();
  const to = { url: new URL('/elsewhere', window.location.href) };
  nav.guard!({ type: 'link', to, cancel });
  return cancel;
};

it('says on closing that the drawing is kept in this browser and not saved', async () => {
  const { target, destroy } = await page();
  target.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click();
  flushSync();
  expect(toast.items.map((t) => t.message)).toEqual([
    'Not saved yet. The drawing is kept in this browser.',
  ]);
  destroy();
});

it('asks before leaving only when this browser cannot keep the drawing', async () => {
  const ask = vi.fn(() => true);
  vi.stubGlobal('confirm', ask);
  const { destroy } = await page();
  expect(leave()).not.toHaveBeenCalled();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  expect(leave()).toHaveBeenCalled();
  await settle();
  expect(ask).toHaveBeenCalledOnce();
  expect(nav.goto).toHaveBeenCalledOnce();
  expect(leave()).not.toHaveBeenCalled();
  destroy();
});

it('leads with View to the map on the page of the dive', async () => {
  const { target, destroy } = await page();
  [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'More')!.click();
  await settle();
  const view = [...target.querySelectorAll('dialog a')].find((a) => a.textContent === 'View');
  expect(view?.getAttribute('href')).toMatch(/640#dive-map$/);
  destroy();
});
