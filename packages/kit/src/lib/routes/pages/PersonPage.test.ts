import { afterEach, expect, it } from 'vitest';
import { render } from '#lib/components/ui/__fixtures__/test-utils.js';
import PersonPage from './PersonPage.svelte';
import type { PublicDataFor } from '../public';

let destroy: (() => void) | undefined;
afterEach(() => destroy?.());

function page(owner: string | null): HTMLElement {
  const stats = {
    dives: 1,
    minutes: 40,
    max_depth_m: 18,
    longest_min: 40,
    coldest_c: 9,
    first_dive: '2024-03-01',
    last_dive: '2024-03-01',
    countries: 1,
    sites: 1,
  };
  const data = {
    page: 'person',
    person: { slug: 'kim', name: 'Kim', avatar_url: null, bio_md: '', stats, private: null },
    countries: [{ country_code: 'NL', country_name: 'Netherlands', dives: 1 }],
    dives: [
      {
        number: 1,
        date: '2024-03-01',
        duration_min: 40,
        max_depth_m: 18,
        tags: [],
        buddies: [],
        site: {
          slug: 'zeelandbrug',
          name: 'Zeelandbrug',
          country_code: 'NL',
          country_name: 'Netherlands',
        },
      },
    ],
    map: { dots: [] },
    years: [],
    trips: [
      {
        slug: 'zeeland',
        name: 'Zeeland',
        dives: 1,
        start_date: '2024-03-01',
        end_date: '2024-03-02',
      },
    ],
    editHref: '/admin/people/kim',
    owner,
  } as unknown as PublicDataFor<'person'>;
  const view = render(PersonPage, { data });
  destroy = view.destroy;
  return view.target;
}

it('shows a visitor the name and the dives, and the owner the numbers too', () => {
  const visitor = page(null);
  expect(visitor.querySelector('h1')!.textContent).toBe('Kim');
  const heads = [...visitor.querySelectorAll('h2')].map((h) => h.textContent);
  expect(heads).toEqual(['1 dive with Kim']);
  expect(visitor.querySelector('a[href="/dive/1"]')).not.toBeNull();
  expect(visitor.textContent).not.toMatch(/Since|Dives together|Deepest/);
  destroy?.();
  expect(page('me@example.com').textContent).toMatch(
    /Since[^]*Dives together[^]*Deepest[^]*Sites we dived together[^]*Trips together/,
  );
});
