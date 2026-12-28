<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import type { PublicDataFor } from '../public';
  import { flagEmoji, formatDepth, pluralize } from '#lib/core/dive/format.js';
  import { reveal } from '#lib/components/anim/reveal.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { copyFor } from '#lib/core/dive/config.js';
  import { navigating, page } from '$app/state';
  import { goto } from '$app/navigation';
  import {
    notDived,
    siteMatches,
    sitesFilterFromParams,
    sitesFilterToParams,
  } from '#lib/core/dive/sites-filter.js';
  import { announce } from '#lib/core/ui/announce.js';
  import OwnerBar from '#lib/components/shell/OwnerBar.svelte';
  import NotDivedBadge from '#lib/components/dive/NotDivedBadge.svelte';
  import SiteMapThumb from '#lib/components/dive/SiteMapThumb.svelte';

  const { urls, config } = getDivelog();
  const copy = copyFor(config);

  let { data }: { data: PublicDataFor<'sites'> } = $props();
  const initial = sitesFilterFromParams(new URLSearchParams(page.url.search));
  let type = $state(initial.type);
  let country = $state(initial.country);
  let query = $state(initial.q);
  let mine = $state(initial.mine);

  const filter = $derived({ q: query, country, type, mine });
  /** Sites listed from the commons that the owner never dived; the toggle shows only with some. */
  const undived = $derived(
    data.countries.reduce(
      (n, c) => n + c.regions.reduce((m, r) => m + r.sites.filter(notDived).length, 0),
      0,
    ),
  );
  const shown = $derived(
    data.countries
      .filter((c) => !country || c.code === country)
      .map((c) => ({
        ...c,
        regions: c.regions
          .map((r) => ({
            ...r,
            sites: r.sites.filter((s) => siteMatches(s, r.name, filter)),
          }))
          .filter((r) => r.sites.length),
      }))
      .filter((c) => c.regions.length),
  );

  const count = $derived(
    shown.reduce((n, c) => n + c.regions.reduce((m, r) => m + r.sites.length, 0), 0),
  );
  const countryCounts = $derived(
    Object.fromEntries(
      shown.map((c) => [c.code, c.regions.reduce((n, r) => n + r.sites.length, 0)]),
    ),
  );
  let syncTimer: ReturnType<typeof setTimeout> | undefined;
  let lastCount: number | null = null;

  /** Mirror the filter in the URL (so a view is a link) and speak the new count. */
  function sync(delay = 0) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      // `page.url` stays behind after a shallow `goto`; the address bar does not.
      const { pathname, search: current, hash } = window.location;
      const query = sitesFilterToParams(filter, new URLSearchParams(current)).toString();
      const search = query ? `?${query}` : '';

      // a shallow `goto` would abort a navigation that is under way
      if (search !== current && !navigating.to)
        goto(`${pathname}${search}${hash}`, {
          shallow: true,
          replace: true,
          state: page.state,
        }).catch(() => {});

      if (count !== lastCount) {
        lastCount = count;
        announce(`${count} ${count === 1 ? 'site' : 'sites'}`);
      }
    }, delay);
  }

  $effect(() => () => clearTimeout(syncTimer));
</script>

<section class="page dl-container">
  <h1>{data.total} places in {data.countries.length} countries</h1>
  <p class="lede">
    {copy.sitesLede} Or go by <a href={urls.trips()}>trip</a>.
  </p>
  {#if data.owner}
    <OwnerBar
      edit={{ label: 'Edit sites', href: data.editHref }}
      actions={[
        { label: '+ New site', href: urls.admin.newSite() },
        { label: '+ New dive', href: urls.admin.newDive() },
      ]}
    />
  {/if}

  <div class="toolbar">
    <input
      class="dl-input"
      type="search"
      placeholder="Find a site…"
      bind:value={query}
      oninput={() => sync(300)}
      aria-label="Find a site"
    />
    <select class="dl-select" bind:value={country} onchange={() => sync()} aria-label="Country">
      <option value="">All countries</option>
      {#each data.countries as c (c.code)}
        <option value={c.code}>{flagEmoji(c.code)} {c.name}</option>
      {/each}
    </select>
    <select class="dl-select" bind:value={type} onchange={() => sync()} aria-label="Site type">
      <option value="">All types</option>
      {#each data.types as t (t)}<option value={t}>{t}</option>{/each}
    </select>
    {#if undived}
      <label class="mine">
        <input type="checkbox" bind:checked={mine} onchange={() => sync()} />
        Only my dives
      </label>
    {/if}
    <span class="count dl-num">{count} sites</span>
  </div>

  {#if shown.length > 1}
    <nav class="jump" aria-label="Jump to a country">
      {#each shown as group (group.code)}
        <a href="#country-{group.code}">
          <span aria-hidden="true">{flagEmoji(group.code)}</span>
          {group.name}
          <span class="dl-num jump-count">{countryCounts[group.code]}</span>
        </a>
      {/each}
    </nav>
  {/if}

  {#each shown as group (group.code)}
    <section
      class="country"
      id="country-{group.code}"
      {@attach fromAction(reveal, () => ({ stagger: 30 }))}
    >
      <h2 data-reveal>
        {flagEmoji(group.code)}
        {group.name} <span class="dl-num muted">{pluralize(group.dives, 'dive')}</span>
      </h2>
      {#each group.regions as region (region.id ?? 'none')}
        {#if group.regions.length > 1 || region.id}
          <h3 class="region">
            {#if region.id}<a href={urls.region(region.id)}>
                {region.name}
              </a>{:else}{region.name}{/if}
          </h3>
        {/if}
        <ul class="sites">
          {#each region.sites as site (site.slug)}
            {const map = $derived(site.map)}
            <li data-reveal>
              <a class={['site dl-card', { undived: notDived(site) }]} href={urls.site(site.slug)}>
                <span class="thumb">
                  {#if map}
                    <SiteMapThumb {map} />
                  {:else}
                    <svg class="glyph" viewBox="0 0 48 32" aria-hidden="true">
                      <path d="M2 24 Q12 16 24 24 T46 24"></path>
                      <path d="M2 17 Q12 9 24 17 T46 17"></path>
                      <path d="M2 10 Q12 2 24 10 T46 10"></path>
                    </svg>
                  {/if}
                </span>
                <span class="body">
                  <span class="site-name">{site.name}</span>
                  <span class="site-meta">
                    <span class="type">{site.site_type}</span>
                    {#if site.area}<span>{site.area}</span>{/if}
                    {#if site.max_depth_m}<span class="num">
                        {formatDepth(site.max_depth_m)}
                      </span>{/if}
                  </span>
                  <span class="site-foot">
                    {#if notDived(site)}
                      <NotDivedBadge />
                    {:else}
                      <span class="num">{pluralize(site.dives, 'dive')}</span>
                    {/if}
                    {#if site.last_dive}<span class="num">
                        last {site.last_dive.slice(0, 4)}
                      </span>{/if}
                    {#if site.drawn}<span class="drawn-note">drawn map</span>{/if}
                  </span>
                </span>
              </a>
            </li>
          {/each}
        </ul>
      {/each}
    </section>
  {/each}
</section>

<style>
  .page {
    padding-top: 56px;
    padding-bottom: var(--dl-space-section);
  }
  h1 {
    font-size: var(--dl-text-h1);
  }
  .lede {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-lede);
    max-width: 60ch;
    margin-bottom: 28px;
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-bottom: 36px;
  }
  .toolbar input[type='search'],
  .toolbar select {
    font: inherit;
    font-size: var(--dl-text-small);
    color: var(--dl-color-text);
    background: var(--dl-color-bg-elevated);
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    min-height: 44px;
    padding: 9px 12px;
  }
  .toolbar input[type='search'] {
    flex: 1 1 240px;
  }
  .toolbar select {
    text-transform: capitalize;
  }
  .mine {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 12px;
    font-size: var(--dl-text-small);
    color: var(--dl-color-text);
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    background: var(--dl-color-bg-elevated);
    cursor: pointer;
    white-space: nowrap;
  }
  .mine input {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--dl-color-accent);
  }
  .count {
    margin-left: auto;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  .num {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
  }
  .jump {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 8px;
    margin: -12px 0 36px;
  }
  .jump a {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 12px;
    font-size: var(--dl-text-small);
    color: var(--dl-color-text);
    text-decoration: none;
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    background: var(--dl-color-bg-elevated);
  }
  .jump a:hover {
    border-color: var(--dl-color-link);
    color: var(--dl-color-link-hover);
  }
  .jump-count {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  .country {
    margin-bottom: 40px;
    scroll-margin-top: calc(var(--dl-header-h) + 16px);
  }
  .country h2 {
    font-size: var(--dl-text-h3);
    margin-bottom: 12px;
  }
  .muted {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    font-weight: 400;
    margin-left: 6px;
  }
  .region {
    font-family: var(--dl-font-display);
    font-stretch: var(--dl-h3-wdth);
    font-size: var(--dl-text-small);
    font-weight: 600;
    color: var(--dl-color-text-muted);
    margin: 18px 0 10px;
  }
  .region a {
    color: inherit;
    text-decoration: none;
  }
  .region a:hover {
    color: var(--dl-color-link-hover);
    text-decoration: underline;
  }
  .sites {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 16px;
    grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
  }
  .site {
    display: flex;
    flex-direction: column;
    text-decoration: none;
    color: inherit;
    height: 100%;
    overflow: hidden;
    background: var(--dl-color-surface);
  }
  .site:hover {
    border-color: var(--dl-color-link);
  }
  .site:hover .site-name {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .thumb {
    box-sizing: border-box;
    height: 132px;
    padding: 10px;
    border-bottom: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    background: var(--dl-color-bg-elevated);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .glyph {
    width: 56px;
    fill: none;
    stroke: var(--dl-color-border-strong);
    stroke-width: 1.5;
    stroke-linecap: round;
  }
  .site.undived .thumb {
    background: transparent;
  }
  .site.undived .site-name {
    color: var(--dl-color-text-muted);
  }
  .body {
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: 4px;
    padding: 12px 14px 14px;
    min-width: 0;
  }
  .site-name {
    font-family: var(--dl-font-display);
    font-stretch: var(--dl-h3-wdth);
    font-size: var(--dl-text-body);
    font-weight: 600;
  }
  .site-meta,
  .site-foot {
    display: flex;
    flex-wrap: wrap;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .site-meta > *,
  .site-foot > * {
    white-space: nowrap;
  }
  /* The separator ends the item before it, so a wrapped line never starts with one. */
  .site-meta > *:not(:last-child)::after,
  .site-foot > *:has(+ :not(.drawn-note))::after {
    content: '·' / '';
    margin: 0 0.5em;
    font-style: normal;
  }
  .type {
    text-transform: capitalize;
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
  }
  .site-foot {
    margin-top: auto;
    padding-top: 6px;
  }
  .drawn-note {
    font-style: italic;
    margin-left: auto;
  }
  @media (max-width: 699px) {
    .site {
      flex-direction: row;
    }
    .thumb {
      flex: none;
      width: 96px;
      height: auto;
      min-height: 96px;
      padding: 6px;
      border-bottom: 0;
      border-right: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    }
    .body {
      padding: 10px 12px;
    }
    .site-meta,
    .site-foot {
      row-gap: 0;
    }
  }
  .page > :global(.owner-bar) {
    margin: 0 0 28px;
  }
</style>
