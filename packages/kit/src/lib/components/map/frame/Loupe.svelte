<script lang="ts">
  import type { MapPoint } from '#lib/core/dive/sitemap.js';
  import { nearby, type Scene } from '#lib/core/map/hit.js';

  /** What lies under the finger, larger and out of its way. Only what is near is drawn. */
  let {
    scene,
    at,
    k,
    turn,
    side,
  }: {
    scene: Scene;
    /** The middle, in map metres. */
    at: MapPoint;
    /** Metres in one screen pixel. */
    k: number;
    turn: number;
    side: 'left' | 'right';
  } = $props();

  const SIZE = 128;
  const TIMES = 3;
  /** Pixels of the drawing around the middle that are looked at. */
  const REACH = 30;

  const near = $derived(nearby(scene, at, REACH * k));
  const scale = $derived(TIMES / k);
</script>

<div class="loupe {side}" aria-hidden="true">
  <svg viewBox="{-SIZE / 2} {-SIZE / 2} {SIZE} {SIZE}" width={SIZE} height={SIZE}>
    <g transform="rotate({turn}) scale({scale}) translate({-at.x} {-at.y})">
      {#each near.legs as { of, a, b }, i (i)}
        <line class={of} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      {/each}
      {#each near.extras as { a, b }, i (i)}
        <line class="extra" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      {/each}
      {#each near.dots as dot (dot.id)}
        <circle class={{ object: dot.object }} cx={dot.x} cy={dot.y} r={(dot.object ? 4 : 2) * k} />
      {/each}
      {#each near.pins as pin (pin.id)}
        <circle class="mark" cx={pin.x} cy={pin.y} r={2 * k} />
      {/each}
    </g>
    <circle class="spot" r="13" />
    <path class="cross" d="M-22 0h14M8 0h14M0 -22v14M0 8v14" />
  </svg>
</div>

<style>
  .loupe {
    position: absolute;
    z-index: 1;
    top: 10px;
    width: 128px;
    height: 128px;
    box-sizing: border-box;
    border: 2px solid var(--dl-color-text);
    border-radius: 50%;
    overflow: hidden;
    background: var(--dl-color-bg-elevated);
    pointer-events: none;
  }
  .left {
    left: 10px;
  }
  .right {
    right: 10px;
  }
  svg {
    display: block;
    margin: -2px;
  }
  svg * {
    vector-effect: non-scaling-stroke;
  }
  line {
    stroke: var(--dl-color-accent);
    stroke-width: 4px;
    stroke-linecap: round;
  }
  .line,
  .area {
    stroke-width: 2px;
  }
  .extra {
    stroke: var(--dl-color-accent2);
  }
  circle {
    fill: var(--dl-color-accent);
  }
  .object {
    fill: none;
    stroke: var(--dl-color-accent);
    stroke-width: 3px;
  }
  .mark {
    fill: var(--dl-color-accent2);
  }
  .spot,
  .cross {
    fill: none;
    stroke: var(--dl-color-accent2);
    stroke-width: 2.5px;
  }
</style>
