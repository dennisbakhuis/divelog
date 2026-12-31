<script lang="ts">
  import type { PublicDataFor } from '../public';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { flagEmoji, formatHours, pluralize } from '#lib/core/dive/format.js';
  import {
    countryFacet,
    countryLabel,
    filterByCountry,
    isPeopleSort,
    sortPeople,
    type PeopleSort,
  } from '#lib/core/dive/people.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { copyFor } from '#lib/core/dive/config.js';
  import OwnerBar from '#lib/components/shell/OwnerBar.svelte';

  const { urls, config } = getDivelog();
  const copy = copyFor(config);

  let { data }: { data: PublicDataFor<'people'> } = $props();

  const initialSort = page.url.searchParams.get('sort');
  let sort = $state<PeopleSort>(isPeopleSort(initialSort) ? initialSort : 'dives');
  let country = $state(page.url.searchParams.get('country') ?? '');

  const countries = $derived(countryFacet(data.people));
  const shown = $derived(sortPeople(filterByCountry(data.people, country || null), sort));

  function sync() {
    const url = new URL(page.url.href);

    if (sort === 'dives') url.searchParams.delete('sort');
    else url.searchParams.set('sort', sort);
    if (country) url.searchParams.set('country', country);
    else url.searchParams.delete('country');

    void goto(url, { shallow: true, replace: true });
  }

  const year = (date: string | null | undefined) => date?.slice(0, 4) ?? '';

  function sortBy(mode: PeopleSort) {
    sort = mode;
    sync();
  }
</script>

<section class="page dl-container">
  <h1>{copy.peopleTitle}</h1>
  <p class="lede">{copy.peopleLede}</p>
  {#if data.owner}
    <OwnerBar
      edit={{ label: 'Edit people', href: data.editHref }}
      actions={[{ label: '+ New dive', href: urls.admin.newDive() }]}
    />
  {/if}

  <div class="toolbar">
    <select
      class={['dl-select', { active: country !== '' }]}
      bind:value={country}
      onchange={sync}
      aria-label="Dived together in"
    >
      <option value="">All countries</option>
      {#each countries as c (c.code)}
        <option value={c.code}>{flagEmoji(c.code)} {countryLabel(c.code)} ({c.people})</option>
      {/each}
    </select>
    <span class="count num">
      {pluralize(shown.length, 'person', 'people')}{country ? ` in ${countryLabel(country)}` : ''}
    </span>
  </div>

  {#snippet sortHead(mode: PeopleSort, label: string, hint: string)}
    {const arrow = $derived(sort === mode ? (mode === 'name' ? '↑' : '↓') : '')}
    <button
      type="button"
      class={{ active: sort === mode }}
      title={hint}
      onclick={() => sortBy(mode)}
    >
      {#if mode === 'name'}
        {label}<span class="arrow" aria-hidden="true">{arrow}</span>
      {:else}
        <span class="arrow" aria-hidden="true">{arrow}</span>{label}
      {/if}
    </button>
  {/snippet}

  <table class="people">
    <caption class="dl-visually-hidden">
      Dive buddies with the dives together; the column headings Name, Dives and Last sort the list
    </caption>
    <thead>
      <tr>
        <th scope="col" class="name" aria-sort={sort === 'name' ? 'ascending' : 'none'}>
          {@render sortHead('name', 'Name', 'Sort by name')}
        </th>
        <th scope="col" class="n" aria-sort={sort === 'dives' ? 'descending' : 'none'}>
          {@render sortHead('dives', 'Dives', 'Sort by number of dives')}
        </th>
        <th scope="col" class="n wide">Time</th>
        <th scope="col" class="n wide">Countries</th>
        <th scope="col" class="n">First</th>
        <th scope="col" class="n" aria-sort={sort === 'recent' ? 'descending' : 'none'}>
          {@render sortHead('recent', 'Last', 'Sort by last dive')}
        </th>
      </tr>
    </thead>
    <tbody>
      {#each shown as person (person.slug)}
        <tr>
          <th scope="row" class="name"><a href={urls.person(person.slug)}>{person.name}</a></th>
          <td class="n num">{person.stats.dives}</td>
          <td class="n num wide">{formatHours(person.stats.minutes)}</td>
          <td class="n num wide">{person.stats.countries}</td>
          <td class="n num">{year(person.stats.first_dive)}</td>
          <td class="n num">{year(person.stats.last_dive)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</section>

<style>
  .page {
    padding-top: 56px;
    padding-bottom: var(--dl-space-section);
  }
  h1 {
    font-size: var(--dl-text-h1);
  }
  .num {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-weight: 500;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
  }
  .lede {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-lede);
    line-height: 1.4;
    max-width: 56ch;
    margin-bottom: 36px;
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-bottom: 16px;
    max-width: 760px;
  }
  .toolbar select {
    font: inherit;
    font-size: var(--dl-text-small);
    min-height: 40px;
    color: var(--dl-color-text);
    background: var(--dl-color-bg-elevated);
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    padding: 8px 12px;
  }
  .toolbar select.active {
    border-color: var(--dl-color-link);
  }
  .count {
    margin-left: auto;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-small);
  }
  .people {
    width: 100%;
    max-width: 760px;
    border-collapse: collapse;
    font-size: var(--dl-text-small);
  }
  .people th,
  .people td {
    padding: 0 12px 0 0;
    text-align: left;
    font-weight: 400;
    border-bottom: var(--dl-rule-hair) solid var(--dl-color-border);
  }
  .people th:last-child,
  .people td:last-child {
    padding-right: 0;
  }
  .people thead th {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    border-bottom-color: var(--dl-color-border-strong);
    white-space: nowrap;
    vertical-align: middle;
    padding-bottom: 2px;
  }
  .people .n {
    text-align: right;
    white-space: nowrap;
  }
  .people td {
    color: var(--dl-color-text-muted);
  }
  .people thead button {
    font: inherit;
    color: inherit;
    background: none;
    border: none;
    padding: 6px 0;
    min-height: 32px;
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--dl-color-border-control);
    text-underline-offset: 4px;
  }
  .people thead button:hover,
  .people thead button.active {
    color: var(--dl-color-text);
  }
  .people thead button.active {
    font-weight: 600;
  }
  .people thead button:focus-visible {
    outline: var(--dl-focus-ring);
    outline-offset: var(--dl-focus-offset);
  }
  .arrow {
    display: inline-block;
    width: 1em;
    text-align: center;
  }
  .people .name a {
    display: block;
    padding: 9px 0;
    color: var(--dl-color-text);
    text-decoration: none;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .people .name a:hover {
    color: var(--dl-color-link-hover);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .people tbody tr:hover td {
    color: var(--dl-color-text);
  }
  @media (max-width: 560px) {
    .people .wide {
      display: none;
    }
    .people .name a {
      padding: 12px 0;
    }
    .people thead button {
      min-height: 44px;
    }
  }
  .page > :global(.owner-bar) {
    margin: 0 0 28px;
  }
</style>
