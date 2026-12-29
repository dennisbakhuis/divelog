<script lang="ts">
  import type { Sign } from '#lib/core/dive/signs.js';

  /** A sign made of paths, drawn around (0,0); `k` is map units per screen pixel. */
  let { parts, k = 1 }: { parts: Sign; k?: number } = $props();
</script>

<g transform="scale({k})">
  {#each parts as [style, d, turn], i (i)}
    <path class={style} {d} transform={turn ? `rotate(${turn})` : undefined} />
  {/each}
</g>

<style>
  path {
    vector-effect: non-scaling-stroke;
  }
  .fill {
    fill: currentColor;
  }
  .cut {
    fill: var(--map-bg, var(--dl-color-bg-elevated));
  }
  .ring {
    fill: var(--map-bg, var(--dl-color-bg-elevated));
    stroke: currentColor;
    stroke-width: 2px;
  }
  .line,
  .thin,
  .cutline {
    fill: none;
    stroke: currentColor;
    stroke-width: 2.5px;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .thin,
  .cutline {
    stroke-width: 1.5px;
  }
  .cutline {
    stroke: var(--map-bg, var(--dl-color-bg-elevated));
  }
</style>
