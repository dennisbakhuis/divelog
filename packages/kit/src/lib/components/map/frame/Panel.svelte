<script lang="ts">
  import { onDestroy, type Snippet } from 'svelte';
  import Icon from './Icon.svelte';
  import { FRAME_ICONS } from './icons.js';
  import './frame.css';

  let {
    title,
    head,
    onclose,
    children,
    restore = true,
  }: {
    title: string;
    /** Buttons before the cross. */
    head?: Snippet;
    onclose: () => void;
    children: Snippet;
    /** Give the focus back to what had it; off for a panel whose owner places the focus. */
    restore?: boolean;
  } = $props();

  const opener = typeof document === 'undefined' ? null : document.activeElement;
  let section = $state<HTMLElement>();

  onDestroy(() => {
    if (!restore || typeof document === 'undefined') return;
    const now = document.activeElement;
    if (now && now !== document.body && !section?.contains(now)) return;
    const back =
      opener instanceof HTMLElement && opener !== document.body && opener.isConnected
        ? opener
        : section?.closest('dialog')?.querySelector<HTMLElement>('.drawing');
    back?.focus({ preventScroll: true });
  });
</script>

<section bind:this={section} class="panel" aria-label={title}>
  <header>
    <h2>{title}</h2>
    {@render head?.()}
    <button
      type="button"
      class="dl-key"
      aria-label="Close {title.toLowerCase().replace(/\?$/, '')}"
      onclick={onclose}
    >
      <Icon path={FRAME_ICONS.close} />
    </button>
  </header>
  <div class="body">{@render children()}</div>
</section>

<style>
  .panel {
    position: absolute;
    z-index: 3;
    inset: auto 0 0;
    display: flex;
    flex-direction: column;
    max-height: 80%;
    border-top: 1px solid var(--dl-color-border-control);
    background: var(--dl-color-bg-elevated);
    color: var(--dl-color-text);
    text-align: left;
    white-space: normal;
  }
  :global(.map-frame.panel-right) .panel {
    top: calc(52px + env(safe-area-inset-top));
    right: env(safe-area-inset-right);
    bottom: calc(104px + env(safe-area-inset-bottom));
    left: auto;
    width: 420px;
    max-height: none;
    border-top: 0;
    border-left: 1px solid var(--dl-color-border-control);
  }
  :global(.map-frame.panel-right.side) .panel {
    top: calc(44px + env(safe-area-inset-top));
    right: calc(76px + env(safe-area-inset-right));
    bottom: env(safe-area-inset-bottom);
  }
  :global(.map-frame.panel-right.keyboard) .panel {
    bottom: calc(60px + env(safe-area-inset-bottom));
  }
  header {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
    padding: 4px 4px 4px 16px;
  }
  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-family: var(--dl-font-display);
    font-size: 17px;
    font-stretch: var(--dl-ui-wdth);
    font-weight: 600;
    line-height: 1.2;
  }
  .body {
    min-height: 0;
    padding: 0 16px calc(16px + env(safe-area-inset-bottom));
    overflow-y: auto;
    overscroll-behavior: contain;
  }
</style>
