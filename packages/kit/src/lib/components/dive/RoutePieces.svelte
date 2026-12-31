<script lang="ts">
  import { arrowPath, arrowShift } from '#lib/core/dive/signs.js';
  import type { MapPoint } from '#lib/core/dive/sitemap.js';
  import type { RoutePiece } from '#lib/core/dive/overlay-view.js';

  let {
    pieces,
    turnAt = null,
    endAt = null,
    k,
    lengths = false,
  }: {
    /** The stretches of a dive that are not a whole line of the map. */
    pieces: RoutePiece[];
    /** Where the dive turned, when that is not at a station. */
    turnAt?: MapPoint | null;
    /** Where the dive ended, when that is not where it began. */
    endAt?: MapPoint | null;
    /** One CSS pixel in map units. */
    k: number;
    /** Lengths are written in the middle of the lines: the arrows stand before them. */
    lengths?: boolean;
  } = $props();

  type Arrow = { x: number; y: number; angle: number };

  /** An arrow on every leg with room for one, and at least one per piece; `share` along the leg. */
  function arrows(points: MapPoint[], share: number): Arrow[] {
    const legs = points.slice(1).map((b, i) => {
      const a = points[i];
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      const at = lengths && long ? 0.5 - (arrowShift(long / k) * k) / long : share;
      return {
        x: a.x + (b.x - a.x) * at,
        y: a.y + (b.y - a.y) * at,
        angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
        long,
      };
    });
    const roomy = legs.filter((leg) => leg.long > 24 * k);
    if (roomy.length || !legs.length) return roomy;
    return [legs.reduce((best, leg) => (leg.long > best.long ? leg : best))];
  }
  const line = (points: MapPoint[]) => points.map((p) => `${p.x},${p.y}`).join(' ');
</script>

{#if pieces.length}
  <g class="pieces" role="img" aria-label="Track of the dive">
    {#each pieces as piece, n (n)}
      <polyline
        class={['piece', piece.phase, piece.kind && 'other', piece.kind]}
        points={line(piece.points)}
      />
      {#if piece.both}<polyline class="piece both" points={line(piece.points)} />{/if}
      {#if piece.kind === 'scooter'}<polyline class="core" points={line(piece.points)} />{/if}
      <!-- Gone both ways, the second arrow keeps clear of the first. -->
      {#each arrows(piece.points, piece.both ? 0.66 : 0.5) as arrow, i (i)}
        <path
          class={['arrow', piece.phase]}
          d={arrowPath(k)}
          transform="translate({arrow.x} {arrow.y}) rotate({arrow.angle})"
        />
      {/each}
    {/each}
  </g>
{/if}
{#if endAt}<circle class="end-ring" cx={endAt.x} cy={endAt.y} r={8 * k} />{/if}
{#if turnAt}<circle class="turn-ring" cx={turnAt.x} cy={turnAt.y} r={9 * k} />{/if}

<style>
  .pieces,
  .end-ring,
  .turn-ring {
    pointer-events: none;
  }
  /* The same strokes as in `RouteLayer`, which draws them in the editor. */
  .piece,
  .core {
    fill: none;
    stroke: var(--way-in);
    stroke-width: 4px;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .piece.out {
    stroke: var(--way-out);
  }
  .piece.other {
    stroke-width: 7px;
  }
  .piece.surface {
    stroke-width: 4px;
    stroke-dasharray: 1 8;
  }
  .piece.both {
    stroke-dasharray: 9 9;
  }
  .core {
    stroke: var(--map-bg);
    stroke-width: 2.5px;
  }
  .arrow {
    fill: var(--way-in);
    stroke: var(--map-bg);
    stroke-width: 1.5px;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .arrow.out {
    fill: var(--way-out);
  }
  .turn-ring {
    fill: none;
    stroke: var(--dl-color-accent2);
    stroke-width: 2px;
    stroke-dasharray: 4 3;
    vector-effect: non-scaling-stroke;
  }
  .end-ring {
    fill: none;
    stroke: var(--way-in);
    stroke-width: 2.5px;
    vector-effect: non-scaling-stroke;
  }
</style>
