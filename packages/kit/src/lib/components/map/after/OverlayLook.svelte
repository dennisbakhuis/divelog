<script lang="ts">
  import { untrack } from 'svelte';
  import SiteMapView from '#lib/components/dive/SiteMapView.svelte';
  import Segments from '#lib/components/map/frame/Segments.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import { adminApi, adminJson, AdminApiError } from '#lib/core/admin/client.js';
  import { saveOverlay } from '#lib/core/admin/overlay-save.js';
  import { looksText, type MapClient } from '#lib/core/admin/map-save.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { formatDate } from '#lib/core/dive/format.js';
  import { acceptPlaced, closeOverlay } from '#lib/core/dive/overlay-edit.js';
  import { overlayView, type OverlayView } from '#lib/core/dive/overlay-view.js';
  import {
    extentOf,
    normalizeSiteMap,
    routeKeys,
    type SiteMap,
    type SiteMapOut,
  } from '#lib/core/dive/sitemap.js';
  import type { DiveAdmin, MapRef, Site } from '#lib/core/dive/types.js';
  import type { Layer } from '#lib/core/map/act.js';
  import { IDENTITY, type View } from '#lib/core/map/viewport.js';
  import { lookSentence } from './look-sentence.js';

  let {
    dives,
    onclose,
    client = adminJson,
    diveHref,
  }: {
    /** The numbers of the dives to look at, the first one first. */
    dives: number[];
    onclose: () => void;
    client?: MapClient;
    /** Where "Open the dive" goes; by default its drawing on the page that edits it. */
    diveHref?: (number: number) => string;
  } = $props();

  const { urls } = getDivelog();

  type Drawn = { map: SiteMap; view: OverlayView };
  type Loaded = {
    dive: DiveAdmin;
    before: Drawn | null;
    after: Drawn | null;
    sentence: string;
    look: boolean;
    /** The map was drawn anew: the dive is still on the old one. */
    anew: boolean;
  };
  type Side = 'before' | 'after';

  let index = $state(0);
  let loaded = $state.raw<Loaded | null>(null);
  let failed = $state('');
  let attempt = $state(0);
  let saving = $state(false);
  let unsaved = $state('');
  let side = $state<Side>('after');
  let readerView = $state.raw<View>(IDENTITY);
  let wide = $state(false);

  const number = $derived(dives[index]);
  const href = $derived((diveHref ?? ((n: number) => `${urls.admin.dive(n)}#map`))(number));

  $effect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(min-width: 900px)');
    wide = query.matches;
    const sync = (e: MediaQueryListEvent) => (wide = e.matches);
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  });

  $effect(() => {
    void attempt;
    const wanted = number;
    untrack(() => void load(wanted));
  });

  /** The drawn map as it is now, from the site that holds it. */
  async function currentMap(siteId: string, mapId: string): Promise<SiteMapOut | null> {
    const site = await client<Site>(adminApi('sites', siteId));
    return site.maps.map((m: MapRef) => m.drawn).find((m) => m?.id === mapId) ?? null;
  }

  async function load(wanted: number) {
    loaded = null;
    failed = unsaved = '';
    side = 'after';
    readerView = IDENTITY;
    try {
      const dive = await client<DiveAdmin>(adminApi('dives', wanted));
      const annotation = dive.map_annotation;
      if (!annotation) throw new AdminApiError(404, 'This dive has nothing drawn on a map.');
      const anew = !!dive.overlay?.old_map;
      const [now, then] = await Promise.all([
        dive.site_id ? currentMap(dive.site_id, annotation.map_id) : null,
        client<SiteMapOut>(
          adminApi('maps', annotation.map_id, 'versions', annotation.revision),
        ).catch(() => (anew ? (dive.map ?? null) : null)),
      ]);
      if (wanted !== number) return;
      const drawn = (map: SiteMapOut | null, was?: NonNullable<typeof dive.overlay>['was']) => {
        if (!map) return null;
        const whole = { ...map, ...normalizeSiteMap(map) };
        return { map: whole, view: overlayView(whole, annotation, was) };
      };
      const before = drawn(then);
      const after = drawn(now, anew ? null : dive.overlay?.was);
      const sentence = after
        ? lookSentence(
            before?.map ?? null,
            after.view.placed,
            anew ? 'anew' : after.view.placed.code,
          )
        : dive.overlay?.reason || 'The map of this dive is not there any more.';
      const look = !!after && (anew || after.view.placed.state === 'look');
      loaded = { dive, before, after, sentence, look, anew: anew && !!after };
    } catch (err) {
      if (wanted !== number) return;
      failed = err instanceof AdminApiError ? err.message : 'No connection.';
    }
  }

  /** The dive is right as "After" shows it: store it so, on the map as it is now. */
  async function accept() {
    const { dive, after } = loaded!;
    const drawn = dive.map_annotation!;
    const shown = acceptPlaced(after!.map, drawn, after!.view.placed);
    saving = true;
    unsaved = '';
    const out = await saveOverlay(
      {
        number: dive.number,
        siteId: dive.site_id ?? null,
        base: drawn,
        overlay: closeOverlay(after!.map, shown),
      },
      client,
    );
    saving = false;
    if (out.type === 'saved') {
      if (index < dives.length - 1) index += 1;
      else onclose();
    } else if (out.type === 'changed') unsaved = 'The drawing of this dive was changed elsewhere.';
    else if (out.type === 'signed-out') unsaved = 'Log in again to save.';
    else unsaved = out.type === 'offline' ? 'No connection.' : out.message;
  }

  /** One frame round both drawings of the dive, so the two views match. */
  const frame = $derived.by(() => {
    const sides = [loaded?.before, loaded?.after].filter((d) => !!d);
    let points = sides.flatMap((d) => [
      ...d.view.placed.parts.flatMap((part) => part.points),
      ...d.view.placed.pins,
    ]);
    if (!points.length) points = sides.flatMap((d) => d.map.nodes);
    if (!points.length) return null;
    const box = extentOf(points);
    const margin = Math.max(10, Math.max(box.maxX - box.minX, box.maxY - box.minY) * 0.15);
    return {
      minX: box.minX - margin,
      minY: box.minY - margin,
      maxX: box.maxX + margin,
      maxY: box.maxY + margin,
    };
  });

  /** The pieces that kept their shape, to lay a band under them. */
  const kept = $derived(
    (loaded?.after?.view.placed.parts ?? []).flatMap((part) =>
      part.legs.flatMap((leg, i) =>
        leg.how === 'drawn' ? [[part.points[i], part.points[i + 1]]] : [],
      ),
    ),
  );

  const shownSides = $derived<Side[]>(wide ? ['before', 'after'] : [side]);
  const NAMES: Record<Side, string> = { before: 'Before', after: 'After' };
</script>

{#snippet band(layer: Layer)}
  {#if layer.place === 'under'}
    <g class="kept" aria-hidden="true">
      {#each kept as [a, b], i (i)}
        <line
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke="var(--dl-color-accent2)"
          stroke-width={16 * layer.k}
          stroke-opacity="0.35"
          stroke-linecap="round"
        />
      {/each}
    </g>
  {/if}
{/snippet}

<Dialog
  open
  size="full"
  class="dl-look"
  title={looksText(dives.length)}
  initialFocus=".dl-dialog-close"
  {onclose}
>
  <p class="under">
    {dives.length > 1 ? `Nothing is lost · ${index + 1} of ${dives.length}` : 'Nothing is lost'}
  </p>

  <div class={['drawings', { wide }]}>
    {#if failed}
      <div class="state" role="alert">
        <p>Could not load this dive. {failed}</p>
        <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" onclick={() => (attempt += 1)}>
          Try again
        </button>
      </div>
    {:else if !loaded}
      <p class="state" role="status">Loading the dive…</p>
    {:else}
      {#each shownSides as which (which)}
        {const drawn = $derived(loaded?.[which])}
        <figure data-side={which}>
          <figcaption>{NAMES[which]}</figcaption>
          {#if drawn}
            <SiteMapView
              map={drawn.map}
              title="{NAMES[which]}: dive #{number}"
              fill
              {frame}
              bind:readerView
              route={routeKeys(drawn.view.shown)}
              legs={drawn.view.shown.route}
              legPhase={drawn.view.phases}
              pieces={drawn.view.pieces}
              turnAt={drawn.view.turnAt}
              endAt={drawn.view.endAt}
              path={drawn.view.shown.path}
              pathTurn={drawn.view.shown.turn_at}
              turn={drawn.view.shown.turn}
              pins={drawn.view.shown.pins}
              layers={which === 'after' ? band : undefined}
            />
          {:else}
            <p class="state">
              {which === 'before'
                ? 'The map as it was is not there any more.'
                : 'The map of this dive is not there any more.'}
            </p>
          {/if}
        </figure>
      {/each}
    {/if}
  </div>

  {#if loaded}
    <p class="sentence">
      <strong>Dive {number}, {formatDate(loaded.dive.date)}.</strong>
      {loaded.sentence}
    </p>
  {/if}

  {#if unsaved}<p role="alert">{unsaved}</p>{/if}

  <div class="buttons">
    {#if !wide}
      <div class="switch">
        <Segments
          label="Before or after the change"
          items={[
            { value: 'before', label: 'Before' },
            { value: 'after', label: 'After' },
          ]}
          value={side}
          onchange={(value) => (side = value as Side)}
        />
      </div>
    {/if}
    {#if loaded?.anew}
      <a class="dl-btn dl-btn-solid long" href="{urls.admin.diveMap(number)}?place=new">
        Place it on the new map
      </a>
    {:else}
      <a class="dl-btn dl-btn-solid" {href}>Open the dive</a>
    {/if}
    {#if loaded?.look}
      <button
        type="button"
        class="dl-btn dl-btn-ghost"
        disabled={saving}
        onclick={() => void accept()}
      >
        {saving ? 'Saving…' : loaded.anew ? 'Keep it as drawn' : 'Looks right'}
      </button>
    {/if}
    {#if index < dives.length - 1}
      <button type="button" class="dl-btn dl-btn-ghost" onclick={() => (index += 1)}>Next</button>
    {/if}
  </div>
</Dialog>

<style>
  :global(dialog.dl-look .dl-dialog-panel) {
    height: 100%;
    box-sizing: border-box;
    gap: 8px;
    padding: max(8px, env(safe-area-inset-top)) 12px max(8px, env(safe-area-inset-bottom));
  }
  :global(dialog.dl-look .dl-dialog-content) {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  p {
    margin: 0;
  }
  .under {
    margin-top: -8px;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-small);
  }
  .drawings {
    flex: 1;
    min-height: 120px;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    gap: 8px;
  }
  .drawings.wide {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  figure {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 0;
    margin: 0;
  }
  figure > :global(.frame) {
    flex: 1;
    min-height: 0;
  }
  figcaption {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  .drawings:not(.wide) figcaption {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .state {
    grid-column: 1 / -1;
    align-self: center;
    justify-self: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 16px;
    text-align: center;
  }
  .sentence {
    line-height: 1.45;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    align-items: stretch;
    gap: 8px;
  }
  .switch {
    display: flex;
    flex: 1 1 100%;
  }
  .switch :global(button) {
    color: var(--dl-color-text);
    font-family: inherit;
    cursor: pointer;
  }
  .drawings:not(.wide) ~ .buttons > :global(.dl-btn) {
    flex: 1 1 0;
  }
  /* Its words need the whole width of a phone. */
  .drawings:not(.wide) ~ .buttons > .long {
    flex-basis: 100%;
  }
  .buttons > :global(.dl-btn) {
    height: 48px;
    padding-block: 0;
  }
</style>
