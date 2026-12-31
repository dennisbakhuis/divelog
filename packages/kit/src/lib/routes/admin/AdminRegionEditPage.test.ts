import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/navigation', () => ({ goto: vi.fn(async () => {}), refreshAll: vi.fn() }));

import AdminRegionEditPage from './AdminRegionEditPage.svelte';
import { render, settle } from '#lib/components/ui/__fixtures__/test-utils.js';

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('deleting a region with an odd id', () => {
  it('asks for that region only', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        return new Response(null, { status: 204 });
      }),
    );
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );
    const region = {
      id: '..\\dives\\12',
      name: 'Odd',
      country: 'NL',
      summary: null,
      body_md: '',
      body_html: '',
      sites: [],
      waters: [],
      map_sites: [],
      dives: 0,
      stats: null,
    };
    const { target, destroy } = render(AdminRegionEditPage, {
      data: { page: 'region-edit', owner: 'o@example.org', region } as never,
    });
    [...target.querySelectorAll('button')]
      .find((b) => b.textContent?.trim().startsWith('Delete'))!
      .click();
    await settle();
    expect(calls).toEqual(['/api/v1/admin/regions/..%5Cdives%5C12']);
    destroy();
  });
});
