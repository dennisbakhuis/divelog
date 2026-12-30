<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '../ui/Icon.svelte';
  import { tagLabel } from './tag-label';
  import type { DiveEnvelope } from '#lib/core/dive/types.js';
  import { announce } from '#lib/core/ui/announce.js';
  import {
    clearFilter,
    filterToParams,
    gasOptions,
    hitsOf,
    isFilterActive,
    toggleTag,
    type DiveFilter,
  } from '#lib/core/dive/filter.js';
  import { flagEmoji, formatDate } from '#lib/core/dive/format.js';
  import {
    DEPTH_BUCKETS,
    DURATION_BUCKETS,
    parseRange,
    rangeLabel,
    rangeValue,
    type Bucket,
  } from '#lib/core/dive/list-view.js';

  let {
    envelope,
    filter,
    onChange,
    count = null,
  }: {
    envelope: DiveEnvelope;
    filter: DiveFilter;
    onChange: (next: DiveFilter) => void;
    /** How many dives the filter keeps; announced to screen readers when the filter changes. */
    count?: number | null;
  } = $props();

  const ANNOUNCE_DELAY_MS = 500;
  let announced: string | null = null;
  let announceTimer: ReturnType<typeof setTimeout> | undefined;

  /** Speak the result count after a filter change; the first render stays silent. */
  $effect(() => {
    if (count === null) return;
    const total = envelope.total;
    const neutral = { ...filter, sort: 'date' as const, desc: true };
    const key = `${filterToParams({ ...neutral, mapSize: 'dives', mapColour: 'type' })}|${count}`;
    if (announced === null) {
      announced = key;
      return;
    }
    if (key === announced) return;
    announced = key;
    const text =
      count === total
        ? `Showing all ${total} dives`
        : `${count} of ${total} ${total === 1 ? 'dive' : 'dives'} match`;
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => announce(text), ANNOUNCE_DELAY_MS);
  });

  $effect(() => () => clearTimeout(announceTimer));

  let q = $derived(filter.q);
  let timer: ReturnType<typeof setTimeout> | undefined;

  function onSearch() {
    clearTimeout(timer);
    timer = setTimeout(() => onChange({ ...filter, q }), 220);
  }

  // What was typed before the page was ready came without an event.
  onMount(() => {
    if (q !== filter.q) onSearch();
    return () => clearTimeout(timer);
  });

  function regionLabel(id: string): string {
    return id.replace(/-/g, ' ');
  }

  const buddies = $derived(hitsOf(envelope.dives).people);
  const mixes = $derived(gasOptions(envelope.dives).filter((m) => m.value !== 'Air'));
  const siteName = $derived(
    filter.site
      ? (envelope.dives.find((d) => d.site?.slug === filter.site)?.site?.name ?? filter.site)
      : '',
  );

  const depthRange = $derived({ min: filter.minDepth, max: filter.maxDepth });
  const durationRange = $derived({ min: filter.minDuration, max: filter.maxDuration });

  /** The bucket options, plus the range from a hand-made URL when it matches none of them. */
  function rangeOptions(
    range: { min: number | null; max: number | null },
    buckets: Bucket[],
    unit: string,
  ) {
    const options = buckets.map((b) => ({ value: rangeValue(b), label: b.label }));
    const current = rangeValue(range);
    if (current && !options.some((o) => o.value === current)) {
      options.push({ value: current, label: rangeLabel(range, buckets, unit) });
    }
    return options;
  }

  const active = $derived(isFilterActive(filter));
</script>

<div class="filters">
  <div class="search-row">
    <label class="search">
      <span class="dl-visually-hidden">Search dives</span>
      <input
        class="dl-input"
        type="search"
        placeholder="Search anything: site, buddy, notes, cave line, gas…"
        bind:value={q}
        oninput={onSearch}
      />
    </label>
    {#if active}
      <button type="button" class="clear" onclick={() => onChange(clearFilter(filter))}>
        Clear all <Icon name="close" />
      </button>
    {/if}
  </div>

  <div class="fields">
    <label class={['field', { set: !!filter.country }]}>
      <span>Country</span>
      <select
        class="dl-select"
        value={filter.country}
        onchange={(e) => onChange({ ...filter, country: e.currentTarget.value })}
      >
        <option value="">Any</option>
        {#each envelope.countries as c (c.country_code)}
          <option value={c.country_code}>
            {flagEmoji(c.country_code)}
            {c.country_name} ({c.dives})
          </option>
        {/each}
      </select>
    </label>
    <label class={['field', { set: !!filter.region }]}>
      <span>Region</span>
      <select
        value={filter.region}
        class="dl-select names"
        onchange={(e) => onChange({ ...filter, region: e.currentTarget.value })}
      >
        <option value="">Any</option>
        {#each envelope.regions as r (r)}
          <option value={r}>{regionLabel(r)}</option>
        {/each}
      </select>
    </label>
    <label class={['field', { set: !!filter.siteType }]}>
      <span>Site type</span>
      <select
        value={filter.siteType}
        class="dl-select names"
        onchange={(e) => onChange({ ...filter, siteType: e.currentTarget.value })}
      >
        <option value="">Any</option>
        {#each envelope.site_types as t (t)}
          <option value={t}>{t}</option>
        {/each}
      </select>
    </label>
    <label class={['field', { set: !!filter.water }]}>
      <span>Water</span>
      <select
        class="dl-select"
        value={filter.water}
        onchange={(e) => onChange({ ...filter, water: e.currentTarget.value })}
      >
        <option value="">Any</option>
        <option value="salt">Salt</option>
        <option value="fresh">Fresh</option>
        <option value="brackish">Brackish</option>
      </select>
    </label>
    <label class={['field', { set: filter.year !== null }]}>
      <span>Year</span>
      <select
        class="dl-select"
        value={filter.year === null ? '' : String(filter.year)}
        onchange={(e) =>
          onChange({
            ...filter,
            year: e.currentTarget.value ? Number(e.currentTarget.value) : null,
          })}
      >
        <option value="">Any</option>
        {#each envelope.years as y (y)}
          <option value={String(y)}>{y}</option>
        {/each}
      </select>
    </label>
    <label class={['field', { set: !!filter.person }]}>
      <span>Buddy</span>
      <select
        class="dl-select"
        value={filter.person}
        onchange={(e) => onChange({ ...filter, person: e.currentTarget.value })}
      >
        <option value="">Any</option>
        {#each buddies as b (b.slug)}
          <option value={b.slug}>{b.name} ({b.count})</option>
        {/each}
        {#if filter.person && !buddies.some((b) => b.slug === filter.person)}
          <option value={filter.person}>{filter.person}</option>
        {/if}
      </select>
    </label>
    <label class={['field', { set: !!filter.gas }]}>
      <span>Gas</span>
      <select
        class="dl-select"
        value={filter.gas}
        onchange={(e) => onChange({ ...filter, gas: e.currentTarget.value })}
      >
        <option value="">Any</option>
        <option value="air">Air</option>
        <option value="nitrox">Nitrox (any)</option>
        <option value="trimix">Trimix (any)</option>
        {#each mixes as mix (mix.value)}
          <option value={mix.value}>{mix.value} ({mix.count})</option>
        {/each}
      </select>
    </label>
    {#if envelope.gear_setups.length}
      <label class={['field', { set: !!filter.setup }]}>
        <span>Setup</span>
        <select
          class="dl-select"
          value={filter.setup}
          onchange={(e) => onChange({ ...filter, setup: e.currentTarget.value })}
        >
          <option value="">Any</option>
          {#each envelope.gear_setups as s (s.slug)}
            <option value={s.slug}>{s.name}</option>
          {/each}
        </select>
      </label>
    {/if}
    <label class={['field', { set: filter.minDepth !== null || filter.maxDepth !== null }]}>
      <span>Depth</span>
      <select
        class="dl-select"
        value={rangeValue(depthRange)}
        onchange={(e) => {
          const range = parseRange(e.currentTarget.value);
          onChange({ ...filter, minDepth: range.min, maxDepth: range.max });
        }}
      >
        <option value="">Any</option>
        {#each rangeOptions(depthRange, DEPTH_BUCKETS, 'm') as o (o.value)}
          <option value={o.value}>{o.label}</option>
        {/each}
      </select>
    </label>
    <label class={['field', { set: filter.minDuration !== null || filter.maxDuration !== null }]}>
      <span>Bottom time</span>
      <select
        class="dl-select"
        value={rangeValue(durationRange)}
        onchange={(e) => {
          const range = parseRange(e.currentTarget.value);
          onChange({ ...filter, minDuration: range.min, maxDuration: range.max });
        }}
      >
        <option value="">Any</option>
        {#each rangeOptions(durationRange, DURATION_BUCKETS, 'min') as o (o.value)}
          <option value={o.value}>{o.label}</option>
        {/each}
      </select>
    </label>
  </div>

  <div class="chips">
    {#each envelope.tags as tag (tag)}
      <button
        type="button"
        class={['dl-tag', { active: filter.tags.includes(tag) }]}
        data-tag={tag}
        aria-pressed={filter.tags.includes(tag)}
        onclick={() => onChange(toggleTag(filter, tag))}
      >
        {tagLabel(tag)}
      </button>
    {/each}
    <span class="divider" aria-hidden="true"></span>
    <button
      type="button"
      class={['dl-tag toggle', { active: filter.photos }]}
      aria-pressed={filter.photos}
      onclick={() => onChange({ ...filter, photos: !filter.photos })}
    >
      with photos
    </button>
    <button
      type="button"
      class={['dl-tag toggle', { active: filter.profile }]}
      aria-pressed={filter.profile}
      onclick={() => onChange({ ...filter, profile: !filter.profile })}
    >
      with profile
    </button>
    {#if filter.site}
      <button type="button" class="dl-tag pinned" onclick={() => onChange({ ...filter, site: '' })}>
        site: {siteName}
        <Icon name="close" /><span class="dl-visually-hidden">, remove filter</span>
      </button>
    {/if}
    {#if filter.section}
      <button
        type="button"
        class="dl-tag pinned"
        onclick={() => onChange({ ...filter, section: '' })}
      >
        line: {filter.section}
        <Icon name="close" /><span class="dl-visually-hidden">, remove filter</span>
      </button>
    {/if}
    {#if filter.dateFrom !== null || filter.dateTo !== null}
      <button
        type="button"
        class="dl-tag pinned"
        onclick={() => onChange({ ...filter, dateFrom: null, dateTo: null })}
      >
        {filter.dateFrom ? formatDate(filter.dateFrom) : 'start'} – {filter.dateTo
          ? formatDate(filter.dateTo)
          : 'today'}
        <Icon name="close" /><span class="dl-visually-hidden">, remove filter</span>
      </button>
    {/if}
  </div>
</div>

<style>
  .filters {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .search-row {
    display: flex;
    gap: 10px;
    align-items: center;
  }
  .search {
    flex: 1 1 auto;
    min-width: 0;
  }
  input {
    font: inherit;
    font-size: var(--dl-text-small);
    color: var(--dl-color-text);
    background: var(--dl-color-bg-elevated);
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    min-height: 44px;
    padding: 9px 12px;
    width: 100%;
  }
  .clear {
    flex: none;
    font: inherit;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text);
    background: none;
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    min-height: 44px;
    padding: 0 14px;
    cursor: pointer;
    white-space: nowrap;
  }
  .clear:hover {
    border-color: var(--dl-color-link);
    color: var(--dl-color-link);
  }

  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(196px, 1fr));
    gap: 12px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .field span {
    font-size: var(--dl-text-label);
    font-weight: 500;
    color: var(--dl-color-text-muted);
  }
  .field.set span {
    color: var(--dl-color-text);
    text-decoration: underline;
    text-decoration-color: var(--dl-color-accent2);
    text-decoration-thickness: var(--dl-rule-mark);
    text-underline-offset: 3px;
  }
  select {
    font: inherit;
    font-size: var(--dl-text-small);
    width: 100%;
    color: var(--dl-color-text-muted);
    background: var(--dl-color-bg-elevated);
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    min-height: 44px;
    padding: 7px 10px;
    cursor: pointer;
  }
  select:hover {
    border-color: var(--dl-color-text-muted);
  }
  .field.set select {
    color: var(--dl-color-text);
    border-color: var(--dl-color-text);
  }
  select.names {
    text-transform: capitalize;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .chips .dl-tag {
    cursor: pointer;
    min-height: 36px;
    padding: 0 12px;
    font: inherit;
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-size: var(--dl-text-label);
    background: transparent;
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
  }
  .chips .dl-tag:hover {
    color: var(--dl-color-text);
    border-color: var(--dl-color-text-muted);
  }
  @media (pointer: coarse) {
    .chips .dl-tag {
      min-height: var(--dl-tap-min);
    }
  }
  .divider {
    width: var(--dl-rule-hair);
    height: 28px;
    background: var(--dl-color-border-strong);
    margin: 0 4px;
  }
  .dl-tag.toggle::before {
    display: none;
  }
  .dl-tag.active {
    background: var(--dl-color-accent-soft);
    border-color: var(--dl-color-text);
    color: var(--dl-color-text);
  }
  .chips .dl-tag.pinned {
    border-color: var(--dl-color-accent2);
    background: var(--dl-color-accent2-soft);
    color: var(--dl-color-accent2-ink);
  }
  .dl-tag.pinned::before {
    display: none;
  }
  @media (max-width: 480px) {
    .fields {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
