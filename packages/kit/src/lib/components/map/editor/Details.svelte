<script lang="ts">
  import { isObjectNode, lineLength, nodeTypesFor, type NodeType } from '#lib/core/dive/sitemap.js';
  import { sizeObject, turnObject } from '#lib/core/dive/map-edit.js';
  import NumberField from '../NumberField.svelte';
  import type { EditorState } from './state.svelte.js';

  /** The fields that have no place in the strip. */
  let { state: ed }: { state: EditorState } = $props();

  const node = $derived(ed.node);
  const lines = $derived(
    node ? ed.map.edges.filter((e) => e.from === node.id || e.to === node.id) : [],
  );

  function nameOf(id: string): string {
    const other = ed.map.nodes.find((n) => n.id === id);
    if (other?.label) return other.label;
    return other && other.depth !== null ? `the station at ${other.depth} m` : 'a station';
  }
</script>

<div class="details">
  {#if node}
    {#if isObjectNode(node)}
      <NumberField
        plain
        label="Turned, degrees"
        of={node.id}
        value={node.turn ?? null}
        oninput={(turn) => ed.commit(turnObject(ed.map, node.id, turn), `turn:${node.id}`)}
      />
      <NumberField
        plain
        label="Size, m"
        of={node.id}
        value={node.size ?? null}
        positive
        oninput={(size) => ed.commit(sizeObject(ed.map, node.id, size), `size:${node.id}`)}
      />
      <label class="row">
        Colour
        <input
          type="color"
          value={node.color ?? '#94a3b8'}
          oninput={(e) => ed.patchNode({ color: e.currentTarget.value }, 'color')}
        />
        {#if node.color}
          <button type="button" class="dl-chip" onclick={() => ed.patchNode({ color: null })}>
            Default
          </button>
        {/if}
      </label>
    {:else}
      <label>
        Kind
        <select
          value={node.type}
          onchange={(e) => ed.patchNode({ type: e.currentTarget.value as NodeType })}
        >
          {#each nodeTypesFor(ed.map.kind) as t (t.type)}
            <option value={t.type}>{t.label}</option>
          {/each}
        </select>
      </label>
      {#if !ed.water}
        <div class="pair">
          <NumberField
            plain
            label="Left (m)"
            of={node.id}
            value={node.left}
            oninput={(left) => ed.patchNode({ left }, 'left')}
          />
          <NumberField
            plain
            label="Right (m)"
            of={node.id}
            value={node.right}
            oninput={(right) => ed.patchNode({ right }, 'right')}
          />
        </div>
      {/if}
    {/if}
    <div class="pair">
      <NumberField
        plain
        label="East (m)"
        of={node.id}
        value={node.x}
        required
        oninput={(x) => ed.patchNode({ x: x! }, 'x')}
      />
      <NumberField
        plain
        label="South (m)"
        of={node.id}
        value={node.y}
        required
        oninput={(y) => ed.patchNode({ y: y! }, 'y')}
      />
    </div>
    {#if lines.length}
      <h3>Lines</h3>
      <ul>
        {#each lines as line (`${line.from}|${line.to}`)}
          <li>
            <button
              type="button"
              class="dl-chip"
              onclick={() => {
                ed.select({ on: 'edge', from: line.from, to: line.to, at: 0.5 });
                ed.panel = null;
              }}
            >
              To {nameOf(line.from === node.id ? line.to : line.from)}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    {#if isObjectNode(node)}
      <button type="button" class="dl-chip" onclick={() => ed.duplicate()}>Duplicate</button>
    {/if}
  {:else if ed.edge}
    <NumberField
      plain
      label="Azimuth (°)"
      of="{ed.edge.from}|{ed.edge.to}"
      value={ed.edge.azimuth}
      oninput={(azimuth) => ed.patchEdge({ azimuth }, 'azimuth')}
    />
    <label>
      Note
      <input
        type="text"
        value={ed.edge.note}
        maxlength="120"
        placeholder="e.g. silty, low, arrows point out"
        oninput={(e) => ed.patchEdge({ note: e.currentTarget.value }, 'note')}
      />
    </label>
  {:else if ed.line}
    <label class="row">
      <input
        type="checkbox"
        checked={ed.line.closed}
        onchange={(e) => ed.patchLine({ closed: e.currentTarget.checked })}
      /> closed loop
    </label>
    <p>{ed.line.points.length} points · {Math.round(lineLength(ed.line))} m</p>
  {:else if ed.area}
    <p>{ed.area.points.length} corners</p>
  {:else}
    <p>Select something to see its details.</p>
  {/if}
</div>

<style>
  .details {
    display: grid;
    gap: var(--dl-space-3);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--dl-space-2);
  }
  label {
    display: grid;
    gap: 2px;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  label.row {
    display: flex;
    align-items: center;
    gap: var(--dl-space-2);
  }
  input[type='text'],
  select {
    min-height: 44px;
    min-width: 0;
    width: 100%;
    padding: 0 10px;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    color: var(--dl-color-text);
    font: inherit;
    font-size: 16px;
  }
  h3 {
    margin: 0;
    font: inherit;
    font-weight: 600;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--dl-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  p {
    margin: 0;
    color: var(--dl-color-text-muted);
  }
  .details :global(label:not(.number, .framed) input[inputmode='decimal']) {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 0 10px;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    color: var(--dl-color-text);
    font: inherit;
    font-size: 16px;
  }
</style>
