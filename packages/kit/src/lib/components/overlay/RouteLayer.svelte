<script lang="ts">
  import { SvelteMap } from 'svelte/reactivity';
  import MapSign from '#lib/components/dive/MapSign.svelte';
  import { knownMark } from '#lib/core/dive/marks.js';
  import type { OverlayPart, OverlayTurn } from '#lib/core/dive/overlay.js';
  import { MARK_SIGNS } from '#lib/core/dive/signs.js';
  import { edgeKey, type DiveMapPin, type MapPoint } from '#lib/core/dive/sitemap.js';
  import type { Layer } from '#lib/core/map/act.js';
  import { kindAt, ringOf } from './handles.js';

  let {
    layer,
    parts,
    turned = null,
    loose = [],
    current = null,
    stretch = null,
    ghost = [],
    pins = [],
    chosenPin = null,
  }: {
    layer: Layer;
    parts: OverlayPart[];
    turned?: OverlayTurn | null;
    /** `part:leg` of the legs that are off the line of a cave map. */
    loose?: string[];
    /** The part being drawn; the others are fainter. */
    current?: string | null;
    stretch?: { part: string; from: number; to: number } | null;
    /** The shape before it was placed on a new map. */
    ghost?: MapPoint[][];
    /** The marks of the dive, drawn with their sign. */
    pins?: DiveMapPin[];
    chosenPin?: string | null;
  } = $props();

  const k = $derived(layer.k);
  const line = (points: MapPoint[]) => points.map((p) => `${p.x},${p.y}`).join(' ');
  const off = $derived(new Set(loose));

  type Leg = {
    a: MapPoint;
    b: MapPoint;
    phase: 'in' | 'out';
    both: boolean;
    kind: string | null;
    loose: boolean;
    faint: boolean;
    chosen: boolean;
  };

  const legs = $derived.by(() => {
    const seen = new SvelteMap<string, Leg>();
    const out: Leg[] = [];
    const turnPart = parts.findIndex((p) => p.id === turned?.part);
    parts.forEach((part, n) => {
      const ring = ringOf(part);
      for (let i = 0; i < ring.length - 1; i++) {
        const [a, b] = [ring[i], ring[i + 1]];
        const ends = [a, b].map((p) => p.node ?? `${p.x.toFixed(1)},${p.y.toFixed(1)}`);
        const key = edgeKey(ends[0], ends[1]);
        const before = seen.get(key);
        let phase: 'in' | 'out' = before ? 'out' : 'in';
        if (turnPart >= 0)
          phase = n < turnPart || (n === turnPart && i < turned!.point) ? 'in' : 'out';
        const leg: Leg = {
          a,
          b,
          phase,
          both: !!before && before.phase !== phase,
          kind: kindAt(part, i),
          loose: off.has(`${part.id}:${i}`),
          faint: !!current && part.id !== current,
          chosen: stretch?.part === part.id && i >= stretch.from && i <= stretch.to,
        };
        seen.set(key, leg);
        out.push(leg);
      }
    });
    return out;
  });

  const arrows = $derived(
    legs.flatMap((leg) => {
      const long = Math.hypot(leg.b.x - leg.a.x, leg.b.y - leg.a.y);
      if (long <= 40 * k) return [];
      const share = leg.both ? 0.66 : 0.5;
      return [
        {
          x: leg.a.x + (leg.b.x - leg.a.x) * share,
          y: leg.a.y + (leg.b.y - leg.a.y) * share,
          angle: (Math.atan2(leg.b.y - leg.a.y, leg.b.x - leg.a.x) * 180) / Math.PI,
          phase: leg.phase,
        },
      ];
    }),
  );

  const ends = $derived(
    parts
      .filter((p) => p.points.length)
      .map((p) => ({
        id: p.id,
        start: p.points[0],
        end: p.closed || p.points.length < 2 ? null : p.points[p.points.length - 1],
      })),
  );
  const turn = $derived(parts.find((p) => p.id === turned?.part)?.points[turned?.point ?? -1]);
</script>

<g class="route-layer" aria-hidden="true">
  {#if layer.place === 'under'}
    {#each ghost as points, i (i)}<polyline class="ghost" points={line(points)} />{/each}
    {#each legs.filter((l) => l.chosen) as leg, i (i)}
      <polyline class="halo" points={line([leg.a, leg.b])} />
    {/each}
    {#each legs as leg, i (i)}
      <polyline
        class={[
          'way',
          leg.phase,
          leg.kind && 'other',
          leg.kind,
          { loose: leg.loose, faint: leg.faint },
        ]}
        points={line([leg.a, leg.b])}
      />
      {#if leg.both}<polyline class="way both" points={line([leg.a, leg.b])} />{/if}
      {#if leg.kind === 'scooter'}<polyline class="core" points={line([leg.a, leg.b])} />{/if}
    {/each}
    {#each arrows as arrow, i (i)}
      <path
        class={['arrow', arrow.phase]}
        d="M{-4 * k} {-3.5 * k}L{3.5 * k} 0L{-4 * k} {3.5 * k}Z"
        transform="translate({arrow.x} {arrow.y}) rotate({arrow.angle})"
      />
    {/each}
  {:else}
    {#each ends as { id, start, end } (id)}
      <circle class="start" cx={start.x} cy={start.y} r={5 * k} />
      {#if end}<circle class="end" cx={end.x} cy={end.y} r={9 * k} />{/if}
    {/each}
    {#if turn}<circle class="turn" cx={turn.x} cy={turn.y} r={13 * k} />{/if}
    {#each pins as pin (pin.id)}
      {#if pin.kind}
        <g
          class={['mark', { chosen: pin.id === chosenPin }]}
          transform="translate({pin.x} {pin.y}) rotate({-layer.turn})"
        >
          <path
            class="box"
            d="M0 0L{-6 * k} {-7 * k}H{-13 * k}V{-31 * k}H{13 * k}V{-7 * k}H{6 * k}Z"
          />
          <g transform="translate(0 {-19 * k})">
            <MapSign parts={MARK_SIGNS[knownMark(pin.kind)]} {k} />
          </g>
        </g>
      {/if}
    {/each}
  {/if}
</g>

<style>
  .route-layer {
    pointer-events: none;
  }
  polyline,
  circle,
  .arrow,
  .box {
    fill: none;
    vector-effect: non-scaling-stroke;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .way {
    stroke: var(--way-in);
    stroke-width: 4px;
  }
  .way.out {
    stroke: var(--way-out);
  }
  .way.other {
    stroke-width: 7px;
  }
  .way.surface {
    stroke-width: 4px;
    stroke-dasharray: 1 8;
  }
  .way.loose {
    stroke-dasharray: 4 8;
  }
  .way.both {
    stroke: var(--way-in);
    stroke-dasharray: 9 9;
  }
  .core {
    stroke: var(--map-bg);
    stroke-width: 2.5px;
  }
  .faint {
    opacity: 0.7;
  }
  .halo {
    stroke: color-mix(in srgb, var(--dl-color-accent2) 32%, transparent);
    stroke-width: 16px;
  }
  .ghost {
    stroke: var(--dl-color-text-muted);
    stroke-width: 2px;
    stroke-dasharray: 5 6;
  }
  .arrow {
    fill: var(--way-in);
    stroke: var(--map-bg);
    stroke-width: 1px;
  }
  .arrow.out {
    fill: var(--way-out);
  }
  .start {
    fill: var(--way-in);
    stroke: var(--map-bg);
    stroke-width: 2px;
  }
  .end {
    stroke: var(--dl-color-accent2);
    stroke-width: 2px;
  }
  .turn {
    stroke: var(--dl-color-accent2);
    stroke-width: 2px;
    stroke-dasharray: 4 3;
  }
  .mark {
    color: var(--dl-color-bg-elevated);
    --map-bg: var(--dl-color-accent2);
  }
  .mark .box {
    fill: var(--dl-color-accent2);
    stroke: var(--dl-color-bg-elevated);
    stroke-width: 1.5px;
  }
  .mark.chosen .box {
    stroke: var(--dl-color-text);
    stroke-width: 3px;
  }
</style>
