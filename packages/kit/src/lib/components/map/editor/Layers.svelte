<script lang="ts">
  import { lineLength, placeByBearing, type MapPoint } from '#lib/core/dive/sitemap.js';
  import type { Layer } from '#lib/core/map/act.js';
  import { parseNumber } from '../NumberField.svelte';
  import { legKey, type EditorState } from './state.svelte.js';
  import { groupHandle, turnHandle } from './tools/move.js';

  /** What only the editor draws: the run, the shape being drawn, handle lines, the ruler. */
  let { state: ed, layer }: { state: EditorState; layer: Layer } = $props();

  const path = (points: MapPoint[], closed = false) =>
    points.length ? `M${points.map((p) => `${p.x} ${p.y}`).join('L')}${closed ? 'Z' : ''}` : '';

  const run = $derived.by(() => {
    if (ed.tool !== 'station' || !ed.legs.length) return [];
    const pink = new Set(ed.legs);
    const at = new Map(ed.map.nodes.map((n) => [n.id, n]));
    return ed.map.edges
      .filter((e) => pink.has(legKey(e.from, e.to)))
      .flatMap((e) => {
        const a = at.get(e.from);
        const b = at.get(e.to);
        return a && b ? [[a, b]] : [];
      });
  });
  const handle = $derived(turnHandle(ed));
  const group = $derived(ed.several && ed.selection.length > 1 ? groupHandle(ed) : null);
  const preview = $derived.by(() => {
    const from = ed.numbers && ed.station;
    const distance = parseNumber(ed.numbers?.distance ?? '');
    const azimuth = parseNumber(ed.numbers?.azimuth ?? '');
    if (!from || !distance || azimuth === null || azimuth === undefined) return null;
    return [from, placeByBearing(from.x, from.y, distance, azimuth, ed.map.north)];
  });
  const spots = $derived(ed.picture?.spots ?? []);
  const metres = (value: number) => `${Math.round(value * 10) / 10} m`;
</script>

{#snippet label(at: MapPoint, text: string)}
  <text
    transform="translate({at.x} {at.y}) rotate({-layer.turn}) scale({layer.k})"
    text-anchor="middle"
    y="-6"
  >
    {text}
  </text>
{/snippet}

<g class="editor-layer">
  {#if layer.place === 'under'}
    {#each run as ends, i (i)}
      <path class="run" d={path(ends)} />
    {/each}
    {#if handle && ed.node}
      <path class="leader" d={path([ed.node, handle])} />
    {/if}
    {#if group}
      <path class="leader" d={path([group.about, group.handle])} />
    {/if}
  {:else}
    {#if ed.draft.length}
      <path class="draft" d={path(ed.draft, ed.tool === 'area')} />
    {/if}
    {#if preview}
      <path class="draft" d={path(preview)} />
      <circle class="spot" cx={preview[1].x} cy={preview[1].y} r={5 * layer.k} />
    {/if}
    {#if spots.length}
      <path class="draft" d={path(spots)} />
      {#each spots as p, i (i)}
        <circle class="spot" cx={p.x} cy={p.y} r={6 * layer.k} />
      {/each}
    {/if}
    {#if ed.ruler}
      {#each ed.map.lines as line (line.id)}
        {@render label(
          line.points[Math.floor((line.points.length - 1) / 2)],
          metres(lineLength(line)),
        )}
      {/each}
      {#if ed.rule.length}
        <path class="draft" d={path(ed.rule)} />
        {#each ed.rule as p, i (i)}
          <circle class="spot" cx={p.x} cy={p.y} r={4 * layer.k} />
        {/each}
        {#if ed.rule.length === 2}
          {const [a, b] = $derived(ed.rule)}
          {@render label(b, metres(Math.hypot(b.x - a.x, b.y - a.y)))}
        {/if}
      {/if}
    {/if}
  {/if}
</g>

<style>
  .editor-layer * {
    pointer-events: none;
    vector-effect: non-scaling-stroke;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .run,
  .leader,
  .draft {
    fill: none;
    stroke: var(--dl-color-accent2);
    stroke-width: 3px;
  }
  .leader {
    stroke-width: 1.5px;
    stroke-dasharray: 3 4;
  }
  .draft {
    stroke-width: 2.5px;
    stroke-dasharray: 8 4;
  }
  .spot {
    fill: var(--dl-color-bg-elevated);
    stroke: var(--dl-color-accent2);
    stroke-width: 2.5px;
  }
  text {
    fill: var(--dl-color-text);
    stroke: var(--dl-color-bg);
    stroke-width: 3px;
    paint-order: stroke;
    font: 600 13px var(--dl-font-body);
  }
</style>
