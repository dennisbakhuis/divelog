<script lang="ts">
  import { onMount } from 'svelte';
  import MapLegend from './MapLegend.svelte';
  import MapList from './MapList.svelte';
  import MapSheet from './MapSheet.svelte';
  import SiteMapView from './SiteMapView.svelte';
  import SiteAttribution from './SiteAttribution.svelte';
  import type { Attribution, MapRef, SiteDiveRoute, SiteOrigin } from '#lib/core/dive/types.js';
  import { mapCredit, mapFromCommons } from '#lib/core/dive/sharing.js';
  import { overlayShapes } from '#lib/core/map/sheet.js';
  import { formatDate } from '#lib/core/dive/format.js';
  import { defaultTitle, mapSummary, normalizeSiteMap, routeKeys } from '#lib/core/dive/sitemap.js';
  import { overlayView } from '#lib/core/dive/overlay-view.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import Tabs from '#lib/components/ui/Tabs.svelte';

  const { urls } = getDivelog();

  let {
    maps,
    siteName,
    owner = false,
    defaultRef = null,
    routes = [],
    origin = 'log',
    attribution = null,
    editHref = null,
  }: {
    maps: MapRef[];
    siteName: string;
    owner?: boolean;
    defaultRef?: string | null;
    /** Logged dives with a route on one of the drawn maps. */
    routes?: SiteDiveRoute[];
    /** Where the site comes from; maps taken from the commons get an attribution line. */
    origin?: SiteOrigin;
    attribution?: Attribution | null;
    /** The owner's page that edits the maps of this site; "Edit map" under a drawn map. */
    editHref?: string | null;
  } = $props();

  let current = $state(0);
  let panel = $state<HTMLElement>();

  // The map editor links to the map that was drawn, which need not be the first.
  onMount(() => {
    const linked = maps.findIndex((m) => m.drawn && location.hash === `#map-${m.drawn.id}`);
    if (linked < 0) return;
    current = linked;
    panel?.scrollIntoView({ block: 'start' });
  });
  const active = $derived(maps[Math.min(current, maps.length - 1)]);
  const drawn = $derived(
    active?.drawn ? { ...active.drawn, ...normalizeSiteMap(active.drawn) } : null,
  );
  const fromCommons = $derived(!!active && mapFromCommons(active, origin));

  // Which dive's route to overlay: every dive together (the lines ever dived), one dive, or none.
  let shown = $state<'all' | 'none' | number>('all');
  const dived = $derived.by(() => {
    if (!drawn) return [];
    return routes
      .filter((r) => r.annotation.map_id === drawn.id)
      .map((r) => {
        // Drawn on a map that was drawn anew since: it belongs on that one, not on this.
        const elsewhere = !!r.overlay?.old_map;
        const view = elsewhere ? null : overlayView(drawn, r.annotation, r.overlay?.was);
        return { ...r, view };
      });
  });
  const selected = $derived(
    typeof shown === 'number' ? dived.find((r) => r.number === shown) : undefined,
  );
  const routeSet = $derived.by(() => {
    if (!dived.length || shown === 'none') return null;
    if (selected) return selected.view ? routeKeys(selected.view.shown) : null;
    return new Set(dived.flatMap((r) => (r.view ? [...routeKeys(r.view.shown)] : [])));
  });
  // Every dive together overlays the free-drawn tracks too, not just the legs on the line.
  const tracks = $derived(
    selected || shown === 'none'
      ? []
      : dived
          .flatMap(({ view }) =>
            view
              ? [
                  { path: view.shown.path, turn: view.shown.turn_at },
                  ...view.pieces.map((piece) => ({ path: piece.points, turn: null })),
                ]
              : [],
          )
          .filter((t) => t.path.length > 1),
  );

  /** The sheet to print or save: the map, with the one dive that is shown on it. */
  function sheet() {
    const map = drawn!;
    return {
      map,
      title: active.title || defaultTitle(map.kind),
      subtitle: [
        siteName,
        selected ? `Dive #${selected.number}, ${formatDate(selected.date)}` : mapSummary(map),
      ].join(' · '),
      overlay: selected?.view ? overlayShapes(map, selected.view) : [],
      note: selected?.view?.shown.note,
      credit: fromCommons ? mapCredit(attribution) : undefined,
    };
  }

  const LABEL: Record<MapRef['collection'], string> = {
    drawn: 'Drawn',
    seed: 'Sketch',
    reference: 'Reference',
  };
</script>

{#if maps.length}
  <!-- The id a link asks for: the router goes to the top when it finds none. -->
  <section
    class="panel dl-card"
    id={active?.drawn ? `map-${active.drawn.id}` : undefined}
    bind:this={panel}
  >
    <Tabs
      tabs={maps.map((m) => ({ id: m.ref, label: m.title, class: m.public ? '' : 'private' }))}
      bind:active={
        () => active?.ref ?? '',
        (ref) =>
          (current = Math.max(
            0,
            maps.findIndex((m) => m.ref === ref),
          ))
      }
      label="Maps of {siteName}"
      variant="pills"
      listClass="tabs"
      tablistAlways={owner}
    >
      {#snippet tab(t)}
        {const m = $derived(maps.find((x) => x.ref === t.id))}
        {#if m}
          <span class="coll">{LABEL[m.collection]}</span>
          {m.title}
          {#if defaultRef === m.ref}<span class="first">· shown first</span>{/if}
        {/if}
      {/snippet}
      {#snippet panel()}
        {@render body()}
      {/snippet}
    </Tabs>
  </section>
{/if}

{#snippet body()}
  {#if active}
    {#if !active.public}
      <p class="warning">
        <strong>Not for publication.</strong>
        {active.warning ?? 'Third-party map kept for reference; only you can see it.'}
        {#if active.credit}<span class="credit">Source: {active.credit}</span>{/if}
      </p>
    {/if}
    {#if active.collection === 'drawn' && drawn}
      {#if dived.length}
        <div class="tabs dives" role="group" aria-label="Dives on this map">
          <button
            type="button"
            aria-pressed={shown === 'all' || (typeof shown === 'number' && !selected)}
            class={{ active: shown === 'all' || (typeof shown === 'number' && !selected) }}
            onclick={() => (shown = 'all')}
          >
            All dived lines
          </button>
          {#each dived as r (r.number)}
            <button
              type="button"
              aria-pressed={selected?.number === r.number}
              class={{ active: selected?.number === r.number }}
              title={r.title}
              onclick={() => (shown = r.number)}
            >
              {formatDate(r.date)} · #{r.number}{#if r.title}<span class="dl-visually-hidden">
                  , {r.title}
                </span>{/if}
            </button>
          {/each}
          <button
            type="button"
            aria-pressed={shown === 'none'}
            class={{ active: shown === 'none' }}
            onclick={() => (shown = 'none')}
          >
            Map only
          </button>
          {#if selected}<a class="open" href={urls.dive(selected.number)}>
              Open dive <span class="dl-num">#{selected.number}</span>
            </a>{/if}
        </div>
      {/if}
      {#if owner && editHref}
        <a
          class="dl-btn dl-btn-ghost dl-btn-sm edit"
          href="{editHref}?edit={encodeURIComponent(drawn.id)}"
        >
          Edit map
        </a>
      {/if}
      <SiteMapView
        map={drawn}
        title="{active.title} of {siteName}"
        route={routeSet}
        legs={selected?.view?.shown.route ?? []}
        legPhase={selected?.view?.phases ?? null}
        pieces={selected?.view?.pieces ?? []}
        turnAt={selected?.view?.turnAt ?? null}
        endAt={selected?.view?.endAt ?? null}
        path={selected?.view?.shown.path ?? []}
        pathTurn={selected?.view?.shown.turn_at ?? null}
        {tracks}
        turn={selected?.view?.shown.turn ?? null}
        pins={selected?.view?.shown.pins ?? []}
      />
      {#if selected && !selected.view}
        <p class="muted prose">
          This dive was drawn on an older map. Open the dive to see its route on that one.
        </p>
      {/if}
      {#if selected?.annotation.note}<p class="muted prose">{selected.annotation.note}</p>{/if}
      <div class="foot">
        <MapLegend map={drawn} dive={selected?.view ?? null} />
        <span class="muted dl-num">{defaultTitle(drawn.kind)} · {mapSummary(drawn)}</span>
      </div>
      <MapSheet source={sheet} />
      <MapList map={drawn} dive={selected?.view?.placed ?? null} />
      {#if drawn.notes}<p class="muted prose">{drawn.notes}</p>{/if}
    {:else if active.url}
      <figure class={['image', { reference: active.collection === 'reference' }]}>
        <img src={active.url} alt="{active.title} of {siteName}" loading="lazy" />
        {#if active.credit}<figcaption>{active.credit}</figcaption>{/if}
      </figure>
    {/if}
    {#if fromCommons}<SiteAttribution {origin} {attribution} variant="map" />{/if}
  {/if}
{/snippet}

<style>
  .edit {
    align-self: flex-start;
    min-height: var(--dl-tap-min, 44px);
  }
  .panel {
    scroll-margin-top: calc(var(--dl-header-h, 0px) + 16px);
    padding: 12px;
    background: var(--dl-color-bg-elevated);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .panel > :global(.dl-tabpanel:not([hidden])) {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .tabs {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: center;
  }
  .tabs button {
    background: none;
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    min-height: 36px;
    padding: 4px 12px;
    color: var(--dl-color-text-muted);
    font: inherit;
    font-size: var(--dl-text-label);
    display: inline-flex;
    gap: 6px;
    align-items: center;
    cursor: pointer;
  }
  .tabs button:hover {
    border-color: var(--dl-color-link);
    color: var(--dl-color-text);
  }
  .tabs button.active {
    color: var(--dl-color-text);
    border-color: var(--dl-color-accent);
    background: var(--dl-color-accent-soft);
  }
  .tabs button:focus-visible {
    outline: var(--dl-focus-ring);
    outline-offset: var(--dl-focus-offset);
  }
  .panel :global(.dl-tab.private) {
    border-style: dashed;
  }
  .coll {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .first {
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
  .open {
    margin-left: auto;
    font-size: var(--dl-text-label);
    color: var(--dl-color-link);
  }
  .open:hover {
    color: var(--dl-color-link-hover);
  }
  .warning {
    margin: 0;
    max-width: 70ch;
    padding: 8px 12px;
    border-radius: var(--dl-radius-sm);
    border: var(--dl-rule-hair) dashed var(--dl-color-border-control);
    color: var(--dl-color-text);
    font-size: var(--dl-text-label);
  }
  .warning .credit {
    display: block;
    color: var(--dl-color-text-muted);
  }
  .image {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .image img {
    width: 100%;
    height: auto;
    display: block;
    border-radius: var(--dl-radius-sm);
    background: var(--dl-color-surface);
  }
  .image figcaption {
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
    text-align: right;
  }
  .foot {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    flex-wrap: wrap;
  }
  .muted {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
    margin: 0;
  }
  .panel :global(.dl-attribution),
  .prose {
    max-width: var(--dl-measure);
  }
  .prose {
    font-size: var(--dl-text-small);
    line-height: 1.55;
    text-wrap: pretty;
  }
</style>
