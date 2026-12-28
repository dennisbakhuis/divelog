<script lang="ts">
  import { onMount } from 'svelte';
  import type { ProfileMeta, ProfileSample } from '#lib/core/dive/types.js';
  import {
    ceilingSteps,
    clock,
    decoSpans,
    gasSwitches,
    profileFacts,
    sampleAt,
  } from '#lib/core/dive/profile-view.js';
  import { reducedMotion } from '#lib/components/anim/motion.js';
  import Jargon from './Jargon.svelte';

  let {
    samples,
    maxDepth,
    meta = null,
    avgDepth = null,
  }: {
    samples: ProfileSample[];
    maxDepth: number;
    meta?: ProfileMeta | null;
    avgDepth?: number | null;
  } = $props();

  let width = $state(800);
  const W = $derived(Math.max(width, 280));
  const H = 260;
  const PAD = { l: 48, r: 52, t: 22, b: 30 };

  const tMax = $derived(Math.max(...samples.map((s) => s.t), 1));
  const dMax = $derived(Math.max(maxDepth, ...samples.map((s) => s.d)) * 1.08);
  const temps = $derived(
    samples.filter((s) => typeof s.temp === 'number') as (ProfileSample & { temp: number })[],
  );
  const tempRange = $derived(
    temps.length
      ? [Math.min(...temps.map((s) => s.temp)) - 1, Math.max(...temps.map((s) => s.temp)) + 1]
      : [0, 1],
  );

  const x = (t: number) => PAD.l + (t / tMax) * (W - PAD.l - PAD.r);
  const y = (d: number) => PAD.t + (d / dMax) * (H - PAD.t - PAD.b);
  const yTemp = (temp: number) =>
    PAD.t + (1 - (temp - tempRange[0]) / (tempRange[1] - tempRange[0] || 1)) * (H - PAD.t - PAD.b);

  function linePath(points: ProfileSample[]): string {
    return points
      .map((s, i) => `${i ? 'L' : 'M'}${x(s.t).toFixed(1)} ${y(s.d).toFixed(1)}`)
      .join(' ');
  }

  const depthPath = $derived(linePath(samples));
  const areaPath = $derived(
    `${depthPath} L${x(samples[samples.length - 1].t).toFixed(1)} ${y(0)} L${x(samples[0].t).toFixed(1)} ${y(0)} Z`,
  );
  const tempPath = $derived(
    temps
      .map((s, i) => `${i ? 'L' : 'M'}${x(s.t).toFixed(1)} ${yTemp(s.temp).toFixed(1)}`)
      .join(' '),
  );

  const ceiling = $derived(ceilingSteps(samples));
  const ceilingArea = $derived(
    ceiling
      .map(
        (c) =>
          `M${x(c.from).toFixed(1)} ${y(0)} L${x(c.from).toFixed(1)} ${y(c.depth).toFixed(1)} L${x(c.to).toFixed(1)} ${y(c.depth).toFixed(1)} L${x(c.to).toFixed(1)} ${y(0)} Z`,
      )
      .join(' '),
  );
  const ceilingEdge = $derived(
    ceiling
      .map(
        (c) =>
          `M${x(c.from).toFixed(1)} ${y(c.depth).toFixed(1)} L${x(c.to).toFixed(1)} ${y(c.depth).toFixed(1)}`,
      )
      .join(' '),
  );
  const decoPaths = $derived(
    decoSpans(samples).map((span) =>
      linePath(samples.filter((s) => s.t >= span.from && s.t <= span.to)),
    ),
  );
  const switches = $derived(
    gasSwitches(meta).map((s) => ({ ...s, x: x(s.t), depth: sampleAt(samples, s.t)?.d ?? 0 })),
  );
  const breaks = $derived(
    (meta?.surface_breaks ?? [])
      .filter((b) => b.length === 2 && b[1] > b[0])
      .map(([from, to]) => ({ from, to, x0: x(from), x1: x(to) })),
  );
  const facts = $derived(profileFacts(meta, avgDepth));

  const depthTicks = $derived([0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * dMax)));
  const timeTicks = $derived(Array.from({ length: 6 }, (_, i) => Math.round((i / 5) * tMax)));

  let svg = $state<SVGSVGElement>();
  let hovered = $state<ProfileSample | null>(null);

  function probe(event: PointerEvent) {
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const view = ((event.clientX - rect.left) / rect.width) * W;
    const t = ((view - PAD.l) / (W - PAD.l - PAD.r)) * tMax;
    hovered = sampleAt(samples, Math.min(Math.max(t, 0), tMax));
  }

  const readoutLeft = $derived(hovered ? (x(hovered.t) / W) * 100 : 0);
  const readoutFlip = $derived(readoutLeft > 62);

  let pathEl = $state<SVGPathElement>();
  let areaEl = $state<SVGPathElement>();

  onMount(() => {
    if (reducedMotion() || !pathEl || !areaEl) return;
    // Held here: the bindings are empty once the page is left, and the drawing may still run.
    const line = pathEl;
    const area = areaEl;
    const length = line.getTotalLength();
    line.style.strokeDasharray = `${length}`;
    line.style.strokeDashoffset = `${length}`;
    area.style.opacity = '0';
    void import('animejs').then(({ animate }) => {
      animate(line, {
        strokeDashoffset: [length, 0],
        duration: 1800,
        ease: 'inOutSine',
        onComplete: () => {
          line.style.strokeDasharray = '';
          line.style.strokeDashoffset = '';
        },
      });
      animate(area, { opacity: [0, 1], duration: 900, delay: 1200, ease: 'outQuad' });
    });
  });
</script>

<figure class="profile dl-card">
  <div class="stage" bind:clientWidth={width}>
    <svg
      bind:this={svg}
      viewBox="0 0 {W} {H}"
      role="img"
      aria-label="Depth profile: {maxDepth} metres maximum over {Math.round(tMax / 60)} minutes"
      onpointermove={probe}
      onpointerdown={probe}
      onpointerleave={() => (hovered = null)}
    >
      {#each depthTicks as tick (tick)}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(tick)} y2={y(tick)} class="grid" />
        <text x={PAD.l - 8} y={y(tick) + 4} class="axis" text-anchor="end">{tick} m</text>
      {/each}
      {#each timeTicks as tick (tick)}
        <text x={x(tick)} y={H - 6} class="axis" text-anchor="middle">
          {Math.round(tick / 60)}′
        </text>
      {/each}

      {#each breaks as b (b.from)}
        <rect
          class="break"
          x={b.x0}
          y={PAD.t}
          width={Math.max(b.x1 - b.x0, 1)}
          height={H - PAD.t - PAD.b}
        />
        <text x={(b.x0 + b.x1) / 2} y={PAD.t + 14} class="axis break-label" text-anchor="middle">
          surface
        </text>
      {/each}

      {#if ceiling.length}
        <path d={ceilingArea} class="ceiling" />
        <path d={ceilingEdge} class="ceiling-edge" />
      {/if}

      <path d={areaPath} class="area" bind:this={areaEl} />
      <path d={depthPath} class="line" bind:this={pathEl} />
      {#each decoPaths as d, i (i)}
        <path {d} class="deco" />
      {/each}

      {#if temps.length > 1}
        <path d={tempPath} class="temp" />
        <text x={W - PAD.r + 8} y={yTemp(tempRange[1] - 1) + 4} class="axis temp-label">
          {Math.round(tempRange[1] - 1)} °C
        </text>
        <text x={W - PAD.r + 8} y={yTemp(tempRange[0] + 1) + 4} class="axis temp-label">
          {Math.round(tempRange[0] + 1)} °C
        </text>
      {/if}

      {#each switches as s (s.t)}
        <line class="switch" x1={s.x} x2={s.x} y1={PAD.t} y2={y(s.depth)} />
        <circle class="switch-dot" cx={s.x} cy={y(s.depth)} r="4" />
        <text class="axis switch-label" x={s.x} y={PAD.t - 7} text-anchor="middle">{s.label}</text>
      {/each}

      {#if hovered}
        <line class="cursor" x1={x(hovered.t)} x2={x(hovered.t)} y1={PAD.t} y2={H - PAD.b} />
        <circle class="cursor-dot" cx={x(hovered.t)} cy={y(hovered.d)} r="4.5" />
      {/if}
    </svg>

    <div
      class={['readout', { visible: hovered, flip: readoutFlip }]}
      style="left: {readoutLeft}%"
      aria-live="polite"
    >
      {#if hovered}
        <strong>{clock(hovered.t)} · {hovered.d.toFixed(1)} m</strong>
        {#if typeof hovered.temp === 'number'}<span>{hovered.temp} °C</span>{/if}
        {#if hovered.stop}
          <span class="warm">ceiling {hovered.stop} m</span>
        {:else if typeof hovered.ndl === 'number'}
          <span>NDL {hovered.ndl >= 99 ? '99+' : hovered.ndl} min</span>
        {/if}
        {#if typeof hovered.tts === 'number' && hovered.tts > 0}<span>
            TTS {hovered.tts} min
          </span>{/if}
      {/if}
    </div>
  </div>

  {#if facts.length}
    <dl class="facts">
      {#each facts as fact (fact.label)}
        <div>
          <dt><Jargon text={fact.label} /></dt>
          <dd class="num">{fact.value}</dd>
          {#if fact.note}<dd class="note">{fact.note}</dd>{/if}
        </div>
      {/each}
    </dl>
  {/if}

  <figcaption>
    <span><i class="sw depth"></i> depth</span>
    {#if temps.length > 1}<span><i class="sw temp"></i> water temperature</span>{/if}
    {#if ceiling.length}<span><i class="sw ceiling"></i> <Jargon text="deco" /> ceiling</span>{/if}
    {#if decoPaths.length}<span><i class="sw deco"></i> in <Jargon text="deco" /></span>{/if}
    {#if switches.length}<span><i class="sw switch"></i> gas switch</span>{/if}
    <span class="how">hover or touch the chart for the computer's readout</span>
  </figcaption>
</figure>

<style>
  .profile {
    margin: 0;
    padding: 16px 12px 12px;
    background: var(--dl-color-bg-elevated);
  }
  .stage {
    position: relative;
  }
  svg {
    width: 100%;
    height: auto;
    display: block;
    touch-action: pan-y;
    cursor: crosshair;
  }
  .grid {
    stroke: var(--dl-color-border);
    stroke-dasharray: 2 4;
  }
  .axis {
    fill: var(--dl-color-text-muted);
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
    font-size: var(--dl-text-micro);
  }
  .area {
    fill: color-mix(in srgb, var(--dl-color-accent) 18%, transparent);
  }
  .line {
    fill: none;
    stroke: var(--dl-color-accent);
    stroke-width: 2.2;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .deco {
    fill: none;
    stroke: var(--dl-color-error);
    stroke-width: 2.6;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  .ceiling {
    fill: color-mix(in srgb, var(--dl-color-error) 16%, transparent);
  }
  .ceiling-edge {
    fill: none;
    stroke: var(--dl-color-error);
    stroke-width: 1.2;
    stroke-dasharray: 3 3;
  }
  .break {
    fill: color-mix(in srgb, var(--dl-color-text) 5%, transparent);
  }
  .break-label {
    fill: var(--dl-color-text-muted);
  }
  .temp {
    fill: none;
    stroke: var(--dl-color-text-muted);
    stroke-width: 1.4;
    stroke-dasharray: 4 3;
    opacity: 0.85;
  }
  .temp-label {
    fill: var(--dl-color-text-muted);
  }
  .switch {
    stroke: var(--dl-color-success);
    stroke-width: 1;
    stroke-dasharray: 2 3;
  }
  .switch-dot {
    fill: var(--dl-color-success);
    stroke: var(--dl-color-bg-elevated);
    stroke-width: 1.5;
  }
  .switch-label {
    fill: var(--dl-color-success);
  }
  .cursor {
    stroke: var(--dl-color-text-muted);
    stroke-width: 1;
  }
  .cursor-dot {
    fill: var(--dl-color-text);
    stroke: var(--dl-color-bg-elevated);
    stroke-width: 1.5;
  }
  .readout {
    position: absolute;
    top: 8px;
    transform: translateX(12px);
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 6px 10px;
    border-radius: var(--dl-radius-sm);
    background: color-mix(in srgb, var(--dl-color-surface) 94%, transparent);
    border: 1px solid var(--dl-color-border-strong);
    box-shadow: var(--dl-shadow-md);
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.12s ease;
    white-space: nowrap;
  }
  .readout.flip {
    transform: translateX(calc(-100% - 12px));
  }
  .readout.visible {
    opacity: 1;
  }
  .readout strong {
    color: var(--dl-color-text);
    font-weight: 500;
  }
  .readout .warm {
    color: var(--dl-color-error);
  }
  figcaption {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    padding: 8px 6px 0;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .how {
    margin-left: auto;
  }
  .sw {
    display: inline-block;
    width: 14px;
    height: 2px;
    vertical-align: middle;
    margin-right: 6px;
  }
  .sw.depth {
    background: var(--dl-color-accent);
  }
  .sw.temp {
    background: var(--dl-color-text-muted);
  }
  .sw.deco {
    background: var(--dl-color-error);
    height: 3px;
  }
  .sw.ceiling {
    height: 8px;
    background: color-mix(in srgb, var(--dl-color-error) 28%, transparent);
    border-bottom: 1px dashed var(--dl-color-error);
  }
  .sw.switch {
    background: var(--dl-color-success);
  }
  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
    gap: 12px 16px;
    margin: 14px 0 0;
    padding: 12px 6px 0;
    border-top: var(--dl-rule-hair) solid var(--dl-color-border);
  }
  .facts dt {
    font-size: var(--dl-text-label);
    font-weight: 500;
    color: var(--dl-color-text-muted);
  }
  .facts dd {
    margin: 2px 0 0;
    font-size: var(--dl-text-body);
    font-weight: 500;
    color: var(--dl-color-text);
  }
  .facts dd.num {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
    font-size: 1.375rem;
  }
  .facts dd.note {
    display: block;
    margin: 0;
    font-size: var(--dl-text-micro);
    font-weight: 400;
    color: var(--dl-color-text-muted);
  }
  @media (max-width: 480px) {
    .how {
      display: none;
    }
  }
</style>
