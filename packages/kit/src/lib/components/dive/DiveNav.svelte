<script lang="ts">
  import { page } from '$app/state';
  import { escapeRegExp } from '#lib/core/dive/config.js';
  import { getDivelog } from '#lib/core/dive/context.js';

  const { urls } = getDivelog();
  const base = escapeRegExp(urls.base);
  const DIVE = new RegExp(`^${base}\\/\\d+`);
  const under = (path: string) => (p: string) => p.startsWith(path);

  const items = [
    { href: urls.log(), label: 'Log', match: (p: string) => p === urls.log() || DIVE.test(p) },
    {
      href: urls.sites(),
      label: 'Sites',
      match: (p: string) => p.startsWith(urls.sites()) || p.startsWith(`${urls.base}/regions`),
    },
    { href: urls.trips(), label: 'Trips', match: under(urls.trips()) },
    { href: urls.people(), label: 'People', match: under(urls.people()) },
    { href: urls.gear(), label: 'Gear', match: under(urls.gear()) },
  ];

  const DETAIL = new RegExp(`^${base}\\/(\\d+|(sites|people|trips|regions)\\/[^/]+)\\/?$`);
  const detail = $derived(DETAIL.test(page.url.pathname));
</script>

<nav class={['dive-nav dl-container', { detail }]} aria-label="Dive log sections">
  {#each items as item (item.href)}
    <a
      href={item.href}
      class={{ active: item.match(page.url.pathname) }}
      aria-current={item.match(page.url.pathname) ? 'page' : undefined}
    >
      {item.label}
    </a>
  {/each}
</nav>

<style>
  .dive-nav {
    display: flex;
    gap: 20px;
    padding-top: 20px;
    padding-bottom: 4px;
    margin-bottom: -32px;
    overflow-x: auto;
    scrollbar-width: none;
    overscroll-behavior-x: contain;
  }
  .dive-nav::-webkit-scrollbar {
    display: none;
  }
  .dive-nav.detail {
    max-width: var(--dl-container-detail);
  }
  .dive-nav a {
    flex: none;
    display: inline-flex;
    align-items: center;
    min-height: 36px;
    font-family: var(--dl-font-body);
    font-size: var(--dl-text-small);
    font-weight: 500;
    text-decoration: none;
    color: var(--dl-color-text-muted);
  }
  .dive-nav a:hover {
    color: var(--dl-color-text);
    text-decoration: underline;
    text-underline-offset: 4px;
  }
  .dive-nav a.active {
    color: var(--dl-color-text);
    text-decoration: none;
    box-shadow: inset 0 calc(-1 * var(--dl-rule-mark)) 0 var(--dl-color-accent2);
  }
  @media (pointer: coarse) {
    .dive-nav a {
      min-height: var(--dl-tap-min);
    }
  }
</style>
