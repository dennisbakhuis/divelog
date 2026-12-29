<script lang="ts">
  import type { FrameView } from './types.js';
  import './frame.css';

  let {
    view,
    turns = false,
    ruler = false,
    onruler,
  }: {
    view: FrameView;
    /** Turn left and right too, on a wide screen. */
    turns?: boolean;
    ruler?: boolean;
    onruler?: () => void;
  } = $props();

  const ICONS = {
    left: 'M5 5A5.5 5.5 0 1 1 3.5 9M5 1.5V5h3.5',
    right: 'M13 5A5.5 5.5 0 1 0 14.5 9M13 1.5V5H9.5',
    ruler: 'M2 12h14M2 8.5v7M16 8.5v7M6.7 12V9.5M11.3 12V9.5',
    out: 'M4 9h10',
    in: 'M9 4v10M4 9h10',
    whole: 'M2 6V2h4M16 6V2h-4M2 12v4h4M16 12v4h-4M6 7h6v4H6z',
  };
</script>

{#snippet key(label: string, icon: string, onclick: () => void, pressed?: boolean)}
  <button type="button" aria-label={label} title={label} aria-pressed={pressed} {onclick}>
    <svg viewBox="0 0 18 18" aria-hidden="true"><path d={icon} /></svg>
  </button>
{/snippet}

<div class="view-keys">
  {#if turns}
    {@render key('Turn left', ICONS.left, () => view.turnBy(-15))}
    {@render key('Turn right', ICONS.right, () => view.turnBy(15))}
  {/if}
  {#if onruler}{@render key('Ruler', ICONS.ruler, onruler, ruler)}{/if}
  {@render key('Zoom out', ICONS.out, view.zoomOut)}
  {@render key('Zoom in', ICONS.in, view.zoomIn)}
  {@render key('Whole map', ICONS.whole, view.fit)}
</div>

<style>
  .view-keys {
    position: absolute;
    z-index: 1;
    right: 8px;
    bottom: 8px;
    display: flex;
    gap: 4px;
  }
  button {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg-elevated);
  }
  button[aria-pressed='true'] {
    border: 2px solid var(--dl-color-accent2);
    background: var(--dl-color-surface);
  }
  svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  :global(.map-frame.wide) .view-keys {
    right: 12px;
    bottom: 12px;
  }
  @media (pointer: fine) {
    :global(.map-frame.wide) button {
      width: 36px;
      height: 36px;
    }
  }
</style>
