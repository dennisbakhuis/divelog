<script lang="ts">
  import MapGlyph from './MapGlyph.svelte';
  import MarkFlag from './MarkFlag.svelte';
  import { diveLegend, legendFor, legendKey, type SiteMap } from '#lib/core/dive/sitemap.js';
  import type { OverlayView } from '#lib/core/dive/overlay-view.js';

  let {
    map,
    dive = null,
  }: {
    map: SiteMap;
    /** The dive drawn on it: the key then names its kinds of legs and marks too. */
    dive?: Pick<OverlayView, 'pieces' | 'shown'> | null;
  } = $props();
  const entries = $derived([
    ...(dive ? diveLegend(dive.pieces, dive.shown.pins) : []),
    ...legendFor(map),
  ]);
</script>

{#if entries.length}
  <ul class="legend">
    {#each entries as entry (legendKey(entry))}
      <li>
        {#if entry.kind === 'text'}
          <span class={['sample', { depth: entry.text.startsWith('↓') }]} aria-hidden="true">
            {entry.text}
          </span>
        {:else}
          <svg class="sym" viewBox="-12 -12 24 24" aria-hidden="true">
            {#if entry.kind === 'node'}
              <g transform="scale(0.8)"><MapGlyph type={entry.type} /></g>
            {:else if entry.kind === 'object'}
              <g transform="scale(0.8)"><MapGlyph type="object" objectKind={entry.object} /></g>
            {:else if entry.kind === 'edge'}
              <line class="edge {entry.style}" x1="-11" y1="0" x2="11" y2="0" />
            {:else if entry.kind === 'line'}
              <path class="line {entry.line}" d="M-11 4 Q-4 -6 2 0 T11 -3" />
            {:else if entry.kind === 'leg'}
              <line class="leg {entry.leg}" x1="-10" y1="0" x2="10" y2="0" />
              {#if entry.leg === 'scooter'}
                <line class="leg core" x1="-10" y1="0" x2="10" y2="0" />
              {/if}
            {:else if entry.kind === 'mark'}
              <g transform="translate(0 12)"><MarkFlag kind={entry.mark} k={0.75} /></g>
            {:else}
              <rect class="area {entry.area}" x="-9" y="-7" width="18" height="14" rx="2" />
            {/if}
          </svg>
        {/if}
        {entry.label}
      </li>
    {/each}
  </ul>
{/if}

<style>
  /* The key to the drawn map; colours follow SiteMapView and MapGlyph. */
  .legend {
    list-style: none;
    padding: 0;
    margin: 10px 0 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .legend li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .sym {
    --map-bg: var(--dl-color-bg);
    width: 22px;
    height: 22px;
    overflow: visible;
    color: var(--dl-color-text);
  }
  .sample {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-weight: 500;
    font-variant-numeric: tabular-nums lining-nums;
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
  .sample.depth {
    color: var(--dl-color-accent);
  }
  .leg {
    stroke: var(--dl-color-accent2);
    stroke-width: 4px;
    stroke-linecap: round;
  }
  .leg.scooter {
    stroke-width: 7px;
  }
  .leg.surface {
    stroke-dasharray: 1 8;
  }
  .leg.core {
    stroke: var(--map-bg);
    stroke-width: 2.5px;
  }
  .edge {
    stroke: var(--dl-color-accent);
    stroke-width: 2px;
  }
  .edge.jump {
    stroke-dasharray: 5 4;
  }
  .edge.unsurveyed {
    stroke-dasharray: 2 3;
    opacity: 0.6;
  }
  .edge.route {
    stroke-dasharray: 6 4;
  }
  .line {
    fill: none;
    stroke: var(--dl-color-accent);
    stroke-width: 2px;
    stroke-linecap: round;
  }
  .line.shoreline {
    stroke: var(--dl-color-text);
  }
  .line.depth {
    stroke: color-mix(in srgb, var(--dl-color-accent) 70%, transparent);
    stroke-width: 1px;
  }
  .line.path {
    stroke-dasharray: 5 3;
  }
  .line.wall {
    stroke: var(--dl-color-text-muted);
    stroke-dasharray: 6 2 1 2;
  }
  .line.pipe {
    stroke: var(--dl-color-text);
    stroke-width: 3px;
    opacity: 0.6;
  }
  .area {
    stroke-width: 1.5px;
  }
  .area.outline {
    fill: color-mix(in srgb, var(--dl-color-text) 8%, transparent);
    stroke: var(--dl-color-text);
  }
  .area.depth {
    fill: color-mix(in oklab, var(--dl-c-abyss) 50%, var(--dl-color-surface-2));
    stroke: color-mix(in srgb, var(--dl-color-accent) 35%, transparent);
  }
  .area.coral {
    fill: color-mix(in srgb, var(--dl-color-success) 26%, transparent);
    stroke: var(--dl-color-success);
    stroke-dasharray: 2 3;
  }
  .area.sand {
    fill: color-mix(in srgb, var(--dl-color-sand) 26%, transparent);
    stroke: color-mix(in srgb, var(--dl-color-sand) 80%, transparent);
    stroke-dasharray: 1 3;
  }
  .area.shallows {
    fill: color-mix(in srgb, var(--dl-color-accent) 24%, transparent);
    stroke: color-mix(in srgb, var(--dl-color-accent) 70%, transparent);
  }
  .area.wall {
    fill: color-mix(in srgb, var(--dl-color-text) 8%, transparent);
    stroke: var(--dl-color-text-muted);
    stroke-dasharray: 4 2;
  }
  .area.wreck {
    fill: color-mix(in srgb, var(--dl-color-text) 24%, transparent);
    stroke: var(--dl-color-text);
  }
  .area.reeds {
    fill: color-mix(in srgb, var(--dl-color-success) 22%, transparent);
    stroke: color-mix(in srgb, var(--dl-color-success) 70%, transparent);
    stroke-dasharray: 4 2;
  }
  .area.other {
    fill: color-mix(in srgb, var(--dl-color-text) 18%, transparent);
    stroke: color-mix(in srgb, var(--dl-color-text) 65%, transparent);
  }
</style>
