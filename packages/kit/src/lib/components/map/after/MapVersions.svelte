<script lang="ts">
  import { untrack } from 'svelte';
  import SiteMapThumb from '#lib/components/dive/SiteMapThumb.svelte';
  import SiteMapView from '#lib/components/dive/SiteMapView.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import { adminApi, adminJson, AdminApiError } from '#lib/core/admin/client.js';
  import { readAside, savedFrom, type AsideMap, type MapClient } from '#lib/core/admin/map-save.js';
  import { formatDate } from '#lib/core/dive/format.js';
  import { normalizeSiteMap, type SiteMap, type SiteMapOut } from '#lib/core/dive/sitemap.js';
  import type { components } from '#lib/core/dive/api.js';

  type Version = components['schemas']['MapVersionOut'];

  let {
    mapId,
    revision = 0,
    onversion,
    client = adminJson,
  }: {
    mapId: string;
    /** The revision in use; the list is read again when it changes. */
    revision?: number;
    /** "Bring back": the drawing of then, for the editor to take as a change. */
    onversion: (map: SiteMap, revision: number | null) => void;
    client?: MapClient;
  } = $props();

  let versions = $state.raw<Version[] | null>(null);
  let drawings = $state.raw<Record<number, SiteMap | 'failed'>>({});
  let aside = $state.raw<AsideMap[]>([]);
  let failed = $state('');
  let attempt = $state(0);
  type Chosen = { label: string; map: SiteMap; revision: number | null; current: boolean };
  let chosen = $state.raw<Chosen | null>(null);

  $effect(() => {
    void [mapId, revision, attempt];
    let gone = false;
    untrack(() => void load(() => gone));
    return () => (gone = true);
  });

  async function load(gone: () => boolean) {
    versions = null;
    drawings = {};
    failed = '';
    aside = readAside(mapId);
    try {
      const found = await client<Version[]>(adminApi('maps', mapId, 'versions'));
      if (gone()) return;
      versions = found;
    } catch (err) {
      if (!gone()) failed = err instanceof AdminApiError ? err.message : 'No connection.';
      return;
    }
    // One after another: a long history must not open dozens of requests at once.
    for (const version of versions) {
      const drawing = await drawingAt(version.revision);
      if (gone()) return;
      drawings = { ...drawings, [version.revision]: drawing };
    }
  }

  async function drawingAt(at: number): Promise<SiteMap | 'failed'> {
    try {
      const map = await client<SiteMapOut>(adminApi('maps', mapId, 'versions', at));
      return normalizeSiteMap(map);
    } catch {
      return 'failed';
    }
  }

  async function show(version: Version) {
    let drawing = drawings[version.revision];
    if (!drawing || drawing === 'failed') {
      drawing = await drawingAt(version.revision);
      drawings = { ...drawings, [version.revision]: drawing };
    }
    if (drawing === 'failed') return;
    chosen = {
      label: formatDate(version.date),
      map: drawing,
      revision: version.revision,
      current: version.current,
    };
  }

  const asideLabel = (entry: AsideMap) =>
    entry.whose === 'mine' ? 'Yours, not saved' : 'The other one';

  /** A note as the list shows it: without the words the server puts before it. */
  function noteOf(note: string): string {
    const lead = [`Add map ${mapId}: `, `Update map ${mapId}: `].find((w) => note.startsWith(w));
    return note.slice(lead?.length ?? 0);
  }

  function bringBack() {
    if (!chosen) return;
    const { map, revision } = chosen;
    chosen = null;
    onversion(map, revision);
  }
</script>

<section class="versions" aria-label="Earlier versions">
  {#if failed}
    <div role="alert">
      <p>Could not load the earlier versions. {failed}</p>
      <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" onclick={() => (attempt += 1)}>
        Try again
      </button>
    </div>
  {:else if !versions}
    <p role="status">Loading earlier versions…</p>
  {:else if !versions.length && !aside.length}
    <p>There are no earlier versions of this map.</p>
  {:else}
    <ul>
      {#each aside as entry (entry.savedAt)}
        <li>
          <button
            type="button"
            onclick={() =>
              (chosen = {
                label: asideLabel(entry),
                map: entry.map,
                revision: null,
                current: false,
              })}
          >
            <span class="picture"><SiteMapThumb map={entry.map} /></span>
            <span class="words">
              <strong>{asideLabel(entry)}</strong>
              <span>Kept in this browser</span>
            </span>
          </button>
        </li>
      {/each}
      {#each versions as version (version.revision)}
        {const drawing = $derived(drawings[version.revision])}
        {const device = $derived(savedFrom(mapId, version.revision))}
        <li>
          <button type="button" onclick={() => show(version)}>
            <span class="picture">
              {#if drawing && drawing !== 'failed'}
                <SiteMapThumb map={drawing} />
              {:else}
                <span class="none">{drawing ? 'No picture' : '…'}</span>
              {/if}
            </span>
            <span class="words">
              <strong>{formatDate(version.date)}</strong>
              <span>{noteOf(version.note ?? '') || 'No note'}</span>
              {#if version.current || device}
                <span class="more">
                  {[version.current && 'In use', device && `From ${device}`]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              {/if}
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if chosen}
  <Dialog open size="full" class="dl-version" title={chosen.label} onclose={() => (chosen = null)}>
    <p class="only">
      {chosen.current
        ? 'The map as it is in use.'
        : 'To look at only. Bring back makes it a change you can undo.'}
    </p>
    <div class="large">
      <SiteMapView map={chosen.map} title="Map of {chosen.label}" fill />
    </div>
    {#if !chosen.current}
      <div class="bring">
        <button type="button" class="dl-btn dl-btn-solid" onclick={bringBack}>Bring back</button>
      </div>
    {/if}
  </Dialog>
{/if}

<style>
  p {
    margin: 0;
  }
  .versions {
    min-width: 0;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  li button {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 6px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    background: var(--dl-color-surface);
    color: var(--dl-color-text);
    font: inherit;
    font-size: var(--dl-text-small);
    text-align: left;
    cursor: pointer;
  }
  .picture {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 96px;
    height: 72px;
    overflow: hidden;
  }
  .picture > :global(svg) {
    width: 100%;
    height: 100%;
  }
  .words {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .more,
  .none,
  .only {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  /* On a phone three versions stand side by side; the older ones are a swipe to the left. */
  @media (pointer: coarse) {
    ul {
      flex-direction: row;
      overflow-x: auto;
      overscroll-behavior-x: contain;
    }
    li {
      flex: 0 0 calc((100% - 12px) / 3);
      min-width: 0;
    }
    li button {
      flex-direction: column;
      align-items: stretch;
      gap: 4px;
      height: 100%;
    }
    li .picture {
      width: 100%;
      height: 48px;
    }
    .words > * {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
  :global(dialog.dl-version .dl-dialog-panel) {
    height: 100%;
    box-sizing: border-box;
    gap: 8px;
    padding: max(8px, env(safe-area-inset-top)) 12px max(8px, env(safe-area-inset-bottom));
  }
  :global(dialog.dl-version .dl-dialog-content) {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .large {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .large > :global(.frame) {
    flex: 1;
    min-height: 0;
  }
  .bring {
    display: flex;
    justify-content: flex-end;
  }
  .bring button {
    min-height: var(--dl-tap-min, 44px);
  }
</style>
