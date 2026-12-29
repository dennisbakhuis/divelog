import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/state', () => ({
  page: { url: new URL('http://localhost/dive/sites/x'), state: {} },
}));
vi.mock('$app/navigation', () => ({ afterNavigate: vi.fn(), goto: vi.fn(async () => {}) }));

import SitePage from './SitePage.svelte';
import { fakeSite } from '#lib/testing/sharing.js';
import { render } from '#lib/components/ui/__fixtures__/test-utils.js';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the sources of a site', () => {
  it('links web addresses only', () => {
    const site = fakeSite({
      sources: ['Guide — https://example.org/a', 'Trap — javascript:alert(1)', 'Odd — https://['],
    });
    const data = {
      page: 'site' as const,
      owner: null,
      site,
      dives: [],
      people: [],
      nearby: [],
      routes: [],
      map: { landPath: '', spherePath: '', width: 960, height: 480, point: null },
      editHref: '/admin',
    };
    const { target, destroy } = render(SitePage, { data: data as never });
    const list = target.querySelector('.sources ul')!;
    expect([...list.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      'https://example.org/a',
    ]);
    expect(list.textContent).toContain('Trap — javascript:alert(1)');
    destroy();
  });
});
