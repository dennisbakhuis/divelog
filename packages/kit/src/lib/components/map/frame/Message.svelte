<script lang="ts">
  import Icon from './Icon.svelte';
  import { FRAME_ICONS } from './icons.js';
  import type { FrameMessage } from './types.js';
  import './frame.css';

  /** How long a status without a button stays. */
  const STAYS = 6000;

  let {
    message,
    below = false,
  }: {
    message: FrameMessage | null;
    /** A button stands in the corner above it; on a phone both have the whole width. */
    below?: boolean;
  } = $props();

  let read = $state('');
  const key = $derived(message ? `${message.id ?? ''}\n${message.text}` : '');
  const leaves = $derived(message?.kind === 'status' && !message.actions?.length);

  $effect(() => {
    if (!key) {
      read = '';
      return;
    }
    if (!leaves) return;
    const said = key;
    const timer = setTimeout(() => (read = said), STAYS);
    return () => clearTimeout(timer);
  });
</script>

{#if message && key !== read}
  <div class={['message', message.kind, { below }]}>
    <p role={message.kind}>{message.text}</p>
    {#each message.actions ?? [] as action, i (action.label)}
      {#if action.href}
        <a
          class={['dl-chip', { 'dl-main': i === 0 && !action.quiet }]}
          href={action.href}
          target={action.newTab ? '_blank' : undefined}
          rel={action.newTab ? 'noopener' : undefined}
          onclick={action.onclick}
        >
          {action.label}
        </a>
      {:else}
        <button
          type="button"
          class={['dl-chip', { 'dl-main': i === 0 && !action.quiet }]}
          onclick={action.onclick}
        >
          {action.label}
        </button>
      {/if}
    {/each}
    <button type="button" class="dl-key" aria-label="Hide the message" onclick={() => (read = key)}>
      <Icon path={FRAME_ICONS.close} />
    </button>
  </div>
{/if}

<style>
  .message {
    position: absolute;
    z-index: 2;
    top: 8px;
    right: 8px;
    left: 8px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    padding: 4px 4px 4px 12px;
    border: 1px solid var(--dl-color-accent2);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    color: var(--dl-color-text);
    font-size: 14px;
    line-height: 1.35;
  }
  .below {
    top: 60px;
  }
  .alert {
    border: 2px solid var(--dl-color-error);
  }
  /* On a phone the text has its own row beside the cross, and the buttons come under it. */
  p {
    flex: 1 1 200px;
    min-width: 0;
    margin: 0;
    padding: 6px 0;
  }
  :global(.map-frame:not(.wide)) .message .dl-chip {
    order: 2;
  }
  a {
    text-decoration: none;
  }
  a:not(.dl-main) {
    color: inherit;
  }
  a.dl-main:hover {
    color: var(--dl-color-button-text);
  }
  :global(.map-frame.wide) .message {
    top: 8px;
    left: 50%;
    right: auto;
    width: max-content;
    flex-wrap: nowrap;
    max-width: calc(100% - 140px);
    transform: translateX(-50%);
  }
</style>
