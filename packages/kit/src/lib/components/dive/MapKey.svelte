<script lang="ts">
  import type { Snippet } from 'svelte';
  import {
    DEPTH_RAMP,
    TYPE_LEGEND,
    YEAR_RAMP,
    rampGradient,
    type ColourMode,
    type ColourScale,
  } from '#lib/core/dive/stats-view.js';
  import { NOT_DIVED } from '#lib/core/dive/sites-filter.js';

  let {
    colour,
    scale,
    hint,
    undived = false,
  }: {
    colour: ColourMode;
    scale: ColourScale;
    /** Some dots are sites without dives: add their hollow marker to the key. */
    undived?: boolean;
    /** Trailing note, right-aligned: what the dot size means and how to interact. */
    hint?: Snippet;
  } = $props();
</script>

<div class="legend">
  {#if colour === 'type'}
    {#each TYPE_LEGEND as entry (entry.label)}
      <span><i style="background: {entry.colour}"></i> {entry.label}</span>
    {/each}
  {:else}
    <span class="ramp">
      <em class="dl-num">{colour === 'year' ? scale.min : '0 m'}</em>
      <i style:background={rampGradient(colour === 'depth' ? DEPTH_RAMP : YEAR_RAMP)}></i>
      <em class="dl-num">{colour === 'year' ? scale.max : `${Math.round(scale.max)} m`}</em>
    </span>
  {/if}
  {#if undived}
    <span class="undived"><i></i> {NOT_DIVED}</span>
  {/if}
  {#if hint}
    <span class="hint">{@render hint()}</span>
  {/if}
</div>

<style>
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    padding: 10px 0 4px;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    align-items: center;
  }
  .legend i {
    display: inline-block;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    margin-right: 6px;
  }
  .undived i {
    box-sizing: border-box;
    border: 1.5px dashed var(--dl-color-text-faint);
  }
  .ramp {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .ramp i {
    width: 120px;
    height: 8px;
    border-radius: var(--dl-radius-sm);
    margin: 0;
  }
  .hint {
    margin-left: auto;
    color: var(--dl-color-text-muted);
  }
</style>
