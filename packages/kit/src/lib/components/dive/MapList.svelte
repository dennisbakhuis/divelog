<script lang="ts">
  import { readMap } from '#lib/core/map/read.js';
  import type { PlacedOverlay } from '#lib/core/dive/overlay.js';
  import type { SiteMap } from '#lib/core/dive/sitemap.js';

  /** A drawn map, and the dive on it, as lists: for a screen reader, the keyboard, or a slow eye. */
  let { map, dive = null }: { map: SiteMap; dive?: PlacedOverlay | null } = $props();

  let open = $state(false);
  const read = $derived(open ? readMap(map, dive) : null);
</script>

{#snippet list(title: string, items: string[], numbered = false)}
  {#if items.length}
    <h3>{title}</h3>
    <svelte:element this={numbered ? 'ol' : 'ul'}>
      {#each items as item, i (i)}<li>{item}</li>{/each}
    </svelte:element>
  {/if}
{/snippet}

<details class="map-list" bind:open>
  <summary>The map as a list</summary>
  {#if read}
    {@render list('The dive', read.dive)}
    {@render list('Stations', read.stations, true)}
    {@render list('Objects', read.objects)}
    {@render list('Lines and areas', read.shapes)}
  {/if}
</details>

<style>
  .map-list {
    font-size: var(--dl-text-small);
  }
  summary {
    display: list-item;
    width: fit-content;
    padding: 12px 0;
    color: var(--dl-color-text-muted);
    cursor: pointer;
  }
  h3 {
    margin: 8px 0 4px;
    font-size: var(--dl-text-small);
  }
  ol,
  ul {
    margin: 0;
    padding-left: 2.6em;
  }
  li {
    padding: 2px 0;
  }
</style>
