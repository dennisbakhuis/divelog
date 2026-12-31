<script lang="ts">
  import {
    edgeEndpoints,
    edgeKey,
    findNode,
    mapBounds,
    type DiveMapAnnotation,
    type MapNode,
    type MapPoint,
    type SiteMap,
  } from '#lib/core/dive/sitemap.js';
  import type { MapThumb } from '#lib/core/map/thumb.js';

  let {
    map: source,
    annotation = null,
    pieces = [],
    turnAt = null,
  }: {
    /** The drawn map to render as a static thumbnail, or its light outline from `mapThumb`. */
    map: SiteMap | MapThumb;
    /** A dive's route to highlight, if any; needs the full map. */
    annotation?: DiveMapAnnotation | null;
    /** Stretches of the dive that are not a whole line of the map. */
    pieces?: { points: MapPoint[] }[];
    /** Where the dive turned, when that is not at a station. */
    turnAt?: MapPoint | null;
  } = $props();

  const EMPTY: SiteMap = {
    version: 3,
    kind: 'sitemap',
    title: '',
    north: 0,
    nodes: [],
    edges: [],
    areas: [],
    lines: [],
    notes: '',
    origin: null,
    underlay: null,
    to_scale: false,
  };
  const outline = $derived('nodes' in source ? null : source);
  const LAYERS = [
    ['water', 'area water'],
    ['green', 'area green'],
    ['ground', 'area'],
    ['shore', 'shape'],
    ['contour', 'shape depth'],
    ['dashed', 'shape path'],
    ['edges', 'edge'],
    ['jumps', 'edge jump'],
    ['objects', 'dots object'],
    ['entries', 'dots entrance'],
  ] as const;
  // The outline's layers in paint order, one path each.
  const layers = $derived(
    outline
      ? LAYERS.flatMap(([key, cls]) => (outline[key] ? [[cls, outline[key]] as const] : []))
      : [],
  );
  const map = $derived('nodes' in source ? source : EMPTY);

  /** The drawing with the dive on it, which may go past the drawing. */
  const extent = $derived.by(() => {
    const drawn = mapBounds(map, 0);
    const dive = [
      ...(annotation?.path ?? []),
      ...pieces.flatMap((piece) => piece.points),
      ...(turnAt ? [turnAt] : []),
    ];
    return {
      minX: Math.min(drawn.minX, ...dive.map((p) => p.x)),
      minY: Math.min(drawn.minY, ...dive.map((p) => p.y)),
      maxX: Math.max(drawn.maxX, ...dive.map((p) => p.x)),
      maxY: Math.max(drawn.maxY, ...dive.map((p) => p.y)),
    };
  });
  const size = $derived(Math.max(extent.maxX - extent.minX, extent.maxY - extent.minY, 1));
  const box = $derived.by(() => {
    const edge = Math.max(4, size * 0.08);
    const { minX, minY, maxX, maxY } = extent;
    return { minX: minX - edge, minY: minY - edge, maxX: maxX + edge, maxY: maxY + edge };
  });
  const viewBox = $derived(
    outline
      ? `0 0 ${outline.w} ${outline.h}`
      : `${box.minX} ${box.minY} ${box.maxX - box.minX} ${box.maxY - box.minY}`,
  );

  const edges = $derived(
    map.edges.flatMap((edge) => {
      const ends = edgeEndpoints(map, edge);
      return ends ? [{ key: `${edge.from}-${edge.to}`, style: edge.style, ...ends }] : [];
    }),
  );

  const legs = $derived.by(() => {
    const out: { key: string; a: MapNode; b: MapNode }[] = [];
    for (const leg of annotation?.route ?? []) {
      const key = edgeKey(leg.from, leg.to);
      const a = findNode(map, leg.from);
      const b = findNode(map, leg.to);
      if (!a || !b || out.some((o) => o.key === key)) continue;
      out.push({ key, a, b });
    }
    return out;
  });

  const track = $derived(annotation?.path ?? []);
  const turn = $derived.by((): MapPoint | null => {
    if (turnAt) return turnAt;
    if (!annotation) return null;
    if (annotation.turn) return findNode(map, annotation.turn) ?? null;
    if (annotation.turn_at !== null && !annotation.route.length) {
      return annotation.path[annotation.turn_at] ?? null;
    }
    return null;
  });

  function points(list: MapPoint[]): string {
    return list.map((p) => `${p.x},${p.y}`).join(' ');
  }
</script>

<svg class="thumb" {viewBox} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
  {#each layers as [cls, d] (cls)}<path class={cls} {d} />{/each}
  <g class="areas">
    {#each map.areas as area (area.id)}
      <polygon class="area {area.kind}" points={points(area.points)} />
    {/each}
  </g>
  <g class="lines">
    {#each map.lines as line (line.id)}
      {#if line.closed}
        <polygon class="shape {line.kind}" points={points(line.points)} />
      {:else}
        <polyline class="shape {line.kind}" points={points(line.points)} />
      {/if}
    {/each}
  </g>
  <g class="edges">
    {#each edges as edge (edge.key)}
      <line class="edge {edge.style}" x1={edge.a.x} y1={edge.a.y} x2={edge.b.x} y2={edge.b.y} />
    {/each}
  </g>
  {#each map.nodes.filter((n) => n.type === 'entrance' || n.type === 'entry') as node (node.id)}
    <circle class="entrance" cx={node.x} cy={node.y} r={size * 0.02} />
  {/each}
  {#if legs.length || track.length > 1 || pieces.length}
    <g class="dive">
      {#each legs as leg (leg.key)}
        <line class="dive-route" x1={leg.a.x} y1={leg.a.y} x2={leg.b.x} y2={leg.b.y} />
      {/each}
      {#if track.length > 1}
        <polyline class="dive-route track" points={points(track)} />
      {/if}
      {#each pieces as piece, n (n)}
        <polyline class="dive-route track" points={points(piece.points)} />
      {/each}
    </g>
  {/if}
  {#if turn}
    <circle class="turn" cx={turn.x} cy={turn.y} r={size * 0.035} />
  {/if}
</svg>

<style>
  /* Chart colours: survey lines in the action blue, the way in and the dive in the "you are here" ink. */
  .thumb {
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
    color: var(--dl-color-text-muted);
  }
  .area {
    fill: color-mix(in srgb, currentColor 10%, transparent);
    stroke: none;
  }
  .area.depth,
  .area.shallows,
  .area.water {
    fill: color-mix(in srgb, var(--dl-color-accent) 14%, transparent);
  }
  .area.coral,
  .area.reeds,
  .area.green {
    fill: color-mix(in srgb, var(--dl-color-success) 18%, transparent);
  }
  .shape {
    fill: none;
    stroke: color-mix(in srgb, currentColor 70%, transparent);
    stroke-width: 1px;
    stroke-linejoin: round;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  .shape.depth {
    stroke: color-mix(in srgb, var(--dl-color-accent) 50%, transparent);
  }
  .shape.path,
  .shape.wall {
    stroke: currentColor;
    stroke-dasharray: 3 3;
  }
  .edge {
    fill: none;
    stroke: var(--dl-color-accent);
    stroke-width: 1.25px;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .edge.jump,
  .edge.route {
    stroke-dasharray: 3 3;
  }
  .edge.unsurveyed {
    stroke-dasharray: 1 3;
    opacity: 0.6;
  }
  .dots {
    fill: none;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  .dots.object {
    stroke: var(--dl-color-text);
    stroke-width: 3px;
  }
  .dots.entrance {
    stroke: var(--dl-color-accent2);
    stroke-width: 6px;
  }
  .entrance {
    fill: var(--dl-color-accent2);
  }
  .dive-route {
    fill: none;
    stroke: var(--dl-color-accent2);
    stroke-width: 2.5px;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .turn {
    fill: none;
    stroke: var(--dl-color-accent2);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
  }
</style>
