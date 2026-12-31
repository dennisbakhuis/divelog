<script lang="ts">
  import {
    edgeEndpoints,
    isObjectNode,
    type MapPoint,
    type SiteMap,
  } from '#lib/core/dive/sitemap.js';
  import type { Extra, Hit } from '#lib/core/map/act.js';
  import { SIGN, cornersOf, hasHit, type Handle, type TextBox } from '#lib/core/map/hit.js';
  import type { Busy } from '#lib/core/map/pointing.js';

  /** What only an editor shows over the drawing: rings, handles, the light of the mouse. */
  let {
    map,
    pins,
    extras,
    selection,
    texts,
    handles,
    light,
    busy,
    k,
    turn,
    coarse,
  }: {
    map: SiteMap;
    pins: (MapPoint & { id: string })[];
    extras: Extra[];
    selection: Hit[];
    texts: TextBox[];
    handles: Handle[];
    light: Hit | null;
    busy: Busy;
    k: number;
    turn: number;
    coarse: boolean;
  } = $props();

  /** Beyond this many selected, the rings are thin so the map stays readable. */
  const MANY = 12;

  type Mark =
    | { ring: MapPoint; r: number }
    | { path: string }
    | { outline: string }
    | { spot: MapPoint }
    | { tip: MapPoint };

  const trail = (points: MapPoint[], closed = false) =>
    points.length ? `M${points.map((p) => `${p.x} ${p.y}`).join('L')}${closed ? 'Z' : ''}` : '';

  /** How a thing is ringed: a circle round a sign, a line along a line. */
  function markOf(hit: Hit): Mark | null {
    if (hit.on === 'text') {
      const text = texts.find(({ of, part }) => hasHit([hit], { on: 'text', of, part }));
      return text ? { outline: trail(cornersOf(text, k, turn), true) } : null;
    }
    if (hit.on === 'node') {
      const node = map.nodes.find((n) => n.id === hit.id);
      if (!node) return null;
      const { size } = node as typeof node & { size?: number | null };
      const half = isObjectNode(node) ? Math.max(SIGN, (size ?? 0) / 2 / k) + 5 : 11;
      return { ring: node, r: half };
    }
    if (hit.on === 'pin') {
      const pin = pins.find((p) => p.id === hit.id);
      return pin ? { tip: pin } : null;
    }
    if (hit.on === 'edge') {
      const edge = map.edges.find(
        (e) => (e.from === hit.from && e.to === hit.to) || (e.from === hit.to && e.to === hit.from),
      );
      const ends = edge && edgeEndpoints(map, edge);
      return ends ? { path: trail([ends.a, ends.b]) } : null;
    }
    if (hit.on === 'line') {
      const line = map.lines.find((l) => l.id === hit.id);
      return line ? { path: trail(line.points, line.closed) } : null;
    }
    if (hit.on === 'area') {
      const area = map.areas.find((a) => a.id === hit.id);
      return area ? { path: trail(area.points, true) } : null;
    }
    if (hit.on === 'extra') {
      const extra = extras.find((e) => e.id === hit.id);
      return extra ? { path: trail(extra.points, extra.closed) } : null;
    }
    if (hit.on === 'nothing') return null;
    const handle = handles.find(
      ({ hit: h }) =>
        h.on === hit.on && h.of === hit.of && h.id === hit.id && h.index === hit.index,
    );
    return handle ? { spot: handle } : null;
  }

  const lit = $derived(light && !hasHit(selection, light) ? markOf(light) : null);
  const rings = $derived(selection.map(markOf).filter((mark) => mark !== null));
  const pulled = $derived(busy.type === 'drag' ? busy : null);
  const joined = $derived.by(() => {
    const first = pulled?.joins[0];
    const mark = first?.on === 'node' ? markOf(first) : null;
    return mark && 'ring' in mark ? mark : null;
  });
  const size = $derived(coarse ? 7 : 4.5);
</script>

{#snippet shown(mark: Mark, kind: 'lit' | 'chosen')}
  {#if 'ring' in mark}
    <circle class="ring {kind}" cx={mark.ring.x} cy={mark.ring.y} r={mark.r * k} />
  {:else if 'spot' in mark}
    <circle class="ring {kind}" cx={mark.spot.x} cy={mark.spot.y} r={(size + 5) * k} />
  {:else if 'tip' in mark}
    <circle class="ring {kind}" cx={mark.tip.x} cy={mark.tip.y} r={5 * k} />
  {:else if 'outline' in mark}
    <path class="ring outline {kind}" d={mark.outline} />
  {:else}
    <path class="halo {kind}" d={mark.path} />
  {/if}
{/snippet}

<g class={['edit-layer', { many: selection.length > MANY }]}>
  {#if lit}{@render shown(lit, 'lit')}{/if}
  {#each rings as mark, i (i)}{@render shown(mark, 'chosen')}{/each}

  {#if pulled?.from}
    <path class="was" d={trail([pulled.from, pulled.to])} />
    <circle class="was" cx={pulled.from.x} cy={pulled.from.y} r={9 * k} />
  {/if}
  {#if joined}
    <circle class="ring joins" cx={joined.ring.x} cy={joined.ring.y} r={(joined.r + 5) * k} />
  {/if}

  {#each handles as { x, y, hit } (`${hit.on}:${hit.of}:${hit.id}:${hit.index}`)}
    <circle class={hit.on} cx={x} cy={y} r={(hit.on === 'mid' ? size * 0.8 : size) * k} />
  {/each}

  {#if busy.type === 'stroke'}
    <path class="stroke" d={trail(busy.points)} />
  {:else if busy.type === 'box'}
    <path
      class="box"
      d="M{busy.from.x} {busy.from.y}H{busy.to.x}V{busy.to.y}H{busy.from.x}Z"
      data-edit="box"
    />
  {:else if busy.type === 'ready'}
    <circle class="ring chosen" cx={busy.at.x} cy={busy.at.y} r={30 * k} />
  {/if}
</g>

<style>
  .edit-layer * {
    pointer-events: none;
    vector-effect: non-scaling-stroke;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ring,
  .halo,
  .was,
  .stroke {
    fill: none;
  }
  .ring {
    stroke-width: 3px;
  }
  .many .ring.chosen {
    stroke-width: 1.5px;
  }
  .many .halo.chosen {
    stroke-width: 7px;
  }
  .ring.outline {
    stroke-width: 1.5px;
  }
  .ring.chosen {
    stroke: var(--dl-color-accent2);
  }
  .ring.lit {
    stroke: color-mix(in srgb, var(--dl-color-text) 45%, transparent);
  }
  .ring.joins {
    stroke: var(--dl-color-text);
    stroke-dasharray: 4 5;
  }
  .halo {
    stroke-width: 14px;
  }
  .halo.chosen {
    stroke: color-mix(in srgb, var(--dl-color-accent2) 32%, transparent);
  }
  .halo.lit {
    stroke: color-mix(in srgb, var(--dl-color-text) 25%, transparent);
  }
  .was {
    stroke: var(--dl-color-text-muted);
    stroke-width: 1.5px;
    stroke-dasharray: 4 5;
  }
  .point {
    fill: var(--dl-color-bg-elevated);
    stroke: var(--dl-color-accent2);
    stroke-width: 2.5px;
  }
  .mid {
    fill: var(--dl-color-accent2);
    stroke: var(--dl-color-bg-elevated);
    stroke-width: 1.5px;
  }
  .stroke {
    stroke: var(--dl-color-accent2);
    stroke-width: 3px;
  }
  .box {
    fill: color-mix(in srgb, var(--dl-color-accent2) 12%, transparent);
    stroke: var(--dl-color-accent2);
    stroke-width: 1.5px;
    stroke-dasharray: 6 5;
  }
</style>
