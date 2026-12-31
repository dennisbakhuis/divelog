<script lang="ts">
  import type { PublicDataFor } from '../public';
  import DiveTable from '#lib/components/dive/DiveTable.svelte';
  import WorldMap from '#lib/components/dive/WorldMap.svelte';
  import DetailTop from '#lib/components/dive/DetailTop.svelte';
  import {
    flagEmoji,
    formatDate,
    formatDateRange,
    formatDepth,
    formatHours,
    formatTemp,
    pluralize,
  } from '#lib/core/dive/format.js';
  import { sitesTogether } from '#lib/core/dive/people.js';
  import { barHeights } from '#lib/core/dive/stats-view.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import Cartouche from '#lib/components/dive/Cartouche.svelte';

  const { urls } = getDivelog();

  let { data }: { data: PublicDataFor<'person'> } = $props();
  const person = $derived(data.person);
  const stats = $derived(person.stats);
  const thisYear = new Date().getFullYear();
  const yearHeights = $derived(barHeights(data.years, (y) => y.dives));
  // A visitor sees the name and the dives; the rest of the page is for the owner.
  const topSites = $derived(data.owner ? sitesTogether(data.dives) : []);
  const siteWidths = $derived(barHeights(topSites, (s) => s.dives));

  function initials(name: string): string {
    return name
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }
</script>

<section class="person dl-container dl-detail">
  <DetailTop
    back={{ href: urls.people(), label: 'Dive buddies' }}
    label="Buddy navigation"
    owner={data.owner
      ? {
          edit: { label: 'Edit person', href: data.editHref },
          actions: [
            {
              label: `+ Log a dive with ${person.name}`,
              href: urls.admin.newDive({ person: person.private?.id ?? person.slug }),
            },
          ],
        }
      : null}
  />
  <header class="head">
    <span class="avatar">
      {#if person.avatar_url}
        <img src={person.avatar_url} alt="" width="96" height="96" />
      {:else}
        {initials(person.name)}
      {/if}
    </span>
    <div>
      <h1>{person.name}</h1>
      {#if data.owner && stats.first_dive}
        <p class="where">
          Since {formatDate(stats.first_dive)}{stats.last_dive
            ? ` · last dive ${formatDate(stats.last_dive)}`
            : ''}
        </p>
      {/if}
    </div>
  </header>

  {#if data.owner}
    <div class="stats">
      <Cartouche min={140} label="Dives together in numbers">
        <div>
          <dt>Dives together</dt>
          <dd class="num">{stats.dives}</dd>
        </div>
        <div>
          <dt>Time underwater</dt>
          <dd class="num">{formatHours(stats.minutes)}</dd>
        </div>
        <div>
          <dt>Deepest together</dt>
          <dd class="num">{formatDepth(stats.max_depth_m)}</dd>
        </div>
        <div>
          <dt>Longest dive</dt>
          <dd class="num">{Math.round(stats.longest_min)} min</dd>
        </div>
        <div>
          <dt>Coldest</dt>
          <dd class="num">{formatTemp(stats.coldest_c)}</dd>
        </div>
        <div>
          <dt>Countries · sites</dt>
          <dd class="num">{stats.countries} · {stats.sites}</dd>
        </div>
      </Cartouche>
    </div>
  {/if}

  {#if person.private}
    <section class="private">
      <h2>Only you see this</h2>
      <Cartouche size="sm" min={190} label="Private details">
        <div>
          <dt>Full name</dt>
          <dd>{person.private.first_name} {person.private.last_name ?? ''}</dd>
        </div>
        {#if person.private.alias}<div>
            <dt>Alias</dt>
            <dd>{person.private.alias}</dd>
          </div>{/if}
        {#if person.private.aliases.length}<div>
            <dt>Former / other names</dt>
            <dd>{person.private.aliases.join(', ')}</dd>
          </div>{/if}
        {#if person.private.email}<div>
            <dt>E-mail</dt>
            <dd><a href="mailto:{person.private.email}">{person.private.email}</a></dd>
          </div>{/if}
        <div>
          <dt>Shown as</dt>
          <dd>{person.private.display}</dd>
        </div>
        {#if person.private.notes}<div class="wide">
            <dt>Notes</dt>
            <dd>{person.private.notes}</dd>
          </div>{/if}
      </Cartouche>
    </section>
  {/if}

  {#if data.owner && person.bio_md}
    <section class="block prose-block">
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by the backend -->
      <div class="dl-prose">{@html person.bio_html}</div>
    </section>
  {/if}

  {#if data.owner && data.map.dots.length}
    <section class="block">
      <h2>Where we dived</h2>
      <WorldMap map={data.map} compact />
    </section>
  {/if}

  {#if data.owner && (topSites.length || data.countries.length)}
    <div class="together">
      {#if topSites.length}
        <section class="block">
          <h2>Sites we dived together</h2>
          <ul class="hbars dl-card">
            {#each topSites as site, i (site.slug)}
              <li>
                <a class="hbar-row" href={urls.site(site.slug)}>
                  <span class="name">{flagEmoji(site.country_code)} {site.name}</span>
                  <span class="hbar-track">
                    <span class="hbar" style="width: {siteWidths[i]}%"></span>
                  </span>
                  <span class="hbar-value num">{site.dives}</span>
                </a>
              </li>
            {/each}
          </ul>
          {#if stats.sites > topSites.length}
            <p class="more num">
              and {pluralize(stats.sites - topSites.length, 'other site')}
            </p>
          {/if}
        </section>
      {/if}
      {#if data.countries.length}
        <section class="block">
          <h2>Countries together</h2>
          <div class="flags">
            {#each data.countries as country (country.country_code)}
              <a
                class="flag-chip"
                href={urls.filter({ country: country.country_code, with: person.slug })}
              >
                <span class="flag" aria-hidden="true">{flagEmoji(country.country_code)}</span>
                {country.country_name}
                <span class="num faint">
                  {country.dives}<span class="dl-visually-hidden">
                    {country.dives === 1 ? 'dive' : 'dives'}
                  </span>
                </span>
              </a>
            {/each}
          </div>
        </section>
      {/if}
    </div>
  {/if}

  {#if data.owner && data.trips.length}
    <section class="block">
      <h2>Trips together</h2>
      <div class="flags">
        {#each data.trips as trip (trip.slug)}
          <a class="flag-chip" href={urls.trip(trip.slug)}>
            {trip.name}
            <span class="num faint">
              {trip.dives}<span class="dl-visually-hidden">
                {trip.dives === 1 ? 'dive' : 'dives'} together, {formatDateRange(
                  trip.start_date,
                  trip.end_date,
                )}
              </span>
            </span>
          </a>
        {/each}
      </div>
    </section>
  {/if}

  {#if data.owner && data.years.length > 1}
    <section class="block">
      <h2>By year</h2>
      <ul class="bars dl-card" style="--n: {data.years.length}">
        {#each data.years as year, i (year.year)}
          <li class="bar-col">
            <span class="bar-value num" aria-hidden="true">{year.dives}</span>
            <span
              class={['bar', { current: year.year === thisYear }]}
              style="height: {yearHeights[i]}%"
            ></span>
            <span class="bar-label num" aria-hidden="true">{String(year.year).slice(2)}</span>
            <span class="dl-visually-hidden">{year.year}: {pluralize(year.dives, 'dive')}</span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <section class="block">
    <h2>{pluralize(data.dives.length, 'dive')} with {person.name}</h2>
    <DiveTable dives={data.dives} />
  </section>
</section>

<style>
  .person {
    padding-top: 40px;
    padding-bottom: var(--dl-space-section);
  }
  .num {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-weight: 500;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
  }
  .head {
    display: flex;
    gap: 22px;
    align-items: center;
    margin-bottom: 28px;
  }
  .avatar {
    width: 96px;
    height: 96px;
    border-radius: var(--dl-radius);
    background: var(--dl-color-surface-2);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--dl-font-display);
    font-size: var(--dl-text-h3);
    font-weight: 600;
    color: var(--dl-color-text);
    overflow: hidden;
    flex: none;
  }
  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  h1 {
    font-size: var(--dl-text-h1);
    margin-bottom: 6px;
  }
  .where {
    margin: 0;
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
    font-size: var(--dl-text-lede);
    color: var(--dl-color-text-muted);
  }
  .stats {
    margin-bottom: 36px;
  }
  .private {
    border: var(--dl-rule-hair) dashed var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    padding: 16px;
    margin-bottom: 36px;
  }
  .private h2 {
    color: var(--dl-color-text);
    font-size: var(--dl-text-body);
    margin-bottom: 12px;
  }
  .block {
    margin-bottom: 44px;
  }
  .block h2 {
    font-size: var(--dl-text-h3);
    margin-bottom: 14px;
  }
  .prose-block {
    max-width: 68ch;
  }
  .together {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: 28px;
  }
  .hbars {
    list-style: none;
    margin: 0;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    background: var(--dl-color-bg-elevated);
  }
  .hbar-row {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) 32px;
    gap: 10px;
    align-items: center;
    padding: 3px 0;
    text-decoration: none;
    color: inherit;
  }
  .hbar-row:hover .name {
    color: var(--dl-color-link-hover);
  }
  .name {
    font-size: var(--dl-text-small);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hbar-track {
    height: 8px;
    border-radius: var(--dl-radius-sm);
    background: var(--dl-color-surface-2);
    overflow: hidden;
  }
  .hbar {
    display: block;
    height: 100%;
    border-radius: var(--dl-radius-sm);
    background: var(--dl-color-accent);
  }
  .hbar-value {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    text-align: right;
  }
  .more {
    margin: 8px 0 0;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .flags {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .flag-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 4px 12px;
    border-radius: var(--dl-radius);
    border: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    text-decoration: none;
    color: var(--dl-color-text);
    font-size: var(--dl-text-small);
  }
  .flag-chip:hover {
    border-color: var(--dl-color-link);
  }
  .flag {
    font-size: var(--dl-text-body);
    line-height: 1;
  }
  .faint {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  @media (max-width: 760px) {
    .together {
      grid-template-columns: 1fr;
    }
  }
  .bars {
    list-style: none;
    margin: 0;
    display: grid;
    grid-template-columns: repeat(var(--n), minmax(0, 1fr));
    gap: 6px;
    height: 150px;
    align-items: end;
    padding: 16px;
    background: var(--dl-color-bg-elevated);
  }
  .bar-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    height: 100%;
    gap: 4px;
  }
  .bar {
    width: 100%;
    max-width: 32px;
    min-height: 2px;
    border-radius: var(--dl-radius-sm) var(--dl-radius-sm) 0 0;
    background: var(--dl-color-accent);
  }
  .bar.current {
    background: var(--dl-color-accent2);
  }
  .bar-value {
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
  .bar-label {
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
</style>
