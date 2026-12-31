import { afterEach, expect, it, vi } from 'vitest';

vi.mock('$app/navigation', () => ({
  goto: vi.fn(async () => {}),
  refreshAll: vi.fn(async () => {}),
}));

import AdminPersonEditPage from './AdminPersonEditPage.svelte';
import type { PersonPrivate } from '#lib/core/dive/types.js';
import { render, settle } from '#lib/components/ui/__fixtures__/test-utils.js';

const kim: PersonPrivate = {
  id: 'kim_de_boer',
  slug: 'kim',
  name: 'Kim',
  avatar_url: null,
  first_name: 'Kim',
  last_name: 'de Boer',
  alias: null,
  aliases: ['K. de Boer'],
  email: 'kim@example.com',
  display: 'full',
  notes: 'Dry gloves',
  dives: 3,
};

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  vi.unstubAllGlobals();
});

it('saves the fields it shows and leaves out the bio, which it does not know', async () => {
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(JSON.stringify(kim)),
  );
  vi.stubGlobal('fetch', fetch);
  const view = render(AdminPersonEditPage, {
    data: { page: 'person-edit' as const, person: kim, owner: 'owner@example.com' },
  });
  destroy = view.destroy;
  view.target.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
  await settle();
  // `full` is a choice of older files: visitors never see a last name.
  expect(view.target.querySelector('option[value="full"]')).toBeNull();
  expect(fetch).toHaveBeenCalledOnce();
  const [url, init] = fetch.mock.calls[0];
  expect(`${init.method} ${url}`).toBe('PUT /api/v1/admin/people/kim_de_boer');
  expect(JSON.parse(init.body as string)).toEqual({
    first_name: 'Kim',
    last_name: 'de Boer',
    alias: null,
    aliases: ['K. de Boer'],
    email: 'kim@example.com',
    display: 'alias-or-first',
    notes: 'Dry gloves',
  });
});
