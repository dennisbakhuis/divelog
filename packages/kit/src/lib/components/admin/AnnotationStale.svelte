<script lang="ts">
  import type { OverlayHelp } from '#lib/core/dive/types.js';

  let { help }: { help: OverlayHelp | null } = $props();
</script>

{#if help?.state === 'look'}
  <div class="stale" role="status">
    <p>
      The map has changed since this dive was drawn: have a look.{help.reason
        ? ` ${help.reason}`
        : ''}
    </p>
  </div>
{/if}

<style>
  .stale {
    padding: 10px 12px;
    margin-bottom: 10px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius-sm);
    color: var(--dl-color-text);
    background: var(--dl-color-accent-soft);
    font-size: var(--dl-text-small);
  }
  .stale p {
    margin: 0;
  }
</style>
