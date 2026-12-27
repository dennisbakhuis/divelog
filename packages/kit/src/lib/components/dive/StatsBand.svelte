<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import type { DiveStats } from '#lib/core/dive/types.js';
  import { headlineTiles, recordTiles } from '#lib/core/dive/stats-view.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { counter } from '#lib/components/anim/counter.js';
  import { reveal } from '#lib/components/anim/reveal.js';

  let { stats }: { stats: DiveStats } = $props();

  const { urls } = getDivelog();
  const headline = $derived(headlineTiles(stats));
  const records = $derived(recordTiles(stats, urls));
  const since = $derived(stats.first_dive ? stats.first_dive.slice(0, 4) : null);

  function numeric(value: string): { n: number; suffix: string; decimals: number } | null {
    const m = /^([\d.]+)(.*)$/.exec(value);
    if (!m) return null;
    const n = Number(m[1]);
    if (!Number.isFinite(n)) return null;
    return { n, suffix: m[2], decimals: m[1].includes('.') ? 1 : 0 };
  }
</script>

<section class="band" {@attach fromAction(reveal, () => ({ stagger: 50 }))}>
  <div class="dl-container">
    <dl class="cartouche">
      {#each headline as tile (tile.label)}
        {const num = $derived(numeric(tile.value))}
        <div class="cell" data-reveal>
          <dt>{tile.label}</dt>
          <dd class="dl-num">
            {#if num}
              <span
                aria-hidden="true"
                {@attach fromAction(counter, () => ({
                  value: num.n,
                  decimals: num.decimals,
                  suffix: num.suffix,
                  group: tile.group,
                }))}
              >
                {tile.value}
              </span><span class="dl-visually-hidden">{tile.value}</span>
            {:else}
              {tile.value}
            {/if}
          </dd>
          {#if tile.note}<span class="note">{tile.note}</span>{/if}
        </div>
      {/each}
    </dl>
    <ul class="records">
      {#each records as tile (tile.label)}
        <li data-reveal>
          <a class="record" href={tile.href}>
            <span class="k">{tile.label}</span>
            <span class="v dl-num">{tile.value}</span>
            {#if tile.note}<span class="note">{tile.note}</span>{/if}
          </a>
        </li>
      {/each}
      {#if since}
        <li class="since" data-reveal>
          <span class="k">Diving since</span>
          <span class="v dl-num">{since}</span>
        </li>
      {/if}
    </ul>
  </div>
</section>

<style>
  .band {
    background: var(--dl-color-bg-elevated);
    border-top: var(--dl-rule-hair) solid var(--dl-color-border);
    border-bottom: var(--dl-rule-hair) solid var(--dl-color-border);
    padding: 40px 0;
  }
  dl {
    margin: 0;
  }
  .cartouche {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    border: var(--dl-rule-ink) solid var(--dl-color-text);
  }
  .cell {
    container-type: inline-size;
    min-width: 0;
    padding: 16px 18px 18px;
  }
  .cell + .cell {
    border-left: var(--dl-rule-hair) solid var(--dl-color-border-strong);
  }
  @media (max-width: 640px) {
    .cartouche {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .cell:nth-child(n + 3) {
      border-top: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    }
    .cell:nth-child(3) {
      border-left: 0;
    }
  }
  .cell dt,
  .record .k {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .cell dd {
    margin: 4px 0 0;
    font-size: clamp(34px, min(5vw, 24cqi), 52px);
    font-weight: 600;
    line-height: 1.05;
    white-space: nowrap;
    color: var(--dl-color-text);
  }
  .note {
    display: block;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    margin-top: 2px;
  }
  .records {
    list-style: none;
    margin: 24px 0 0;
    padding: 0 var(--dl-rule-ink);
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    row-gap: 20px;
  }
  .records li {
    min-width: 0;
    padding: 0 18px;
  }
  .since {
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--dl-color-text-muted);
  }
  .since .k {
    font-size: var(--dl-text-label);
  }
  .since .v {
    font-size: var(--dl-text-h3);
    font-weight: 600;
    line-height: 1.1;
    color: var(--dl-color-text);
  }
  @media (max-width: 640px) {
    .records {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  .record {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-decoration: none;
    color: inherit;
  }
  .record:hover .v {
    text-decoration: underline;
    text-underline-offset: 4px;
  }
  .record .v {
    font-size: var(--dl-text-h3);
    font-weight: 600;
    line-height: 1.1;
    color: var(--dl-color-accent2-ink);
  }
</style>
