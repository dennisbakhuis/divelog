<script lang="ts">
  import {
    isObjectNode,
    lineLength,
    moveNode,
    nodeTypesFor,
    type NodeType,
  } from '#lib/core/dive/sitemap.js';
  import { sizeObject, turnObject } from '#lib/core/dive/map-edit.js';
  import NumberField from '../NumberField.svelte';
  import SelectField from '../frame/SelectField.svelte';
  import TextField from '../frame/TextField.svelte';
  import type { EditorState } from './state.svelte.js';

  /** The fields that have no place in the strip. */
  let { state: ed }: { state: EditorState } = $props();

  const node = $derived(ed.node);
  const lines = $derived(
    node ? ed.map.edges.filter((e) => e.from === node.id || e.to === node.id) : [],
  );

  /** Drawn by hand a place has more digits than anyone can swim. */
  const round = (metres: number) => Math.round(metres * 100) / 100;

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
        framed
        label="Turned, degrees"
        of={node.id}
        value={node.turn ?? null}
        oninput={(turn) => ed.commit(turnObject(ed.map, node.id, turn), `turn:${node.id}`)}
      />
      <NumberField
        framed
        label="Size, m"
        of={node.id}
        value={node.size ?? null}
        positive
        oninput={(size) => ed.commit(sizeObject(ed.map, node.id, size), `size:${node.id}`)}
      />
      <label class="dl-check">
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
      <SelectField
        label="Kind"
        value={node.type}
        options={nodeTypesFor(ed.map.kind).map((t) => ({ value: t.type, label: t.label }))}
        onchange={(v) => ed.patchNode({ type: v as NodeType })}
      />
      {#if !ed.water}
        <div class="pair">
          <NumberField
            framed
            label="Left (m)"
            of={node.id}
            value={node.left}
            oninput={(left) => ed.patchNode({ left }, 'left')}
          />
          <NumberField
            framed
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
        framed
        label="East (m)"
        of={node.id}
        value={round(node.x)}
        required
        oninput={(x) => ed.commit(moveNode(ed.map, node.id, x!, node.y), `x:${node.id}`)}
      />
      <NumberField
        framed
        label="South (m)"
        of={node.id}
        value={round(node.y)}
        required
        oninput={(y) => ed.commit(moveNode(ed.map, node.id, node.x, y!), `y:${node.id}`)}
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
      framed
      label="Azimuth (°)"
      of="{ed.edge.from}|{ed.edge.to}"
      value={ed.edge.azimuth}
      oninput={(azimuth) => ed.patchEdge({ azimuth }, 'azimuth')}
    />
    <TextField
      label="Note"
      of="{ed.edge.from}|{ed.edge.to}"
      value={ed.edge.note}
      placeholder="e.g. silty, low, arrows point out"
      oninput={(v) => ed.patchEdge({ note: v.slice(0, 120) }, 'note')}
    />
  {:else if ed.line}
    <label class="dl-check">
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
</style>
