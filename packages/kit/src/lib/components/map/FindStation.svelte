<script lang="ts" module>
  /** Maps with more stations than this can be searched by name. */
  export const FIND_FROM = 20;

  /** How many metres to show around a station: it and its nearest neighbours. */
  export function spanAround(nodes: MapNode[], at: MapNode): number {
    const near = nodes
      .filter((other) => other.id !== at.id)
      .map((other) => Math.hypot(other.x - at.x, other.y - at.y))
      .sort((a, b) => a - b);
    return Math.max(20, (near[2] ?? 10) * 5);
  }
</script>

<script lang="ts">
  import type { MapNode } from '#lib/core/dive/sitemap.js';

  let { nodes, onfind }: { nodes: MapNode[]; onfind: (node: MapNode) => void } = $props();

  let text = $state('');
  let field = $state<HTMLInputElement>();
  const found = $derived.by(() => {
    const wanted = text.trim().toLowerCase();
    if (!wanted) return [];
    const nameOf = (n: MapNode) => (n.label || n.id).toLowerCase();
    const named = nodes.filter((n) => nameOf(n).includes(wanted));
    const starts = (n: MapNode) => Number(!nameOf(n).startsWith(wanted));
    return named.sort((a, b) => starts(a) - starts(b)).slice(0, 5);
  });

  function pick(node: MapNode) {
    text = '';
    // The keyboard would cover the station.
    field?.blur();
    onfind(node);
  }
</script>

<div class="find">
  {#if found.length}
    <ul>
      {#each found as n (n.id)}
        <li>
          <button type="button" onclick={() => pick(n)}>
            {n.label || n.id}{n.depth === null ? '' : ` · ${n.depth} m`}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  <label class="name">
    <span>Find a station</span>
    <input
      bind:this={field}
      type="search"
      autocomplete="off"
      enterkeyhint="search"
      placeholder="Name"
      bind:value={text}
      onkeydown={(e) => {
        if (e.key === 'Enter' && found[0]) pick(found[0]);
      }}
    />
  </label>
</div>

<style>
  .find {
    position: relative;
    flex: 1;
    display: flex;
  }
  .name {
    flex: 1 1 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
  input {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 0 10px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    color: var(--dl-color-text);
    font: inherit;
    font-size: 16px;
  }
  ul {
    position: absolute;
    bottom: 100%;
    left: 0;
    right: 0;
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--dl-color-border-strong);
    background: var(--dl-color-bg-elevated);
  }
  li button {
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
  }
</style>
