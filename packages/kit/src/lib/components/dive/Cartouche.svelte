<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    children,
    size = 'lg',
    min = 140,
    label,
  }: {
    /** `<div><dt>…</dt><dd class="num">…</dd></div>` cells. */
    children: Snippet;
    /** How large the numbers are set: page-level stats, or a smaller group. */
    size?: 'lg' | 'md' | 'sm';
    /** Narrowest a cell gets, in pixels, before the grid wraps. */
    min?: number;
    /** Accessible name of the group. */
    label?: string;
  } = $props();
</script>

<div class="cartouche" data-size={size} role={label ? 'group' : undefined} aria-label={label}>
  <dl class="cells" style:--cell-min="{min}px">{@render children()}</dl>
</div>

<style>
  .cartouche {
    overflow: hidden;
    border: var(--dl-rule-ink) solid var(--dl-color-text);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    --value-size: clamp(2rem, 4.4vw, 2.75rem);
  }
  .cartouche[data-size='md'] {
    --value-size: clamp(1.5rem, 2.6vw, 1.75rem);
  }
  .cartouche[data-size='sm'] {
    --value-size: 1.25rem;
  }
  .cells {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--cell-min)), 1fr));
    margin: 0 -1px -1px 0;
  }
  .cells > :global(div) {
    min-width: 0;
    padding: 14px 18px 16px;
    border-right: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    border-bottom: var(--dl-rule-hair) solid var(--dl-color-border-strong);
  }
  .cells > :global(.wide) {
    grid-column: 1 / -1;
    margin-top: -1px;
    border-top: var(--dl-rule-hair) solid var(--dl-color-border-strong);
  }
  .cells :global(dt) {
    margin: 0;
    font-family: var(--dl-font-body);
    font-size: var(--dl-text-label);
    font-weight: 500;
    line-height: 1.4;
    color: var(--dl-color-text-muted);
  }
  .cells :global(dd) {
    margin: 4px 0 0;
    font-family: var(--dl-font-body);
    font-size: var(--dl-text-body);
    font-weight: 400;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  .cells :global(dd.num),
  .cells :global(dd .num) {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-weight: 500;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
    font-size: var(--value-size);
    line-height: 1.1;
  }
  .cells :global(dd.small) {
    font-size: var(--dl-text-small);
    line-height: 1.45;
  }
  .cells :global(dd.num.small) {
    font-size: 1.125rem;
  }
  .cells :global(dd a) {
    color: inherit;
  }
  .cells :global(.note) {
    display: block;
    margin-top: 2px;
    font-size: var(--dl-text-label);
    font-weight: 400;
    color: var(--dl-color-text-muted);
  }
  @media (max-width: 480px) {
    .cells > :global(div) {
      padding: 12px 14px 14px;
    }
  }
</style>
