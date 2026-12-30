<script lang="ts">
  import { tick, untrack } from 'svelte';
  import SiteMapThumb from '#lib/components/dive/SiteMapThumb.svelte';
  import OverlayEditor from '#lib/components/overlay/OverlayEditor.svelte';
  import {
    clearOverlayDraft,
    readOverlayDraft,
    type OverlayDraft,
  } from '#lib/core/admin/overlay-draft.js';
  import { sameStored, saveOverlay } from '#lib/core/admin/overlay-save.js';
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
    onKept,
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
    /** This browser has a drawing of the dive that is not stored. */
    onKept?: () => void;
  } = $props();

  let open = $state(false);
  let editor = $state<ReturnType<typeof OverlayEditor>>();
  /** What this browser kept of a drawing that is not stored. */
  let draft = $state.raw<OverlayDraft | null>(null);
  let saving = $state(false);
  let said = $state('');

  // After mounting: the server cannot know what this browser kept.
  $effect(() => {
    const kept = open || number === null ? null : readOverlayDraft(number);
    const unsaved = kept && !sameStored(kept.overlay, value) ? kept : null;
    draft = unsaved;
    if (unsaved) untrack(() => onKept?.());
  });

  function draftStored(annotation: DiveMapAnnotation | null) {
    said = '';
    onSaved?.(annotation);
  }

  async function saveDraft() {
    if (!draft || number === null) return;
    const sent = draft;
    saving = true;
    said = '';
    const out = await saveOverlay({
      number,
      siteId,
      base: JSON.parse(sent.base) as DiveMapAnnotation | null,
      overlay: sent.overlay,
      map: sent.map,
      added: sent.added,
    });
    saving = false;
    if (out.type === 'saved') {
      clearOverlayDraft(number, sent.savedAt);
      draft = null;
      draftStored(out.overlay);
      if (out.mapFailed) said = 'The map could not be saved, so the part stays free.';
    } else if (out.type === 'changed') {
      // The editor has the choice between the two.
      open = true;
      await tick();
      await editor?.save();
    } else if (out.type === 'signed-out') said = 'Log in again to save.';
    else if (out.type === 'offline') said = 'No connection. The drawing is kept in this browser.';
    else said = out.message;
  }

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
        !!value.parts?.length ||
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
  {#if draft}
    <div class="unsaved">
      <p role="status">The drawing is not saved yet.</p>
      <div class="row">
        <button
          type="button"
          class="dl-btn dl-btn-solid dl-btn-sm"
          disabled={saving}
          onclick={() => void saveDraft()}
        >
          {saving ? 'Saving…' : 'Save the drawing'}
        </button>
        <button
          type="button"
          class="dl-btn dl-btn-ghost dl-btn-sm"
          disabled={saving || !siteId}
          onclick={() => (open = true)}
        >
          Go on drawing
        </button>
      </div>
    </div>
  {/if}
  {#if said}<p class="said" role="alert">{said}</p>{/if}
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
    bind:this={editor}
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
    onclose={() => {
      open = false;
      said = '';
    }}
    onchange={onChange}
    onsaved={draftStored}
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
  .unsaved {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--dl-color-accent2);
    border-radius: var(--dl-radius);
  }
  .unsaved p,
  .said {
    margin: 0;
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
