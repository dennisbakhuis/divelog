<script lang="ts">
  import MapSign from './MapSign.svelte';
  import { knownMark } from '#lib/core/dive/marks.js';
  import { flagPath, flagPlate, FLAG_SIGN_Y, MARK_SIGNS } from '#lib/core/dive/signs.js';

  /** A mark of a dive: a flag with its sign, its tip at (0,0); `k` is map units per pixel. */
  let {
    kind,
    k = 1,
    chosen = false,
    number = null,
  }: {
    kind: string;
    k?: number;
    chosen?: boolean;
    /** Its place in the list under the map. */
    number?: number | null;
  } = $props();
  const plate = $derived(number === null ? null : flagPlate(number));
</script>

<g class={['mark', { chosen }]}>
  <path class="box" d={flagPath(k)} />
  <g transform="translate(0 {FLAG_SIGN_Y * k})">
    <MapSign parts={MARK_SIGNS[knownMark(kind)]} {k} />
  </g>
  {#if plate}
    <rect
      class="plate"
      x={plate.x * k}
      y={plate.y * k}
      width={plate.w * k}
      height={plate.h * k}
      rx={(plate.h / 2) * k}
    />
    <text
      class="pin-number"
      x={(plate.x + plate.w / 2) * k}
      y={(plate.y + plate.h / 2) * k}
      font-size={11 * k}
      dominant-baseline="central"
      text-anchor="middle"
    >
      <!-- The space keeps number and note apart where they are read as one name. -->
      {`${number} `}
    </text>
  {/if}
</g>

<style>
  .mark {
    color: var(--dl-color-bg-elevated);
    --map-bg: var(--dl-color-accent2);
  }
  .box {
    fill: var(--dl-color-accent2);
    stroke: var(--dl-color-bg-elevated);
    stroke-width: 1.5px;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .chosen .box {
    stroke: var(--dl-color-text);
    stroke-width: 3px;
  }
  .plate {
    fill: var(--dl-color-bg-elevated);
    stroke: var(--dl-color-accent2);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
  }
  .pin-number {
    fill: var(--dl-color-text);
    font-weight: 700;
  }
</style>
