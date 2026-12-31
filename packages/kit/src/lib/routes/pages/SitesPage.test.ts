import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const location = vi.hoisted(() => ({
  url: new URL('http://localhost/dive/sites'),
  state: {} as Record<string, unknown>,
}));
// As SvelteKit does: a shallow `goto` changes the address bar, not `page.url`.
const navigation = vi.hoisted(() => ({
  goto: vi.fn(async (to: string) => window.history.replaceState({}, '', to)),
}));
const navigating = vi.hoisted(() => ({ to: null as object | null }));

vi.mock('$app/state', () => ({ page: location, navigating }));
vi.mock('$app/navigation', () => navigation);
vi.mock('#lib/components/anim/reveal.js', () => ({ reveal: () => {} }));

import { flushSync } from 'svelte';
import SitesPage from './SitesPage.svelte';
import { groupSites } from '../public.js';
import type { Site } from '#lib/core/dive/types.js';
import { atlasSite, commonsSite, fakeSite } from '#lib/testing/sharing.js';
import { render, settle } from '#lib/components/ui/__fixtures__/test-utils.js';

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  navigation.goto.mockClear();
  navigating.to = null;
  location.url = new URL('http://localhost/dive/sites');
  window.history.replaceState({}, '', '/dive/sites');
});
beforeEach(() => window.history.replaceState({}, '', '/dive/sites'));

function sites(list: Site[]) {
  const rendered = render(SitesPage, {
    data: {
      page: 'sites',
      countries: groupSites(list, []),
      types: [...new Set(list.map((s) => s.site_type))].sort(),
      total: list.length,
      editHref: '/admin/sites',
      owner: null,
    },
  } as never);
  destroy = rendered.destroy;
  return rendered.target;
}

const names = (target: HTMLElement) =>
  [...target.querySelectorAll('.site-name')].map((n) => n.textContent);
const toggle = (target: HTMLElement) =>
  [...target.querySelectorAll<HTMLLabelElement>('label')].find((l) =>
    l.textContent?.includes('Only my dives'),
  );

describe('SitesPage undived sites', () => {
  it('marks a site without dives as not dived in text', () => {
    const target = sites([fakeSite(), commonsSite(), atlasSite()]);
    const card = target.querySelector<HTMLAnchorElement>('a.site[href="/dive/sites/fra-cabouy"]')!;
    expect(card.classList.contains('undived')).toBe(true);
    expect(card.querySelector('[data-dived="no"]')?.textContent).toBe('not dived');
    expect(card.textContent).not.toContain('0 dives');
    const dived = target.querySelector('a.site[href="/dive/sites/fra-ressel"]')!;
    expect(dived.classList.contains('undived')).toBe(false);
    expect(dived.querySelector('[data-dived]')).toBeNull();
    expect(dived.textContent).toContain('2 dives');
  });

  it('offers only my dives when undived sites are listed, and mirrors it in the URL', async () => {
    const target = sites([fakeSite(), commonsSite(), atlasSite()]);
    expect(names(target)).toEqual(['Example Quarry', 'Émergence du Ressel', 'Cabouy']);
    const input = toggle(target)!.querySelector('input')!;
    expect(input.type).toBe('checkbox');
    input.click();
    flushSync();
    expect(names(target)).toEqual(['Example Quarry', 'Émergence du Ressel']);
    await settle();
    expect(navigation.goto).toHaveBeenLastCalledWith('/dive/sites?mine=1', {
      shallow: true,
      replace: true,
      state: {},
    });
    input.click();
    flushSync();
    expect(names(target)).toHaveLength(3);
    await settle();
    expect(window.location.search).toBe('');
  });

  it('leaves the address alone while another page is loading', async () => {
    const target = sites([fakeSite(), commonsSite(), atlasSite()]);
    navigating.to = {};
    toggle(target)!.querySelector('input')!.click();
    flushSync();
    await settle();
    expect(navigation.goto).not.toHaveBeenCalled();
  });

  it('starts filtered from mine=1', () => {
    location.url = new URL('http://localhost/dive/sites?mine=1');
    const target = sites([commonsSite(), atlasSite()]);
    expect(toggle(target)!.querySelector('input')!.checked).toBe(true);
    expect(names(target)).toEqual(['Émergence du Ressel']);
  });

  it('has no toggle when every site was dived', () => {
    const target = sites([fakeSite(), commonsSite()]);
    expect(toggle(target)).toBeUndefined();
    expect(target.querySelector('[data-dived]')).toBeNull();
  });
});

describe('SitesPage country jump links', () => {
  it('links each country group with its site count', () => {
    const target = sites([
      fakeSite(),
      fakeSite({ slug: 'mex-x', country_code: 'MX', country_name: 'Mexico' } as Partial<Site>),
    ]);
    const links = [...target.querySelectorAll<HTMLAnchorElement>('nav.jump a')];
    expect(links.length).toBe(2);
    for (const link of links) {
      const id = link.getAttribute('href')!.slice(1);
      expect(target.querySelector(`section.country#${id}`)).not.toBeNull();
      expect(link.querySelector('.jump-count')?.textContent).toMatch(/^\d+$/);
    }
  });

  it('shows no jump row for a single country', () => {
    const target = sites([fakeSite()]);
    expect(target.querySelector('nav.jump')).toBeNull();
  });
});
