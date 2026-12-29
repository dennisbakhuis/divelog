<script lang="ts" module>
  import type { Snippet } from 'svelte';

  export interface Chip {
    value: string;
    label: string;
    /** A sign in a box from -16 to 16; with one the word stands under it. */
    sign?: Snippet;
  }
</script>

<script lang="ts">
  import { moveChoice } from './choice-keys.js';
  import './frame.css';

  let {
    label,
    items,
    value = null,
    onpick,
  }: {
    label: string;
    items: Chip[];
    value?: string | null;
    /** Also for the one already chosen. */
    onpick: (value: string) => void;
  } = $props();

  const stop = $derived(
    Math.max(
      0,
      items.findIndex((item) => item.value === value),
    ),
  );
</script>

<div
  class="chips"
  role="radiogroup"
  aria-label={label}
  tabindex="-1"
  onkeydown={(e) => {
    const next = moveChoice(e);
    if (next !== null) onpick(items[next].value);
  }}
>
  {#each items as item, i (item.value)}
    <button
      type="button"
      role="radio"
      class={item.sign ? 'sign' : 'dl-chip'}
      aria-checked={item.value === value}
      tabindex={i === stop ? 0 : -1}
      onclick={() => onpick(item.value)}
    >
      {#if item.sign}
        <svg viewBox="-16 -16 32 32" aria-hidden="true">{@render item.sign()}</svg>
      {/if}
      <span>{item.label}</span>
    </button>
  {/each}
</div>

<style>
  .chips {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 52px;
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    /* The last chip fades where there are more to scroll to. */
    mask-image: linear-gradient(90deg, #000 calc(100% - 16px), transparent);
    padding-right: 16px;
  }
  .chips:has(.sign) {
    gap: 0;
  }
  .sign {
    display: flex;
    /* A width, not a flex basis: WebKit sizes the row by it. */
    flex: none;
    width: max-content;
    min-width: 44px;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    height: 52px;
    padding: 4px 1px 3px;
    overflow: hidden;
    border: 2px solid transparent;
    border-radius: var(--dl-radius);
    background: none;
    color: var(--dl-color-text-muted) !important;
    font-size: 11px !important;
    line-height: 1;
    white-space: nowrap;
  }
  .sign[aria-checked='true'] {
    border-color: var(--dl-color-accent2);
    background: var(--dl-color-surface);
    color: var(--dl-color-text) !important;
    font-weight: 600;
  }
  svg {
    width: 30px;
    height: 28px;
    overflow: visible;
    color: var(--dl-color-text);
  }
  :global(.map-frame.wide) .sign {
    min-width: 60px;
  }
  :global(.map-frame.wide) .chips {
    flex: 0 1 auto;
  }
</style>
