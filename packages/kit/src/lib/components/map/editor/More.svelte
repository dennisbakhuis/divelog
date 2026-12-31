<script lang="ts" module>
  /** A picture the editor can trace over: a sketch, a reference map or an upload. */
  export type UnderlayOption = {
    ref: string;
    label: string;
    href: string;
    /** Visitors see the picture itself on the site page. */
    public?: boolean;
  };

  /** The locator map as something to trace over. */
  export interface LocatorTrace {
    offered: boolean;
    shown: boolean;
    busy: boolean;
    error: string;
    attribution: string;
    zoom: number | null;
    trace: () => void;
    setZoom: (zoom: number | null) => void;
  }
</script>

<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import {
    MAP_KINDS,
    defaultTitle,
    farPointCount,
    farPointsText,
    normalizeSiteMap,
    type MapKind,
    type SiteMap,
  } from '#lib/core/dive/sitemap.js';
  import { PHOTO_TYPES } from '../../../core/admin/uploads.js';
  import NumberField from '../NumberField.svelte';
  import SelectField from '../frame/SelectField.svelte';
  import TextField from '../frame/TextField.svelte';
  import type { EditorState, Snap } from './state.svelte.js';
  import { startPicture } from './tools/picture.js';
  import { MAP_OF } from './words.js';

  let {
    state: ed,
    underlays,
    adding,
    onAdd,
    choose,
    locator,
    history,
    note,
    onNote,
    viewHref,
    onprint,
    onpicture,
    onkeys,
    onclear,
  }: {
    state: EditorState;
    underlays: UnderlayOption[];
    adding: boolean;
    onAdd?: (file: File | undefined) => void;
    choose: (ref: string) => void;
    locator: LocatorTrace;
    /** The earlier versions of a saved map. */
    history?: Snippet;
    note?: string;
    onNote?: (note: string) => void;
    viewHref?: string;
    onprint: () => void;
    onpicture: () => void;
    onkeys: () => void;
    onclear: () => void;
  } = $props();

  const SNAPS: Snap[] = ['auto', 0.1, 0.5, 1, 5, 'off'];
  const snapWord = (s: Snap) => (s === 'auto' ? 'Auto' : s === 'off' ? 'Off' : `${s} m`);
  const underlay = $derived(ed.map.underlay);
  const chosen = $derived(underlays.find((u) => u.ref === underlay?.ref));

  let showJson = $state(false);
  let jsonText = $state('');
  let jsonError = $state('');

  function openJson() {
    jsonText = JSON.stringify(
      untrack(() => ed.map),
      null,
      2,
    );
    jsonError = '';
    showJson = true;
  }

  function applyJson() {
    try {
      const typed: unknown = JSON.parse(jsonText);
      const far = farPointCount(typed);
      if (far) {
        jsonError = `Not applied: this has ${farPointsText(far)}. Move or remove them first.`;
        return;
      }
      ed.commit(normalizeSiteMap(typed));
      ed.clearSelection();
      jsonError = '';
      showJson = false;
    } catch (err) {
      jsonError = err instanceof Error ? err.message : 'Invalid JSON';
    }
  }

  function patchUnderlay(patch: Partial<NonNullable<SiteMap['underlay']>>, tag: string) {
    if (underlay) ed.commit({ ...ed.map, underlay: { ...underlay, ...patch } }, tag);
  }
</script>

<div class="more">
  <!-- First what is only a tap: on a phone the rest of this list is a swipe away. -->
  <div class="row">
    {#if viewHref}<a class="dl-chip" href={viewHref}>View</a>{/if}
    <button type="button" class="dl-chip" onclick={onprint}>Print</button>
    <button type="button" class="dl-chip" onclick={onpicture}>Save as picture</button>
  </div>

  <TextField
    label="Title"
    of="more-title"
    value={ed.map.title}
    placeholder={defaultTitle(ed.map.kind)}
    oninput={(v) => ed.commit({ ...ed.map, title: v.slice(0, 120) }, 'title')}
  />

  {#if ed.map.origin || underlays.length || onAdd}
    <section>
      <h3>Trace over</h3>
      <div class="trace">
        {#if underlays.length}
          <div class="row">
            {#each underlays as u (u.ref)}
              <button
                type="button"
                class="tile"
                aria-pressed={underlay?.ref === u.ref}
                onclick={() => choose(u.ref)}
              >
                <img src={u.href} alt="" />
                <span class="caption">{u.label}</span>
              </button>
            {/each}
          </div>
        {/if}
        <div class="row">
          {#if onAdd}
            <label class="dl-chip file">
              {adding ? 'Adding the picture…' : 'Add a picture'}
              <input
                type="file"
                accept={PHOTO_TYPES}
                disabled={adding}
                onchange={(e) => onAdd(e.currentTarget.files?.[0])}
              />
            </label>
          {/if}
          {#if locator.offered}
            <button
              type="button"
              class="dl-chip"
              aria-busy={locator.busy}
              disabled={locator.busy}
              onclick={locator.trace}
            >
              {locator.busy
                ? 'Drawing the locator map…'
                : locator.shown
                  ? 'Re-render the locator map'
                  : 'Locator map'}
            </button>
          {/if}
          {#if underlay || locator.shown}
            <button type="button" class="dl-chip" onclick={() => choose('')}>None</button>
          {/if}
          {#if underlay}
            <button type="button" class="dl-chip" onclick={() => startPicture(ed)}>
              Move the picture
            </button>
          {/if}
        </div>
      </div>
      {#if locator.error}<p class="error" role="alert">{locator.error}</p>{/if}
      {#if locator.shown}
        <p>
          The basemap is drawn at the map's origin, north-up and to scale, so it needs no aligning.
          It stays in this browser and is never saved.
        </p>
        {#if locator.attribution}<p>Basemap {locator.attribution}</p>{/if}
      {/if}
      {#if chosen?.public}
        <p class="error" role="note">
          Visitors can see this picture on the site page. If it is not yours to publish, untick
          “public” in the Photos tab.
        </p>
      {/if}
      {#if underlay || locator.shown}
        <details>
          <summary>Picture numbers</summary>
          {#if underlay}
            <div class="pair">
              <NumberField
                framed
                label="Scale (m/px)"
                of="underlay"
                value={underlay.scale}
                required
                positive
                oninput={(scale) => patchUnderlay({ scale: scale! }, 'scale')}
              />
              <NumberField
                framed
                label="Rotation (°)"
                of="underlay"
                value={underlay.rotation}
                required
                oninput={(rotation) => patchUnderlay({ rotation: rotation! }, 'rotation')}
              />
              <NumberField
                framed
                label="Shift east (m)"
                of="underlay"
                value={underlay.dx}
                required
                oninput={(dx) => patchUnderlay({ dx: dx! }, 'dx')}
              />
              <NumberField
                framed
                label="Shift south (m)"
                of="underlay"
                value={underlay.dy}
                required
                oninput={(dy) => patchUnderlay({ dy: dy! }, 'dy')}
              />
            </div>
          {/if}
          {#if locator.shown}
            <NumberField
              framed
              label="Detail (zoom)"
              of="zoom"
              value={locator.zoom}
              placeholder="auto"
              oninput={(zoom) => locator.setZoom(zoom === null ? null : Math.round(zoom))}
            />
          {/if}
        </details>
      {/if}
    </section>
  {/if}

  {#if history}
    <section>
      <h3>Earlier versions</h3>
      {@render history()}
    </section>
  {/if}

  <section>
    <h3>This map</h3>
    <SelectField
      label="Map of"
      value={ed.map.kind}
      options={MAP_KINDS.map((k) => ({ value: k.kind, label: MAP_OF[k.kind] }))}
      onchange={(v) => ed.commit({ ...ed.map, kind: v as MapKind })}
    />
    <NumberField
      framed
      label="North (°)"
      of="north"
      value={ed.map.north}
      required
      oninput={(north) => ed.commit({ ...ed.map, north: north! }, 'north')}
    />
    <label class="dl-field dl-area">
      <span>Notes</span>
      <textarea
        rows="3"
        value={ed.map.notes}
        maxlength="2000"
        oninput={(e) => ed.commit({ ...ed.map, notes: e.currentTarget.value }, 'notes')}></textarea>
    </label>
    <div class="pair">
      <NumberField
        framed
        label="Origin lat"
        of="origin-lat"
        value={ed.map.origin?.lat ?? null}
        lazy
        placeholder="of (0, 0)"
        oninput={(lat) =>
          ed.commit({
            ...ed.map,
            origin: lat === null ? null : { lat, lon: ed.map.origin?.lon ?? 0 },
          })}
      />
      <NumberField
        framed
        label="Origin lon"
        of="origin-lon"
        value={ed.map.origin?.lon ?? null}
        lazy
        oninput={(lon) =>
          ed.commit({
            ...ed.map,
            origin: lon === null ? null : { lat: ed.map.origin?.lat ?? 0, lon },
          })}
      />
    </div>
    <SelectField
      label="Snapping"
      value={String(ed.snapping)}
      options={SNAPS.map((s) => ({ value: String(s), label: snapWord(s) }))}
      onchange={(v) => (ed.snapping = v === 'auto' || v === 'off' ? v : (Number(v) as Snap))}
    />
  </section>

  {#if onNote}
    <section>
      <TextField
        label="What changed"
        of="note"
        value={note ?? ''}
        placeholder="optional"
        oninput={(v) => onNote(v.slice(0, 200))}
      />
    </section>
  {/if}

  <div class="row">
    <button type="button" class="dl-chip" onclick={onkeys}>Keys</button>
    <button type="button" class="dl-chip" onclick={openJson}>The file (JSON)</button>
    <button type="button" class="dl-chip" onclick={onclear}>Remove everything</button>
  </div>
  {#if showJson}
    <div class="json">
      <label class="dl-field dl-area">
        <span>The map as JSON</span>
        <textarea rows="10" aria-label="The map as JSON" bind:value={jsonText} spellcheck="false"
        ></textarea>
      </label>
      {#if jsonError}<p class="error" role="alert">{jsonError}</p>{/if}
      <div class="row">
        <button type="button" class="dl-chip dl-main" onclick={applyJson}>Apply JSON</button>
        <button type="button" class="dl-chip" onclick={() => (showJson = false)}>Close</button>
      </div>
    </div>
  {/if}
</div>

<style>
  .more,
  section,
  .json {
    display: grid;
    gap: var(--dl-space-3);
    min-width: 0;
  }
  h3 {
    margin: var(--dl-space-2) 0 0;
    font: inherit;
    font-weight: 600;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--dl-space-2);
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--dl-space-2);
  }
  .tile {
    display: grid;
    gap: 2px;
    width: 100px;
    padding: 4px;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: none;
    font-size: 12px !important;
    overflow: hidden;
  }
  .tile[aria-pressed='true'] {
    border: 2px solid var(--dl-color-accent2);
  }
  .tile img {
    width: 100%;
    height: 64px;
    object-fit: cover;
  }
  .caption {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
  }
  .trace {
    display: grid;
    gap: var(--dl-space-3);
    min-width: 0;
  }
  /* On a phone the pictures and their buttons share a row, so the earlier versions are in view. */
  @media (pointer: coarse) {
    .trace {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: var(--dl-space-2);
    }
    .trace .row {
      display: contents;
    }
  }
  .file {
    position: relative;
    cursor: pointer;
  }
  input[type='file'] {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .json :global(textarea) {
    font-family: monospace;
  }
  :global(:is(.map-frame, #map-frame)) .json textarea {
    height: 200px;
  }
  a {
    text-decoration: none;
    color: inherit;
  }
  p {
    margin: 0;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  .error {
    color: var(--dl-color-error);
  }
</style>
