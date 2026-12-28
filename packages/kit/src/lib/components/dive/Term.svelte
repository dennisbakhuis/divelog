<script lang="ts">
  import type { Snippet } from 'svelte';
  import { glossaryEntry } from './glossary';

  let {
    id,
    children,
  }: {
    /** Glossary entry id, e.g. `dpv`. */
    id: string;
    /** The words shown; defaults to the entry's term. */
    children?: Snippet;
  } = $props();

  const entry = $derived(glossaryEntry(id));
  const tipId = $props.id();
  let open = $state(false);
  let tip = $state<HTMLElement>();

  // A word near the right edge: its explanation moves left so far that it stays on the page.
  $effect(() => {
    if (!tip) return;
    const over = tip.getBoundingClientRect().right - (document.documentElement.clientWidth - 12);
    if (over > 0) tip.style.left = `${-over}px`;
  });

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && open) {
      open = false;
      e.stopPropagation();
    }
  }
</script>

{#if entry}
  <span class="term-wrap">
    <button
      type="button"
      class="term"
      title={entry.short}
      aria-expanded={open}
      aria-describedby={open ? tipId : undefined}
      onclick={() => (open = !open)}
      onblur={() => (open = false)}
      {onkeydown}
    >
      {#if children}{@render children()}{:else}{entry.term}{/if}
    </button>{#if open}<span class="tip" role="tooltip" id={tipId} bind:this={tip}>
        {entry.short}
      </span>{/if}
  </span>
{:else if children}{@render children()}{/if}

<style>
  .term-wrap {
    position: relative;
  }
  .term {
    display: inline;
    padding: 0;
    margin: 0;
    border: 0;
    background: none;
    font: inherit;
    font-style: inherit;
    letter-spacing: inherit;
    color: inherit;
    cursor: help;
    text-decoration: underline dotted;
    text-decoration-thickness: 1px;
    text-underline-offset: 3px;
    text-decoration-color: var(--dl-color-text-faint);
  }
  .term:hover {
    text-decoration-color: var(--dl-color-text);
  }
  .tip {
    position: absolute;
    z-index: 5;
    left: 0;
    top: calc(100% + 6px);
    width: max-content;
    max-width: min(260px, 70vw);
    padding: 8px 10px;
    border-radius: var(--dl-radius-sm);
    background: var(--dl-color-bg-elevated);
    color: var(--dl-color-text);
    box-shadow: var(--dl-shadow-md);
    font-family: var(--dl-font-body);
    font-style: normal;
    font-weight: 400;
    font-size: var(--dl-text-label);
    line-height: 1.4;
    letter-spacing: 0;
    text-align: left;
    white-space: normal;
  }
</style>
