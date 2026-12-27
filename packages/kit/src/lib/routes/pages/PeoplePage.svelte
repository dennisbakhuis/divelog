<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import type { PublicDataFor } from '../public';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { flagEmoji, formatHours, pluralize } from '#lib/core/dive/format.js';
  import {
    countryFacet,
    countryLabel,
    filterByCountry,
    isPeopleSort,
    PEOPLE_SORTS,
    sortPeople,
    type PeopleSort,
  } from '#lib/core/dive/people.js';
  import { reveal } from '#lib/components/anim/reveal.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { copyFor } from '#lib/core/dive/config.js';
  import OwnerBar from '#lib/components/shell/OwnerBar.svelte';
  import { staggerFor } from '#lib/components/dive/stagger.js';

  const { urls, config } = getDivelog();
  const copy = copyFor(config);

  let { data }: { data: PublicDataFor<'people'> } = $props();

  const initialSort = page.url.searchParams.get('sort');
  let sort = $state<PeopleSort>(isPeopleSort(initialSort) ? initialSort : 'dives');
  let country = $state(page.url.searchParams.get('country') ?? '');

  const revealStagger = $derived(staggerFor(data.people.length));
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

  function initials(name: string): string {
    return name
      .split(/\s+/)
      .map((p) => p[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }
</script>

<section class="page dl-container">
  <h1>{data.people.length} people, one log</h1>
  <p class="lede">{copy.peopleLede}</p>
  {#if data.owner}
    <OwnerBar
      edit={{ label: 'Edit people', href: data.editHref }}
      actions={[{ label: '+ New dive', href: urls.admin.newDive() }]}
    />
  {/if}

  <div class="toolbar">
    <div class="sorts" role="group" aria-label="Sort people">
      {#each PEOPLE_SORTS as option (option.mode)}
        <button
          type="button"
          class={{ active: sort === option.mode }}
          aria-pressed={sort === option.mode}
          onclick={() => {
            sort = option.mode;
            sync();
          }}
        >
          {option.label}
        </button>
      {/each}
    </div>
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

  <ul class="people" {@attach fromAction(reveal, () => ({ stagger: revealStagger }))}>
    {#each shown as person (person.slug)}
      <li data-reveal>
        <a class="person dl-card" href={urls.person(person.slug)}>
          <span class={['avatar', { 'has-image': person.avatar_url }]}>
            {#if person.avatar_url}
              <img src={person.avatar_url} alt="" width="56" height="56" loading="lazy" />
            {:else}
              {initials(person.name)}
            {/if}
          </span>
          <span class="body">
            <span class="name">{person.name}</span>
            <span class="meta num">
              {pluralize(person.stats.dives, 'dive')} · {formatHours(person.stats.minutes)}
            </span>
            <span class="meta faint num">
              {#if person.stats.first_dive}
                {const first = $derived(person.stats.first_dive.slice(0, 4))}
                {const last = $derived(person.stats.last_dive?.slice(0, 4))}
                {sort === 'recent' && last && last !== first
                  ? `${first}–${last}`
                  : `since ${first}`}
              {/if}
            </span>
            <span class="meta faint num">
              {pluralize(person.stats.countries, 'country', 'countries')}
            </span>
          </span>
        </a>
      </li>
    {/each}
  </ul>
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
    margin-bottom: 24px;
  }
  .sorts {
    display: inline-flex;
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    overflow: hidden;
  }
  .sorts button {
    font: inherit;
    font-size: var(--dl-text-small);
    min-height: 40px;
    padding: 8px 14px;
    background: var(--dl-color-bg-elevated);
    color: var(--dl-color-text-muted);
    border: none;
    cursor: pointer;
  }
  .sorts button + button {
    border-left: var(--dl-rule-hair) solid var(--dl-color-border-control);
  }
  .sorts button.active {
    background: var(--dl-color-surface-2);
    color: var(--dl-color-text);
    font-weight: 600;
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
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  }
  .people > li {
    display: flex;
  }
  .person {
    flex: 1;
    display: grid;
    grid-template-columns: 56px 1fr;
    gap: 14px;
    align-items: center;
    padding: 14px;
    text-decoration: none;
    color: inherit;
  }
  .person:hover {
    border-color: var(--dl-color-link);
  }
  .avatar {
    width: 56px;
    height: 56px;
    border-radius: var(--dl-radius);
    background: var(--dl-color-surface-2);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--dl-font-display);
    font-weight: 600;
    color: var(--dl-color-text);
    overflow: hidden;
  }
  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .name {
    font-family: var(--dl-font-display);
    font-size: var(--dl-text-body);
    font-weight: 600;
  }
  .meta {
    font-size: var(--dl-text-label);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--dl-color-text-muted);
  }
  .page > :global(.owner-bar) {
    margin: 0 0 28px;
  }
</style>
