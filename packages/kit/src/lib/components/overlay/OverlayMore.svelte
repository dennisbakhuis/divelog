<script lang="ts">
  import SiteMapThumb from '#lib/components/dive/SiteMapThumb.svelte';
  import '#lib/components/map/frame/frame.css';
  import { formatDate } from '#lib/core/dive/format.js';
  import { overlayView } from '#lib/core/dive/overlay-view.js';
  import type { Copyable } from './dive-info.js';
  import { defaultTitle, type DiveMapAnnotation, type SiteMapOut } from '#lib/core/dive/sitemap.js';

  let {
    maps,
    current,
    onmap,
    dives = null,
    loading = false,
    copying = false,
    oncopylist,
    oncopy,
    note = null,
    onnote,
    viewHref,
    onkeys,
  }: {
    maps: SiteMapOut[];
    current: SiteMapOut | null;
    onmap: (map: SiteMapOut) => void;
    /** The other dives drawn on this map, once asked for. */
    dives?: Copyable[] | null;
    loading?: boolean;
    /** Opened to copy a dive: those go first. */
    copying?: boolean;
    oncopylist?: () => void;
    oncopy?: (dive: Copyable) => void;
    /** What happened; left out when there is no drawing. */
    note?: string | null;
    onnote?: (note: string) => void;
    viewHref?: string;
    onkeys?: () => void;
  } = $props();

  const route = (map: SiteMapOut, annotation: DiveMapAnnotation) => {
    const view = overlayView(map, annotation);
    return { annotation: view.shown, pieces: view.pieces, turnAt: view.turnAt };
  };
</script>

{#snippet copies()}
  {#if oncopy && current}
    <section>
      <h3>Copy from a dive</h3>
      {#if loading}
        <p>Looking for dives on this map…</p>
      {:else if dives === null}
        <button type="button" class="dl-chip" onclick={oncopylist}>Copy from a dive</button>
      {:else if !dives.length}
        <p>No other dive is drawn on this map.</p>
      {:else}
        <div class="tiles">
          {#each dives as dive (dive.number)}
            <button type="button" class="tile" onclick={() => oncopy(dive)}>
              <SiteMapThumb map={current} {...route(current, dive.annotation)} />
              <span>#{dive.number} {dive.title || formatDate(dive.date)}</span>
              {#if dive.look}<span class="look">Needs a look</span>{/if}
            </button>
          {/each}
        </div>
      {/if}
    </section>
  {/if}
{/snippet}

<div class="more">
  {#if copying}{@render copies()}{/if}
  {#if maps.length > 1}
    <section>
      <h3>Maps of this site</h3>
      <div class="tiles">
        {#each maps as map (map.id)}
          <button
            type="button"
            class="tile"
            aria-pressed={map.id === current?.id}
            onclick={() => onmap(map)}
          >
            <SiteMapThumb {map} />
            <span>{map.title || defaultTitle(map.kind)}</span>
          </button>
        {/each}
      </div>
    </section>
  {/if}
  {#if !copying}{@render copies()}{/if}
  {#if note !== null}
    <label class="dl-field">
      <span>What happened</span>
      <input
        type="text"
        value={note}
        maxlength="500"
        autocomplete="off"
        enterkeyhint="done"
        oninput={(e) => onnote?.(e.currentTarget.value)}
        onkeydown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  {/if}
  <div class="row">
    {#if viewHref}<a class="dl-chip" href={viewHref}>View</a>{/if}
    {#if onkeys}<button type="button" class="dl-chip" onclick={onkeys}>Keys</button>{/if}
  </div>
</div>

<style>
  .more {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 0 12px 12px;
  }
  h3 {
    margin: 0 0 6px;
    font-size: var(--dl-text-label);
  }
  p {
    margin: 0;
    color: var(--dl-color-text-muted);
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 8px;
  }
  .tile {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    text-align: left;
  }
  .tile[aria-pressed='true'] {
    border: 2px solid var(--dl-color-accent2);
    padding: 5px;
  }
  .look {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-small);
  }
  .row {
    display: flex;
    gap: 6px;
  }
</style>
