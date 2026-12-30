<script lang="ts">
  import MapSign from './MapSign.svelte';
  import { knownMark } from '#lib/core/dive/marks.js';
  import { flagPath, FLAG_SIGN_Y, MARK_SIGNS } from '#lib/core/dive/signs.js';

  /** A mark of a dive: a flag with its sign, its tip at (0,0); `k` is map units per pixel. */
  let { kind, k = 1, chosen = false }: { kind: string; k?: number; chosen?: boolean } = $props();
</script>

<g class={['mark', { chosen }]}>
  <path class="box" d={flagPath(k)} />
  <g transform="translate(0 {FLAG_SIGN_Y * k})">
    <MapSign parts={MARK_SIGNS[knownMark(kind)]} {k} />
  </g>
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
</style>
