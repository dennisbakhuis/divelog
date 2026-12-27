<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import type { PublicDataFor } from '../public';
  import { flagEmoji, formatDateRange, formatDepth, pluralize } from '#lib/core/dive/format.js';
  import type { TripSummary } from '#lib/core/dive/types.js';
  import { reveal } from '#lib/components/anim/reveal.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import OwnerBar from '#lib/components/shell/OwnerBar.svelte';

  const { urls } = getDivelog();

  let { data }: { data: PublicDataFor<'trips'> } = $props();

  const years = $derived.by(() => {
    const groups: { year: number; trips: TripSummary[] }[] = [];
    for (const trip of data.trips) {
      const year = Number(trip.start_date.slice(0, 4));
      const last = groups[groups.length - 1];
      if (last && last.year === year) last.trips.push(trip);
      else groups.push({ year, trips: [trip] });
    }
    return groups;
  });
  const diveCount = $derived(data.trips.reduce((n, t) => n + t.stats.dives, 0));
  const countries = $derived(
    new Set(data.trips.flatMap((t) => t.countries.map((c) => c.country_code))).size,
  );
</script>

<section class="page dl-container">
  <h1>{pluralize(data.trips.length, 'trip')} in {pluralize(countries, 'country', 'countries')}</h1>
  <p class="lede">
    Every run of dives abroad, a few days apart at most: {pluralize(diveCount, 'dive')} in all. Each trip
    has a map of its sites, the numbers, who came along and the dives day by day.
  </p>
  {#if data.owner}
    <OwnerBar
      edit={{ label: 'Edit trips', href: data.editHref }}
      actions={[{ label: '+ New dive', href: urls.admin.newDive() }]}
    />
  {/if}

  {#if data.trips.length === 0}
    <p class="empty">No trips yet.</p>
  {/if}

  {#each years as group (group.year)}
    <section class="year" {@attach fromAction(reveal, () => ({ stagger: 30 }))}>
      <h2 data-reveal class="dl-num">{group.year}</h2>
      <ul class="trips">
        {#each group.trips as trip (trip.slug)}
          <li data-reveal>
            <a class="trip" href={urls.trip(trip.slug)}>
              <span class="when num">
                {formatDateRange(trip.start_date, trip.end_date)}
                <span class="days">{pluralize(trip.days, 'day')}</span>
              </span>
              <span class="body">
                <span class="trip-name">{trip.name}</span>
                <span class="trip-meta">
                  {trip.countries
                    .map((c) => `${flagEmoji(c.country_code)} ${c.country_name}`)
                    .join(', ')}
                </span>
                <span class="trip-foot">
                  <span class="num">{pluralize(trip.stats.dives, 'dive')}</span>
                  <span class="num">{pluralize(trip.stats.sites, 'site')}</span>
                  {#if trip.stats.max_depth_m}<span class="num">
                      max {formatDepth(trip.stats.max_depth_m)}
                    </span>{/if}
                </span>
              </span>
              <span class="dots" aria-hidden="true">
                {#each [...Array(Math.min(trip.stats.sites, 12)).keys()] as i (i)}<span class="dot"
                  ></span>{/each}
              </span>
              {#if trip.cover_url}
                <img
                  class="cover"
                  src={trip.cover_url}
                  alt=""
                  loading="lazy"
                  width="168"
                  height="124"
                />
              {/if}
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/each}

  <p class="cross">
    <a href={urls.sites()}>All dive sites →</a>
    <a href={urls.people()}>Dive buddies →</a>
  </p>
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
    margin-bottom: 36px;
  }
  .empty {
    color: var(--dl-color-text-muted);
  }
  .num {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
  }
  .year {
    display: grid;
    grid-template-columns: 96px 1fr;
    gap: 0 24px;
    margin-bottom: 40px;
    padding-top: 12px;
    border-top: var(--dl-rule-ink) solid var(--dl-color-text);
  }
  .year h2 {
    font-size: var(--dl-text-h3);
    margin: 0;
  }
  .trips {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .trips li + li {
    border-top: var(--dl-rule-hair) solid var(--dl-color-border-strong);
  }
  .trip {
    display: grid;
    grid-template-columns: 150px minmax(0, 1fr) auto auto;
    gap: 4px 20px;
    align-items: center;
    padding: 14px 8px;
    text-decoration: none;
    color: inherit;
  }
  .trip:hover {
    background: var(--dl-color-surface);
  }
  .trip:hover .trip-name {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .when {
    display: flex;
    flex-direction: column;
    font-size: var(--dl-text-small);
    color: var(--dl-color-text);
  }
  .days {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .trip-name {
    font-family: var(--dl-font-display);
    font-stretch: var(--dl-h3-wdth);
    font-size: var(--dl-text-body);
    font-weight: 600;
  }
  .trip-meta {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .trip-foot {
    display: flex;
    flex-wrap: wrap;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .trip-foot > * {
    white-space: nowrap;
  }
  .trip-foot > * + *::before {
    content: '·';
    margin: 0 0.5em;
    font-style: normal;
  }
  .dots {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    justify-content: flex-end;
    max-width: 90px;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--dl-color-accent);
  }
  .cover {
    width: 84px;
    height: 62px;
    object-fit: cover;
    border-radius: var(--dl-radius-sm);
    border: var(--dl-rule-hair) solid var(--dl-color-border-strong);
  }
  .cross {
    display: flex;
    gap: 20px;
    flex-wrap: wrap;
    font-size: var(--dl-text-small);
  }
  .cross a {
    color: var(--dl-color-link);
  }
  .page > :global(.owner-bar) {
    margin: 0 0 28px;
  }
  @media (max-width: 720px) {
    .year {
      grid-template-columns: 1fr;
    }
    .year h2 {
      margin-bottom: 4px;
    }
    .trip {
      grid-template-columns: 1fr;
      gap: 6px;
    }
    .dots {
      justify-content: flex-start;
      max-width: none;
    }
    .cover {
      width: 100%;
      height: auto;
      aspect-ratio: 4 / 3;
      max-height: 160px;
    }
  }
</style>
