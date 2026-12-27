<script lang="ts">
  import type { PublicDataFor } from '../public';
  import DiveTable from '#lib/components/dive/DiveTable.svelte';
  import WorldMap from '#lib/components/dive/WorldMap.svelte';
  import DiveGlobe from '#lib/components/dive/DiveGlobe.svelte';
  import { boundsOf } from '#lib/core/map/globe.js';
  import DetailTop from '#lib/components/dive/DetailTop.svelte';
  import {
    flagEmoji,
    formatDateRange,
    formatDepth,
    formatHours,
    pluralize,
  } from '#lib/core/dive/format.js';
  import { listScale } from '#lib/core/dive/list-view.js';
  import Cartouche from '#lib/components/dive/Cartouche.svelte';
  import { getDivelog } from '#lib/core/dive/context.js';

  const { urls } = getDivelog();

  let { data }: { data: PublicDataFor<'trip'> } = $props();
  const trip = $derived(data.trip);
  const stats = $derived(trip.stats);
  const scale = $derived(listScale(data.dives));
  const divingDays = $derived(new Set(data.dives.map((d) => d.date)).size);
  const fit = $derived(boundsOf(data.map_sites));
</script>

<section class="trip dl-container dl-detail">
  <DetailTop
    back={{ href: urls.trips(), label: 'Dive trips' }}
    label="Trip navigation"
    owner={data.owner
      ? {
          edit: { label: 'Edit trip', href: data.editHref },
          actions: [
            {
              label: '+ Log a dive on this trip',
              href: urls.admin.newDive({ trip: trip.slug }),
            },
          ],
        }
      : null}
  />
  <h1>{trip.name}</h1>
  <p class="where">
    {trip.countries.map((c) => `${flagEmoji(c.country_code)} ${c.country_name}`).join(', ')} · {formatDateRange(
      trip.start_date,
      trip.end_date,
    )} · {pluralize(trip.days, 'day')}{#each trip.regions as region (region.id)}
      <span class="sep">·</span>
      <a href={urls.region(region.id)}>{region.name}</a>{/each}
  </p>

  <div class="band">
    <Cartouche min={130} label="{trip.name} in numbers">
      <div>
        <dt>Dives</dt>
        <dd class="num">{stats.dives}</dd>
      </div>
      <div>
        <dt>Diving days</dt>
        <dd class="num">{divingDays}</dd>
      </div>
      <div>
        <dt>Sites</dt>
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
    </Cartouche>
  </div>

  {#if data.map && data.map.dots.length}
    <div class="trip-map">
      <DiveGlobe sites={data.map_sites} countries={trip.countries} dives={data.dives} {fit}>
        <WorldMap
          map={data.map}
          compact
          label="Map of {pluralize(data.map.dots.length, 'dive site')} of {trip.name}"
        />
      </DiveGlobe>
    </div>
  {/if}

  {#if trip.description_md}
    <div class="prose-block">
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by the backend -->
      <div class="dl-prose">{@html trip.description_html}</div>
    </div>
  {/if}

  {#if trip.buddies.length}
    <section class="block">
      <h2>With</h2>
      <div class="chips">
        {#each trip.buddies as buddy (buddy.slug)}
          <a class="chip" href={urls.person(buddy.slug)}>
            {buddy.name} <span class="faint num">{buddy.dives}</span>
          </a>
        {/each}
      </div>
    </section>
  {/if}

  <section class="block">
    <h2>Day by day</h2>
    <DiveTable
      dives={data.dives}
      groupBy="day"
      tripStart={trip.start_date}
      {scale}
      pageSize={200}
    />
  </section>
</section>

<style>
  .trip {
    padding-top: 40px;
    padding-bottom: var(--dl-space-section);
  }
  .num {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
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
  .where a {
    color: var(--dl-color-text);
    text-decoration: underline;
    text-decoration-color: var(--dl-color-border-strong);
    text-underline-offset: 3px;
  }
  .where a:hover {
    color: var(--dl-color-link-hover);
  }
  .band {
    margin: 0 0 20px;
  }
  .trip-map {
    margin-bottom: 28px;
  }
  .prose-block {
    max-width: 72ch;
    margin-bottom: 28px;
  }
  .block {
    margin-top: 32px;
  }
  .block h2 {
    font-size: var(--dl-text-h3);
    margin-bottom: 12px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .chip {
    display: inline-flex;
    gap: 8px;
    align-items: baseline;
    min-height: 36px;
    align-items: center;
    padding: 4px 12px;
    border-radius: var(--dl-radius);
    border: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    background: var(--dl-color-surface);
    text-decoration: none;
    color: var(--dl-color-text);
    font-size: var(--dl-text-small);
  }
  .chip:hover {
    border-color: var(--dl-color-link);
  }
  .faint {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
</style>
