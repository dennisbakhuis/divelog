<script lang="ts">
  import type { MapSite } from '#lib/core/dive/types.js';
  import {
    colourScale,
    dotColour,
    dotMeasureMax,
    dotRadiusBy,
    SIZE_MODES,
    type ColourMode,
    type MapOptionsPatch,
    type SizeMode,
  } from '#lib/core/dive/stats-view.js';
  import { flagEmoji, formatMinutes } from '#lib/core/dive/format.js';
  import { NOT_DIVED, notDived } from '#lib/core/dive/sites-filter.js';
  import MapKey from './MapKey.svelte';
  import MapOptions from './MapOptions.svelte';
  import { getDivelog } from '#lib/core/dive/context.js';

  const { urls } = getDivelog();

  type Dot = MapSite & { point: { x: number; y: number } };
  type MapData = {
    landPath: string;
    spherePath: string;
    width: number;
    height: number;
    dots: Dot[];
  };

  let {
    map,
    activeSite = '',
    size = 'dives',
    colour = 'type',
    highlight = null,
    compact = false,
    label = '',
    onSelect,
    onOptions,
  }: {
    map: MapData;
    activeSite?: string;
    size?: SizeMode;
    colour?: ColourMode;
    /** Slugs of the sites the current filters keep; the rest fade. Null shows every site in full. */
    highlight?: Set<string> | null;
    /** No option strip: the small map on a person or site page, or the globe's fallback. */
    compact?: boolean;
    /** Accessible title; defaults to a description of the world map. */
    label?: string;
    /**
     * Pin the log to a site (an empty slug unpins it): the dots become toggle buttons.
     * Without it the dots are links to the site pages.
     */
    onSelect?: (slug: string) => void;
    onOptions?: (patch: MapOptionsPatch) => void;
  } = $props();

  const max = $derived(dotMeasureMax(map.dots, size));
  const scale = $derived(colourScale(map.dots, colour));
  const anyUndived = $derived(map.dots.some(notDived));
  let hovered = $state<Dot | null>(null);
  const uid = $props.id();
  const titleId = `dl-world-map-${uid}`;

  function pick(dot: Dot) {
    onSelect?.(activeSite === dot.slug ? '' : dot.slug);
  }
</script>

{#snippet sizeHint()}
  dot size = {SIZE_MODES.find((m) => m.mode === size)?.label} · click to filter
{/snippet}

<div class={['map dl-card', { compact }]}>
  <svg viewBox="0 0 {map.width} {map.height}" role="group" aria-labelledby={titleId} class="world">
    <title id={titleId}>{label || `World map with ${map.dots.length} dive sites`}</title>
    <path d={map.spherePath} class="sphere" />
    <path d={map.landPath} class="land" />
    {#each map.dots as dot (dot.slug)}
      {const r = $derived(dotRadiusBy(dot, size, max))}
      {const fill = $derived(dotColour(dot, colour, scale))}
      {const undived = $derived(notDived(dot))}
      {const name = $derived(
        undived
          ? `${dot.name}, ${NOT_DIVED}`
          : `${dot.name}, ${dot.dives} ${dot.dives === 1 ? 'dive' : 'dives'}`,
      )}
      {const dimmed = $derived(
        (activeSite && activeSite !== dot.slug) || (highlight !== null && !highlight.has(dot.slug)),
      )}
      {#if onSelect}
        <g
          class={['site', { active: activeSite === dot.slug, undived, dimmed }]}
          transform="translate({dot.point.x} {dot.point.y})"
          role="button"
          tabindex="0"
          aria-label={name}
          aria-pressed={activeSite === dot.slug}
          onmouseenter={() => (hovered = dot)}
          onmouseleave={() => (hovered = null)}
          onfocus={() => (hovered = dot)}
          onblur={() => (hovered = null)}
          onclick={() => pick(dot)}
          onkeydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              pick(dot);
            }
          }}
        >
          {@render marker(r, fill, undived)}
        </g>
      {:else}
        <a
          class={['site', { undived, dimmed }]}
          href={urls.site(dot.slug)}
          aria-label={name}
          onmouseenter={() => (hovered = dot)}
          onmouseleave={() => (hovered = null)}
          onfocus={() => (hovered = dot)}
          onblur={() => (hovered = null)}
        >
          <g transform="translate({dot.point.x} {dot.point.y})">
            {@render marker(r, fill, undived)}
          </g>
        </a>
      {/if}
    {/each}
  </svg>

  <MapKey {colour} {scale} undived={anyUndived} hint={compact ? undefined : sizeHint} />

  {#if !compact && onOptions}
    <MapOptions {size} {colour} {onOptions} />
  {/if}

  <div class={['tooltip', { visible: hovered }]} aria-hidden="true">
    {#if hovered && notDived(hovered)}
      <strong>{flagEmoji(hovered.country_code)} {hovered.name}</strong>
      <span class="dl-num faint">{NOT_DIVED} · {hovered.site_type}</span>
    {:else if hovered}
      <strong>{flagEmoji(hovered.country_code)} {hovered.name}</strong>
      <span class="dl-num">
        {hovered.dives}
        {hovered.dives === 1 ? 'dive' : 'dives'} · {formatMinutes(hovered.minutes)} · max {hovered.max_depth_m}
        m
      </span>
      <span class="dl-num faint">
        {hovered.first_year === hovered.last_year
          ? hovered.last_year
          : `${hovered.first_year}–${hovered.last_year}`} · {hovered.site_type}
      </span>
    {/if}
  </div>
</div>

{#snippet marker(r: number, fill: string, undived: boolean)}
  <circle class="ring" r={r + 5} />
  {#if undived}
    <circle class="dot hollow" {r} style="stroke: {fill}" />
  {:else}
    <circle class="halo" r={r * 2.2} style="fill: {fill}" />
    <circle class="dot" {r} style="fill: {fill}" />
  {/if}
{/snippet}

<style>
  .map {
    position: relative;
    padding: 12px;
    overflow: hidden;
    background: var(--dl-color-bg-elevated);
  }
  .world {
    width: 100%;
    height: auto;
    display: block;
  }
  /* Chart: the sea in the zone's ground, land one tint up, a hairline coast. */
  .sphere {
    fill: var(--dl-color-bg);
    stroke: var(--dl-color-border-strong);
  }
  .land {
    fill: var(--dl-color-surface);
    stroke: var(--dl-color-border-strong);
    stroke-width: 0.5;
  }
  .site {
    cursor: pointer;
    outline: none;
  }
  .ring {
    fill: none;
    stroke: var(--dl-color-focus-ring);
    stroke-width: 2.5;
    opacity: 0;
  }
  .site:focus-visible .ring {
    opacity: 1;
  }
  .halo {
    opacity: 0.18;
    transition: opacity 0.2s ease;
  }
  .dot {
    stroke: var(--dl-color-bg);
    stroke-width: 1.2;
    transition: transform 0.2s ease;
  }
  .site:hover .halo,
  .site:focus-visible .halo,
  .site.active .halo {
    opacity: 0.4;
  }
  .dot.hollow {
    fill: var(--dl-color-bg);
    stroke-width: 1.5;
    stroke-dasharray: 2 1.5;
  }
  .site.undived:hover .dot.hollow,
  .site.undived:focus-visible .dot.hollow {
    stroke-dasharray: none;
  }
  .site.dimmed {
    opacity: 0.25;
  }
  .site.active .dot {
    stroke: var(--dl-color-accent2);
    stroke-width: 2;
  }
  .tooltip {
    position: absolute;
    top: 16px;
    left: 16px;
    padding: 8px 12px;
    border-radius: var(--dl-radius-sm);
    background: var(--dl-color-surface);
    border: 1px solid var(--dl-color-border-strong);
    box-shadow: var(--dl-shadow-sm);
    font-size: var(--dl-text-label);
    display: flex;
    flex-direction: column;
    gap: 2px;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.15s ease;
  }
  .tooltip.visible {
    opacity: 1;
  }
  .tooltip .dl-num {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-micro);
  }
  .compact {
    padding: 8px;
  }
</style>
