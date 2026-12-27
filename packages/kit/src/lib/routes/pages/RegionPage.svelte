<script lang="ts">
  import type { PublicDataFor } from '../public';
  import DetailTop from '#lib/components/dive/DetailTop.svelte';
  import WorldMap from '#lib/components/dive/WorldMap.svelte';
  import { flagEmoji, formatDepth, formatHours, pluralize } from '#lib/core/dive/format.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { notDived } from '#lib/core/dive/sites-filter.js';
  import NotDivedBadge from '#lib/components/dive/NotDivedBadge.svelte';
  import Cartouche from '#lib/components/dive/Cartouche.svelte';

  const { urls } = getDivelog();

  let { data }: { data: PublicDataFor<'region'> } = $props();
  const region = $derived(data.region);
  const stats = $derived(region.stats);
</script>

<section class="region dl-container dl-detail">
  <DetailTop
    back={{ href: urls.sites(), label: 'Dive sites' }}
    label="Region navigation"
    owner={data.owner
      ? {
          edit: { label: 'Edit region', href: data.editHref },
          actions: [{ label: '+ New dive', href: urls.admin.newDive() }],
        }
      : null}
  />
  <h1>{region.name}</h1>
  <p class="where">
    {flagEmoji(region.country_code)}
    {region.country ?? ''} · {pluralize(region.sites.length, 'site')} · {pluralize(
      region.dives,
      'dive',
    )}{region.waters.length ? ` · ${region.waters.join(', ')}` : ''}
  </p>

  {#if stats && stats.dives}
    <div class="band">
      <Cartouche min={140} label="{region.name} in numbers">
        <div>
          <dt>Dives</dt>
          <dd class="num">{stats.dives}</dd>
        </div>
        <div>
          <dt>Sites dived</dt>
          <dd class="num">{stats.sites}</dd>
        </div>
        <div>
          <dt>Time underwater</dt>
          <dd class="num">{formatHours(stats.minutes)}</dd>
        </div>
        <div>
          <dt>Deepest</dt>
          <dd class="num">{formatDepth(stats.max_depth_m)}</dd>
        </div>
        {#if stats.first_year}
          <div>
            <dt>First · last</dt>
            <dd class="num">
              {stats.first_year}{stats.last_year && stats.last_year !== stats.first_year
                ? ` · ${stats.last_year}`
                : ''}
            </dd>
          </div>
        {/if}
        {#if stats.top_site}
          <div class="top-site">
            <dt>Most dived</dt>
            <dd class="top">
              <a href={urls.site(stats.top_site.slug)}>{stats.top_site.name}</a>
              <span class="faint num">{pluralize(stats.top_site.dives, 'dive')}</span>
            </dd>
          </div>
        {/if}
      </Cartouche>
    </div>
  {/if}

  {#if data.map && data.map.dots.length}
    <div class="region-map">
      <WorldMap
        map={data.map}
        compact
        label="Map of {pluralize(data.map.dots.length, 'dive site')} in {region.name}"
      />
    </div>
  {/if}

  <div class="grid">
    <div class="prose-block">
      {#if region.body_html}
        <!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by the backend -->
        <div class="dl-prose">{@html region.body_html}</div>
      {/if}
    </div>
    <aside>
      <h2>Sites</h2>
      <ul class="sites">
        {#each region.sites as site (site.slug)}
          <li class={{ undived: notDived(site) }}>
            <span class="name">
              <a href={urls.site(site.slug)}>{site.name}</a>
              {#if notDived(site)}<NotDivedBadge />{/if}
            </span>
            <span class="muted">{site.site_type}{site.area ? ` · ${site.area}` : ''}</span>
          </li>
        {/each}
      </ul>
      <a class="dl-btn dl-btn-ghost dl-btn-sm" href={urls.filter({ region: region.id })}>
        All dives here →
      </a>
    </aside>
  </div>
</section>

<style>
  .region {
    padding-top: 40px;
    padding-bottom: var(--dl-space-section);
  }
  h1 {
    font-size: var(--dl-text-h1);
    margin-bottom: 6px;
  }
  .where {
    margin: 0 0 28px;
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
    font-size: var(--dl-text-lede);
    color: var(--dl-color-text-muted);
  }
  .band {
    margin: 0 0 20px;
  }
  .band .top-site {
    grid-column: span 2;
  }
  .band dd.top {
    font-size: var(--dl-text-body);
    display: flex;
    flex-direction: column;
  }
  .band dd.top a {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-size: 1.375rem;
    font-weight: 500;
    text-decoration: none;
  }
  .band dd.top a:hover {
    color: var(--dl-color-link-hover);
  }
  .faint {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
    font-weight: 400;
  }
  .num {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
  }
  .region-map {
    margin-bottom: 36px;
  }
  .grid {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(240px, 1fr);
    gap: 40px;
    align-items: start;
  }
  .prose-block {
    max-width: 72ch;
  }
  aside h2 {
    font-size: var(--dl-text-h3);
    margin-bottom: 10px;
  }
  .sites {
    list-style: none;
    padding: 0;
    margin: 0 0 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .sites li {
    display: flex;
    flex-direction: column;
  }
  .sites a {
    text-decoration: none;
    color: var(--dl-color-text);
    font-weight: 500;
  }
  .sites a:hover {
    color: var(--dl-color-link-hover);
  }
  .name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .undived a {
    color: var(--dl-color-text-muted);
  }
  .muted {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
    text-transform: capitalize;
  }
  @media (max-width: 800px) {
    .grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
