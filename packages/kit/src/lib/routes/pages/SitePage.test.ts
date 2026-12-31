import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/state', () => ({
  page: { url: new URL('http://localhost/dive/sites/x'), state: {} },
}));
vi.mock('$app/navigation', () => ({ afterNavigate: vi.fn(), goto: vi.fn(async () => {}) }));

import SitePage from './SitePage.svelte';
import { drawnRef, fakeMap, fakeSite } from '#lib/testing/sharing.js';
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

describe('the numbers of a site', () => {
  it('gives no depth for a site without a dive', () => {
    const data = {
      page: 'site' as const,
      owner: null,
      site: fakeSite({}),
      dives: [],
      people: [],
      nearby: [],
      routes: [],
      map: { landPath: '', spherePath: '', width: 960, height: 480, point: null },
      editHref: '/admin',
    };
    const { target, destroy } = render(SitePage, { data: data as never });
    expect(target.textContent).toContain('Dives here');
    expect(target.textContent).not.toContain('Deepest');
    destroy();
  });
});

describe('"Edit map" under the drawn map', () => {
  const site = fakeSite({ maps: [drawnRef(fakeMap({ id: 'nld-example-1' }))] });
  const page = (owner: string | null) => {
    const data = {
      page: 'site' as const,
      owner,
      site,
      dives: [],
      people: [],
      nearby: [],
      routes: [],
      map: { landPath: '', spherePath: '', width: 960, height: 480, point: null },
      editHref: '/admin',
    };
    return render(SitePage, { data: data as never });
  };
  const links = (target: Element) =>
    [...target.querySelectorAll('a')].filter((a) => a.textContent?.trim() === 'Edit map');

  it('opens that map in the editor for the owner', () => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    const { target, destroy } = page('owner@example.com');
    const edit = [...target.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Edit map'),
    )!;
    const map = target.querySelector('svg.sitemap')!;
    expect(edit.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(links(target).map((a) => a.getAttribute('href'))).toEqual([
      '/admin/sites/nld-example/maps?edit=nld-example-1',
    ]);
    destroy();
  });

  it('is not in the page a visitor gets', () => {
    const { target, destroy } = page(null);
    expect(links(target)).toEqual([]);
    expect(target.innerHTML).not.toContain('?edit=');
    destroy();
  });
});
