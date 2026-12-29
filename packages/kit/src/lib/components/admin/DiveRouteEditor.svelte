<script lang="ts">
  import SiteMapThumb from '#lib/components/dive/SiteMapThumb.svelte';
  import OverlayEditor from '#lib/components/overlay/OverlayEditor.svelte';
  import { LOCATOR_MAP } from '#lib/core/dive/overlay.js';
  import { overlaySheet, overlayView } from '#lib/core/dive/overlay-view.js';
  import {
    defaultTitle,
    emptyAnnotation,
    type DiveMapAnnotation,
    type MapOrigin,
    type SiteMapOut,
  } from '#lib/core/dive/sitemap.js';
  import type { OverlayHelp } from '#lib/core/dive/types.js';

  let {
    maps,
    value,
    onChange,
    siteId = null,
    place = null,
    number = null,
    saved = null,
    help = null,
    oldMap = null,
    photos = [],
    tanks = [],
    viewHref,
    onSaved,
  }: {
    /** The site's drawn maps. */
    maps: SiteMapOut[];
    value: DiveMapAnnotation | null;
    onChange: (annotation: DiveMapAnnotation | null) => void;
    /** Null until a site is chosen. */
    siteId?: string | null;
    place?: MapOrigin | null;
    /** The number of a stored dive; a new one keeps the drawing with the form. */
    number?: number | null;
    /** What the server has on the dive. */
    saved?: DiveMapAnnotation | null;
    help?: OverlayHelp | null;
    oldMap?: SiteMapOut | null;
    photos?: { id: string; url: string; label: string }[];
    tanks?: string[];
    viewHref?: string;
    /** The overlay was stored on its own. */
    onSaved?: (annotation: DiveMapAnnotation | null) => void;
  } = $props();

  let open = $state(false);

  /** Open the drawing from elsewhere in the form. */
  export function draw() {
    open = true;
  }

  const map = $derived.by(() => {
    if (!value) return maps.length === 1 ? maps[0] : null;
    return maps.find((m) => m.id === value.map_id) ?? overlaySheet(value, siteId ?? '');
  });
  const shown = $derived(value && map ? overlayView(map, value) : null);
  const drawn = $derived(
    !!value &&
      (!!shown?.pieces.length ||
        !!value.route.length ||
        !!value.path.length ||
        !!value.pins.length),
  );

  const setNote = (note: string) => {
    const base = value ?? (map && map.id !== LOCATOR_MAP ? emptyAnnotation(map) : null);
    if (base) onChange({ ...base, note });
  };
</script>

<div class="route-editor">
  {#if drawn && map}
    <button
      type="button"
      class="preview"
      aria-hidden="true"
      tabindex="-1"
      onclick={() => (open = true)}
    >
      <SiteMapThumb {map} annotation={shown!.shown} pieces={shown!.pieces} turnAt={shown!.turnAt} />
    </button>
    <p class="caption">{map.title || defaultTitle(map.kind)}</p>
  {/if}
  <div class="row">
    <button
      type="button"
      class="dl-btn dl-btn-ghost dl-btn-sm"
      disabled={!siteId}
      onclick={() => (open = true)}
    >
      Draw on the map
    </button>
    {#if drawn}
      <button
        type="button"
        class="dl-btn dl-btn-ghost dl-btn-sm danger"
        onclick={() => onChange(null)}
      >
        Remove route
      </button>
    {/if}
  </div>
  {#if value || map}
    <label class="note">
      <span>What happened</span>
      <input
        type="text"
        maxlength="500"
        value={value?.note ?? ''}
        oninput={(e) => setNote(e.currentTarget.value)}
      />
    </label>
  {/if}
</div>

{#if siteId}
  <OverlayEditor
    {open}
    {maps}
    {siteId}
    {place}
    {value}
    {saved}
    {number}
    saves={number !== null}
    {help}
    {oldMap}
    {photos}
    {tanks}
    {viewHref}
    onclose={() => (open = false)}
    onchange={onChange}
    onsaved={onSaved}
  />
{/if}

<style>
  .route-editor {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .preview {
    max-width: 360px;
    padding: 0;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    overflow: hidden;
    cursor: pointer;
  }
  .caption {
    margin: 0;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .note {
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-micro);
  }
  .note input {
    min-height: 44px;
    padding: 0 10px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    color: var(--dl-color-text);
    font: inherit;
    font-size: 16px;
  }
  .danger:hover {
    border-color: var(--dl-color-error);
    color: var(--dl-color-error);
  }
  @media (pointer: coarse) {
    .route-editor :global(.dl-btn) {
      min-height: 44px;
    }
  }
</style>
