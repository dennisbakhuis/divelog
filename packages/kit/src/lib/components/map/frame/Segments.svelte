<script lang="ts" module>
  import type { Snippet } from 'svelte';

  export interface Segment {
    value: string;
    label: string;
    /** Drawn above the word, in a box of 44 × 6. */
    picture?: Snippet;
  }
</script>

<script lang="ts">
  import { moveChoice } from './choice-keys.js';
  import './frame.css';

  let {
    label,
    items,
    value,
    onchange,
  }: {
    label: string;
    items: Segment[];
    /** Null when what is selected has none of them. */
    value: string | null;
    onchange: (value: string) => void;
  } = $props();

  const stop = $derived(
    Math.max(
      0,
      items.findIndex((item) => item.value === value),
    ),
  );
</script>

<div
  class="segments"
  role="radiogroup"
  aria-label={label}
  tabindex="-1"
  onkeydown={(e) => {
    const next = moveChoice(e);
    if (next !== null) onchange(items[next].value);
  }}
>
  {#each items as item, i (item.value)}
    <button
      type="button"
      role="radio"
      aria-checked={item.value === value}
      tabindex={i === stop ? 0 : -1}
      onclick={() => onchange(item.value)}
    >
      {#if item.picture}
        <svg viewBox="0 0 44 6" aria-hidden="true">
          <g fill="none" stroke="currentColor" stroke-linecap="round">{@render item.picture()}</g>
        </svg>
      {/if}
      <span>{item.label}</span>
    </button>
  {/each}
</div>

<style>
  .segments {
    display: flex;
    flex: 1 1 0;
    min-width: 0;
    height: 48px;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
  }
  button {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 44px;
    padding: 0 4px;
    border: 0;
    border-left: 1px solid var(--dl-color-border-strong);
    background: none;
    font-size: 12px !important;
    font-weight: 500;
  }
  button:first-child {
    border-left: 0;
  }
  button[aria-checked='true'] {
    background: var(--dl-color-surface);
    box-shadow: inset 0 0 0 2px var(--dl-color-accent2);
    font-weight: 650;
  }
  svg {
    width: 44px;
    height: 6px;
    overflow: visible;
  }
  :global(.map-frame.wide) .segments {
    flex: none;
  }
  :global(.map-frame.wide) button {
    flex: none;
    width: 92px;
  }
</style>
