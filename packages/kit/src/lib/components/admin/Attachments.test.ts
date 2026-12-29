import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const navigation = vi.hoisted(() => ({ refreshAll: vi.fn(async () => {}) }));
vi.mock('$app/navigation', () => navigation);

import Attachments from './Attachments.svelte';
import { toast } from '#lib/components/stores/toast.svelte.js';
import { fakeAttachment, fakeDiveAdmin } from './__fixtures__/dive.js';
import type { Site } from '#lib/core/dive/types.js';

type Call = { url: string; method: string; body: unknown };

function fakeFetch(status = 200) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({
        url,
        method: init.method ?? 'GET',
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      return status === 200
        ? new Response('{}', { status })
        : new Response(JSON.stringify({ detail: 'Dive is locked' }), { status });
    }),
  );
  return calls;
}

const dive = fakeDiveAdmin({
  cover_attachment_id: 'a',
  attachments: [
    fakeAttachment({ id: 'a', sort: 0, original_name: 'a.jpg' }),
    fakeAttachment({ id: 'b', sort: 1, original_name: 'b.jpg' }),
    fakeAttachment({ id: 'c', sort: 2, original_name: 'c.jpg' }),
  ],
});

function render() {
  const target = document.createElement('div');
  const app = mount(Attachments, { target, props: { dive } });
  flushSync();
  return { target, app };
}

const buttons = (target: HTMLElement, label: string) =>
  [...target.querySelectorAll('button')].filter(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  );

async function settle() {
  for (let i = 0; i < 5; i++) await tick();
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
}

beforeEach(() => {
  navigation.refreshAll.mockClear();
  for (const t of [...toast.items]) toast.dismiss(t.id);
});
afterEach(() => vi.unstubAllGlobals());

describe('Attachments', () => {
  it('lets a phone choose photos from the library, and has the camera beside it', () => {
    const { target, app } = render();
    const inputs = [...target.querySelectorAll<HTMLInputElement>('input[type="file"]')];
    expect(inputs.map((i) => i.getAttribute('capture'))).toEqual([null, 'environment']);
    unmount(app);
  });

  it('starts a map private and a photo public', async () => {
    const { target, app } = render();
    const kind = target.querySelector('select')!;
    const box = target.querySelector<HTMLInputElement>('.kind input[type="checkbox"]')!;
    const choose = async (value: string) => {
      kind.value = value;
      kind.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    };
    expect(box.checked).toBe(true);
    await choose('map');
    expect(box.checked).toBe(false);
    expect(target.textContent).toContain('stays private unless you tick');
    box.click();
    await settle();
    expect(box.checked).toBe(true);
    await choose('photo');
    expect(box.checked).toBe(true);
    await unmount(app);
  });

  it('sets the cover with a PATCH of the cover alone', async () => {
    const calls = fakeFetch();
    const { target, app } = render();
    buttons(target, 'Set cover')[0].click();
    await settle();
    expect(calls).toEqual([
      { url: '/api/v1/admin/dives/7', method: 'PATCH', body: { cover_attachment_id: 'b' } },
    ]);
    expect(navigation.refreshAll).toHaveBeenCalledOnce();
    unmount(app);
  });

  it('moves an attachment with one ordered PUT', async () => {
    const calls = fakeFetch();
    const { target, app } = render();
    expect(buttons(target, 'Move a.jpg up')[0].disabled).toBe(true);
    expect(buttons(target, 'Move c.jpg down')[0].disabled).toBe(true);
    buttons(target, 'Move a.jpg down')[0].click();
    await settle();
    expect(calls).toEqual([
      {
        url: '/api/v1/admin/dives/7/attachments/order',
        method: 'PUT',
        body: ['b', 'a', 'c'],
      },
    ]);
    unmount(app);
  });

  it('reorders the photos of a log site, but not of a commons site', async () => {
    const calls = fakeFetch();
    const site = (origin: 'log' | 'commons') =>
      ({ id: 'nld-pit', origin, attachments: dive.attachments }) as unknown as Site;
    const target = document.createElement('div');
    const app = mount(Attachments, { target, props: { site: site('log') } });
    flushSync();
    buttons(target, 'Move b.jpg up')[0].click();
    await settle();
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([
      {
        url: '/api/v1/admin/sites/nld-pit/attachments/order',
        method: 'PUT',
        body: ['b', 'a', 'c'],
      },
    ]);
    unmount(app);
    const commons = document.createElement('div');
    const other = mount(Attachments, { target: commons, props: { site: site('commons') } });
    flushSync();
    expect(buttons(commons, 'Move b.jpg up')).toHaveLength(0);
    unmount(other);
  });

  it('shows a rejected request as an error toast instead of failing silently', async () => {
    fakeFetch(409);
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );
    const { target, app } = render();
    buttons(target, 'Set cover')[0].click();
    await settle();
    buttons(target, 'Delete')[0].click();
    await settle();
    const caption = target.querySelector<HTMLInputElement>('input[placeholder="Caption"]')!;
    caption.value = 'Blue';
    caption.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(toast.items.map((t) => [t.kind, t.message])).toEqual([
      ['error', 'Could not set the cover: Dive is locked'],
      ['error', 'Could not delete a.jpg: Dive is locked'],
      ['error', 'Could not update a.jpg: Dive is locked'],
    ]);
    expect(navigation.refreshAll).not.toHaveBeenCalled();
    unmount(app);
  });
});

describe('Attachments uploads and ids', () => {
  async function sent(kind: string, type: string, tick?: boolean) {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response('{}');
      }),
    );
    const { target, app } = render();
    const select = target.querySelector('select')!;
    select.value = kind;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    if (tick !== undefined) {
      const box = target.querySelector<HTMLInputElement>('input[type=checkbox]')!;
      if (box.checked !== tick) box.click();
      flushSync();
    }
    const input = target.querySelector<HTMLInputElement>('input[type=file]')!;
    const file = new File(['x'], 'f.bin', { type });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    void unmount(app);
    return new URL(urls[0], 'http://x').searchParams;
  }

  it.each(['video', 'export'])('starts a %s private', async (kind) => {
    expect((await sent(kind, 'video/mp4')).get('public')).toBe('false');
  });

  it('lets the server decide whether an untouched photo upload is a photo', async () => {
    expect((await sent('photo', 'image/jpeg')).get('public')).toBeNull();
  });

  it('encodes a photo id into the delete address', async () => {
    const calls = fakeFetch();
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );
    const target = document.createElement('div');
    document.body.append(target);
    const odd = fakeDiveAdmin({
      attachments: [fakeAttachment({ id: '../dives/650', original_name: 'x.jpg' })],
    });
    const app = mount(Attachments, { target, props: { dive: odd } });
    flushSync();
    buttons(target, 'Delete')[0].click();
    await settle();
    expect(calls.map((c) => c.url)).toEqual(['/api/v1/admin/attachments/..%2Fdives%2F650']);
    void unmount(app);
  });
});

describe('uploading to a site with an odd id', () => {
  it('posts to that site only', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(url);
        return new Response('[]');
      }),
    );
    const target = document.createElement('div');
    const site = { id: '../dives/650', origin: 'log', attachments: [] } as unknown as Site;
    const app = mount(Attachments, { target, props: { site } });
    flushSync();
    const input = target.querySelector<HTMLInputElement>('input[type=file]')!;
    const file = new File(['x'], 'f.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(urls.map((u) => u.split('?')[0])).toContain(
      '/api/v1/admin/sites/..%2Fdives%2F650/attachments',
    );
    void unmount(app);
  });
});
