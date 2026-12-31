import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/dive'), state: {} } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(async () => {}) }));
vi.mock('#lib/components/anim/reveal.js', () => ({ reveal: () => {} }));
vi.mock('#lib/components/dive/StatsBand.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/dive/WorldMap.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/dive/DiveGlobe.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/dive/Charts.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/dive/DiveTimeline.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/dive/DiveFilters.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/dive/DiveSort.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/dive/DiveTable.svelte', () => ({ default: () => {} }));
vi.mock('#lib/components/dive/Glossary.svelte', () => ({ default: () => {} }));

import LogPage from './LogPage.svelte';
import { DEFAULT_CONFIG } from '#lib/core/dive/config.js';
import { divelogContext } from '#lib/core/dive/context.js';

const picture = createRawSnippet(() => ({ render: () => '<figure>A logbook page</figure>' }));

let destroy: (() => void) | undefined;
afterEach(() => destroy?.());

function intro(logIntro?: typeof picture) {
  const target = document.createElement('div');
  document.body.append(target);
  const app = mount(LogPage, {
    target,
    context: divelogContext(DEFAULT_CONFIG, logIntro),
    props: {
      data: {
        page: 'log',
        envelope: { dives: [], total: 0 },
        stats: { map_sites: [], country_breakdown: [] },
        map: null,
        editHref: '/admin/dives',
        owner: null,
      },
    } as never,
  });
  flushSync();
  destroy = () => {
    unmount(app);
    target.remove();
  };
  return target.querySelector('section.intro')!;
}

describe('the header of the log page', () => {
  it('has the heading and the text directly in it without a logIntro', () => {
    const section = intro();
    expect(section.classList.contains('beside')).toBe(false);
    expect([...section.children].map((el) => el.tagName)).toEqual(['H1', 'P', 'P']);
  });

  it('puts a logIntro after the heading and the text', () => {
    const section = intro(picture);
    expect(section.classList.contains('beside')).toBe(true);
    expect(section.querySelector('.intro-text h1')?.textContent).toBe('Dive log');
    expect(section.querySelector('.intro-aside figure')?.textContent).toBe('A logbook page');
  });
});
