<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import type { PublicDataFor } from '../public';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import StatsBand from '#lib/components/dive/StatsBand.svelte';
  import WorldMap from '#lib/components/dive/WorldMap.svelte';
  import DiveGlobe from '#lib/components/dive/DiveGlobe.svelte';
  import Charts from '#lib/components/dive/Charts.svelte';
  import DiveTimeline from '#lib/components/dive/DiveTimeline.svelte';
  import DiveFilters from '#lib/components/dive/DiveFilters.svelte';
  import DiveSort from '#lib/components/dive/DiveSort.svelte';
  import DiveTable from '#lib/components/dive/DiveTable.svelte';
  import {
    applyFilter,
    filterFromParams,
    filterToParams,
    hitsOf,
    type DiveFilter,
  } from '#lib/core/dive/filter.js';
  import { listScale, yearsOf } from '#lib/core/dive/list-view.js';
  import { reveal } from '#lib/components/anim/reveal.js';
  import type { GlobeView } from '#lib/core/map/globe.js';
  import type { Snapshot } from '@sveltejs/kit';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { copyFor } from '#lib/core/dive/config.js';
  import Glossary from '#lib/components/dive/Glossary.svelte';
  import OwnerBar from '#lib/components/shell/OwnerBar.svelte';

  const { urls, config, logIntro } = getDivelog();
  const copy = copyFor(config);

  let { data }: { data: PublicDataFor<'log'> } = $props();

  // Where the globe was pointed survives a trip to a dive page and back.
  let globeView = $state<GlobeView | null>(null);
  export const snapshot: Snapshot<GlobeView | null> = {
    capture: () => globeView,
    restore: (saved) => (globeView = saved),
  };

  // The URL is the single source of truth for the filter, so any view is a link.
  const filter = $derived(filterFromParams(new URLSearchParams(page.url.search)));

  const filtered = $derived(applyFilter(data.envelope.dives, filter));
  const hits = $derived(filter.q ? hitsOf(filtered) : null);
  const visibleNumbers = $derived(new Set(filtered.map((d) => d.number)));
  const narrowed = $derived(filtered.length !== data.envelope.dives.length);
  const visibleSites = $derived(
    narrowed ? new Set(filtered.flatMap((d) => (d.site ? [d.site.slug] : []))) : null,
  );
  const scale = $derived(listScale(data.envelope.dives));
  const resultYears = $derived(yearsOf(filtered));

  let table: DiveTable | undefined = $state();

  async function jumpToYear(year: number) {
    const found = await table?.jumpToYear(year);
    if (!found) update({ ...filter, year });
  }

  /** Pins the log to a site from the map popup; an empty slug unpins it. */
  function selectSite(slug: string) {
    update({ ...filter, site: slug });
  }

  function update(next: DiveFilter) {
    const params = filterToParams(next);
    const query = params.toString();
    void goto(urls.log(query), {
      replace: true,
      reset: false,
    });
  }
</script>

{#snippet heading()}
  <h1>{copy.logTitle}</h1>
  <p class="lede">{copy.logLede}</p>
  <p class="words"><a href="#glossary">Dive words</a></p>
  {#if data.owner}
    <OwnerBar
      edit={{ label: 'Edit dives', href: data.editHref }}
      actions={[{ label: '+ New dive', href: urls.admin.newDive() }]}
    />
  {/if}
{/snippet}

<section class={['intro', 'dl-container', { beside: logIntro }]}>
  {#if logIntro}
    <div class="intro-text">{@render heading()}</div>
    <div class="intro-aside">{@render logIntro()}</div>
  {:else}
    {@render heading()}
  {/if}
</section>

<StatsBand stats={data.stats} />

<section class="dl-container charts-section" {@attach fromAction(reveal, () => undefined)}>
  <div data-reveal>
    <h2>Charts</h2>
  </div>
  <div data-reveal>
    <Charts dives={data.envelope.dives} selected={filtered} {filter} onChange={update} />
  </div>
</section>

<section class="dl-container explore-section" {@attach fromAction(reveal, () => undefined)}>
  <div data-reveal>
    <h2>Map and filters</h2>
  </div>
  <div data-reveal>
    <DiveGlobe
      sites={data.stats.map_sites}
      countries={data.stats.country_breakdown}
      dives={filtered}
      filtered={narrowed}
      activeSite={filter.site}
      size={filter.mapSize}
      colour={filter.mapColour}
      bind:view={globeView}
      onSelect={selectSite}
      onOptions={(patch) => update({ ...filter, ...patch })}
    >
      <WorldMap
        map={data.map}
        activeSite={filter.site}
        size={filter.mapSize}
        colour={filter.mapColour}
        highlight={visibleSites}
        compact
        onSelect={selectSite}
      />
    </DiveGlobe>
  </div>
  <div class="when" data-reveal>
    <DiveTimeline
      dives={data.envelope.dives}
      visible={visibleNumbers}
      from={filter.dateFrom}
      to={filter.dateTo}
      onRange={(range) => update({ ...filter, dateFrom: range.from, dateTo: range.to })}
    />
  </div>
  <div class="what" data-reveal>
    <DiveFilters envelope={data.envelope} {filter} onChange={update} count={filtered.length} />
  </div>
</section>

<section class="dl-container list-section" id="dives">
  <div class="list-head">
    <h2>
      {#if filtered.length === data.envelope.total}
        All {data.envelope.total} dives
      {:else}
        {filtered.length} of {data.envelope.total} dives
      {/if}
    </h2>
    <DiveSort
      {filter}
      onChange={update}
      years={filter.sort === 'date' ? resultYears : []}
      onJump={jumpToYear}
    />
  </div>
  {#if hits && (hits.sites.length || hits.people.length)}
    <div class="hits">
      {#each hits.sites.slice(0, 6) as hit (hit.slug)}
        <a class="hit" href={urls.site(hit.slug)}>
          {hit.name} <span class="dl-num">{hit.count}</span>
        </a>
      {/each}
      {#each hits.people.slice(0, 6) as hit (hit.slug)}
        <a class="hit person" href={urls.person(hit.slug)}>
          {hit.name} <span class="dl-num">{hit.count}</span>
        </a>
      {/each}
    </div>
  {/if}
  <DiveTable
    bind:this={table}
    dives={filtered}
    groupBy={filter.sort === 'date' ? 'month' : null}
    {scale}
  />
</section>

<div class="dl-container glossary-end">
  <Glossary />
</div>

<style>
  .intro {
    padding-top: 56px;
    padding-bottom: 40px;
  }
  .intro-aside {
    margin-top: 16px;
  }
  @media (min-width: 1024px) {
    .intro.beside {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 380px);
      gap: 48px;
      align-items: center;
    }
    .intro-aside {
      margin-top: 0;
    }
  }
  h1 {
    font-size: var(--dl-text-h1);
    max-width: 16ch;
  }
  .lede {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-lede);
    max-width: 56ch;
  }
  .glossary-end {
    padding-bottom: var(--dl-space-section);
  }
  .words {
    margin: var(--dl-space-3) 0 0;
    font-size: var(--dl-text-label);
  }
  .explore-section,
  .charts-section,
  .list-section {
    padding-top: var(--dl-space-section);
  }
  .when {
    margin-top: 28px;
  }
  .what {
    margin-top: 24px;
  }
  .list-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 24px;
    margin-bottom: 20px;
  }
  .list-head h2 {
    margin: 0;
  }
  .list-section {
    padding-bottom: var(--dl-space-section);
  }
  h2 {
    font-size: var(--dl-text-h2);
  }
  .hits {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0 0 16px;
  }
  .hit {
    display: inline-flex;
    gap: 6px;
    align-items: baseline;
    padding: 6px 12px;
    border-radius: var(--dl-radius);
    border: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    background: var(--dl-color-surface);
    text-decoration: none;
    color: var(--dl-color-text);
    font-size: var(--dl-text-small);
  }
  .hit:hover {
    border-color: var(--dl-color-link);
  }
  .hit.person {
    border-style: dashed;
  }
  .hit .dl-num {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
</style>
