<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { afterNavigate, beforeNavigate, goto, refreshAll } from '$app/navigation';
  import {
    adminApi,
    adminJson,
    adminUpload,
    AdminApiError,
    SAVE_TIMEOUT_MS,
  } from '#lib/core/admin/client.js';
  import {
    clearMapDraft,
    drawingOf,
    readMapDraft,
    writeMapDraft,
    type SentMap,
    type UnfinishedShape,
  } from '#lib/core/admin/map-draft.js';
  import { confirmDialog } from '#lib/core/ui/confirm.js';
  import SiteMapEditor, { type UnderlayOption } from '#lib/components/map/SiteMapEditor.svelte';
  import type { Attachment, MapRef, Site } from '#lib/core/dive/types.js';
  import {
    defaultTitle,
    emptySiteMap,
    mapSummary,
    normalizeSiteMap,
    farPointCount,
    seedDraft,
    siteOrigin,
    type MapKind,
    type SiteMap,
    type SiteMapOut,
    type SiteMapSeedIn,
    type SiteMapSeedOut,
  } from '#lib/core/dive/sitemap.js';
  import { toast } from '#lib/components/stores/toast.svelte.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { announce } from '#lib/core/ui/announce.js';
  import ChangeList from '#lib/components/shell/ChangeList.svelte';

  let { site }: { site: Site } = $props();
  const { urls } = getDivelog();

  /** The site this page was opened for: a drawing is never filed under another one. */
  const siteId = untrack(() => site.id);

  const drawn = $derived(
    site.maps.flatMap((m: MapRef) => (m.collection === 'drawn' && m.drawn ? [m.drawn] : [])),
  );
  const origin = $derived(siteOrigin(site));
  const underlays = $derived.by((): UnderlayOption[] => {
    const known = pictures();
    return [...known, ...added.filter((a) => !known.some((k) => k.ref === a.ref))];
  });

  function pictures(): UnderlayOption[] {
    const all = [...site.maps, ...(site.private?.reference_maps ?? [])];
    const fromMaps = all
      .filter((m) => m.collection !== 'drawn' && m.url)
      .map((m) => ({
        ref: m.ref,
        label: `${m.title} (${m.collection})`,
        href: m.url!,
      }));
    const uploads = site.attachments
      .filter((a) => a.kind === 'map' || a.kind === 'photo')
      .map((a) => ({
        ref: `upload:${a.id}`,
        label: a.caption || a.original_name || a.kind,
        href: a.variants.w1600 ?? a.url,
        public: a.public,
      }));
    return [...fromMaps, ...uploads];
  }

  /** Id of the stored map in the editor, or `NEW` for a draft that has never been saved. */
  const NEW = '';
  let openId = $state<string | null>(null);
  let draft = $state<SiteMap | null>(null);
  let dirty = $state(false);
  let saving = $state(false);
  let seeding = $state(false);
  let editorKey = $state(0);
  let note = $state('');
  let lastSaved = $state<SiteMapOut | null>(null);
  /** True while the open draft is a blank map nobody has drawn on: nothing to lose yet. */
  let blank = $state(false);
  /** The open map as it is stored, to tell a change from a change taken back. */
  let base = '';
  /** The stored revision the drawing started from. */
  let startedFrom = 0;
  /** A new map that was sent without an answer. */
  let sentMap: SentMap | null = null;
  /** The browser refuses to keep the drawing: leaving would lose it. */
  let unkept = $state(false);
  /** Whether the drawing fills the screen. */
  let expanded = $state(false);
  let failure = $state('');
  let signedOut = $state(false);
  /** Unsaved work of an earlier visit that was put back. */
  let restored = $state<{ at: number; newer: boolean } | null>(null);
  /** Pictures added while drawing, until the page has them itself. */
  let added = $state<UnderlayOption[]>([]);

  const isNew = $derived(openId === NEW);

  const openMap = $derived(
    openId
      ? (drawn.find((m) => m.id === openId) ?? (lastSaved?.id === openId ? lastSaved : undefined))
      : undefined,
  );

  const shownMap = $derived(
    lastSaved && openMap && lastSaved.id === openMap.id && lastSaved.revision > openMap.revision
      ? lastSaved
      : openMap,
  );

  const shownFirst = $derived(
    site.default_map
      ? site.default_map.startsWith('drawn:')
        ? site.default_map.slice(6)
        : null
      : (drawn[0]?.id ?? null),
  );

  /** The map chosen as first stays on top of the list, whatever the order. */
  const lowestMovable = $derived(
    site.default_map && site.default_map === `drawn:${drawn[0]?.id}` ? 1 : 0,
  );

  /** A line or area still being drawn in the editor. */
  let shape = $state.raw<UnfinishedShape | null>(null);
  let editor = $state<ReturnType<typeof SiteMapEditor>>();

  /** Points of the stored map that the editor cannot show: saving it changes it. */
  const tooFar = $derived(farPointCount(shownMap));

  /** A new draft holds unsaved work from the start (it exists nowhere else), unless blank. */
  const unsaved = $derived(dirty || !!shape || tooFar > 0 || (isNew && !blank));

  // ── Unsaved work stays in this browser ──

  let keepTimer: ReturnType<typeof setTimeout> | undefined;

  function keep() {
    clearTimeout(keepTimer);
    if (!unsaved || !draft || openId === null) return;
    unkept = !writeMapDraft(siteId, {
      id: openId,
      revision: startedFrom,
      map: draft,
      note,
      shape,
      sent: sentMap,
    });
  }

  function keepSoon() {
    clearTimeout(keepTimer);
    keepTimer = setTimeout(keep, 300);
  }

  function forget() {
    clearTimeout(keepTimer);
    unkept = false;
    clearMapDraft(siteId);
  }

  onMount(() => {
    const kept = readMapDraft(siteId);
    const stored = kept?.id ? drawn.find((m) => m.id === kept.id) : undefined;
    if (kept && (!kept.id || stored)) {
      show(kept.id, kept.map, true, false);
      shape = kept.shape;
      if (stored) base = JSON.stringify(normalizeSiteMap(stored));
      note = kept.note;
      startedFrom = kept.revision;
      sentMap = kept.sent ?? null;
      restored = { at: kept.savedAt, newer: !!stored && stored.revision > kept.revision };
    }
    const hide = () => document.visibilityState === 'hidden' && keep();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', keep);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', keep);
      keep();
    };
  });

  // Only where the browser keeps nothing: else the drawing waits here for the next visit.
  let leaving = false;

  function beforeUnload(e: BeforeUnloadEvent) {
    if (unsaved && unkept) e.preventDefault();
  }

  beforeNavigate((nav) => {
    const to = nav.to?.url;
    if (!unsaved || !unkept || leaving || nav.type === 'leave' || !to) return;
    if (to.pathname === window.location.pathname) return;
    nav.cancel();
    void confirmDialog({
      title: 'Leave without saving?',
      body: 'This browser cannot keep the drawing; it is lost when you leave.',
      confirmLabel: 'Leave',
      cancelLabel: 'Stay',
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      leaving = true;
      void goto(to);
    });
  });

  async function mayDiscard(): Promise<boolean> {
    if (!unsaved) return true;
    return confirmDialog({
      title: isNew ? 'Discard the new map?' : 'Discard unsaved changes to the open map?',
      body: isNew ? 'It has not been saved yet.' : undefined,
      confirmLabel: 'Discard',
    });
  }

  function show(id: string | null, map: SiteMap | null, changed: boolean, draw = true) {
    if (id === null || draw) forget();
    openId = id;
    draft = map;
    dirty = changed;
    blank = false;
    shape = null;
    note = '';
    lastSaved = null;
    failure = '';
    signedOut = false;
    restored = null;
    startedFrom = map && 'revision' in map ? Number(map.revision) : 0;
    sentMap = null;
    // Work that was never stored has nothing to go back to.
    base = map && !changed ? JSON.stringify(normalizeSiteMap(map)) : '';
    unkept = false;
    if (changed && draw) keepSoon();
    expanded = draw && map !== null;
    editorKey += 1;
  }

  async function open(map: SiteMapOut) {
    if (unsaved && !(await mayDiscard())) return;
    show(map.id, map, false);
  }

  let copying = $state(false);

  /** A commons map cannot be changed here: say so first, and offer a personal copy to draw on. */
  async function edit(map: SiteMapOut) {
    if (!map.from_commons) return open(map);
    const wanted = await confirmDialog({
      title: 'This map belongs to the commons',
      body: 'It is shared, so you cannot change it here. Your own copy is shown first on this site; the commons map and the routes drawn on it stay as they are.',
      confirmLabel: 'Make my own copy',
    });
    if (!wanted || (unsaved && !(await mayDiscard()))) return;
    copying = true;
    try {
      const copy = await adminJson<SiteMapOut>(adminApi('maps', map.id, 'copy'), 'POST');
      // Something may have been drawn while the server was busy.
      if (!unsaved || (await mayDiscard())) {
        show(copy.id, copy, false);
        lastSaved = copy;
      }
      toast.show({ kind: 'success', message: 'This is your own copy now' });
      await refreshAll();
    } catch (err) {
      toast.show({
        kind: 'error',
        message: err instanceof AdminApiError ? err.message : 'Could not copy the map',
      });
    } finally {
      copying = false;
    }
  }

  async function close() {
    if (unsaved && !(await mayDiscard())) return;
    show(null, null, false);
  }

  /** Start a blank map in the editor; nothing is stored until "Save map". */
  async function startBlank(kind: MapKind) {
    if (unsaved && !(await mayDiscard())) return;
    show(NEW, emptySiteMap(kind, origin), false);
    blank = true;
    announce(`New ${defaultTitle(kind).toLowerCase()} open in the editor, not saved yet`);
  }

  function draftKind(): MapKind | null {
    const kind = new URLSearchParams(window.location.search).get('draft');
    return kind === 'sitemap' || kind === 'stickmap' ? kind : null;
  }

  /** `?draft=sitemap|stickmap` (from "Create & draw a map") opens a blank map straight away. */
  onMount(() => {
    const kind = draftKind();
    if (kind) void startBlank(kind);
  });

  // `draft` leaves the address only once the navigation that brought it has finished:
  // a shallow `goto` before that would abort it.
  afterNavigate(({ shallow, type }) => {
    if ((shallow && type === 'goto') || !draftKind()) return;
    const rest = window.location.search
      .slice(1)
      .split('&')
      .filter((part) => part && !part.startsWith('draft='))
      .join('&');
    void goto(`${window.location.pathname}${rest ? `?${rest}` : ''}`, {
      shallow: true,
      replace: true,
    });
  });

  /** Ask the server for a starter site map from OpenStreetMap and open it as an unsaved draft. */
  async function startFromOsm() {
    if (unsaved && !(await mayDiscard())) return;
    seeding = true;
    try {
      const body: SiteMapSeedIn = { source: 'osm' };
      const seed = await adminJson<SiteMapSeedOut>(
        adminApi('sites', site.id, 'maps', 'seed'),
        'POST',
        body,
      );
      if (unsaved && !(await mayDiscard())) return;
      show(NEW, seedDraft(seed.map, origin), true);
      toast.show({
        kind: 'info',
        message: `${seed.elements} OpenStreetMap feature${seed.elements === 1 ? '' : 's'} within ${seed.radius_m} m. Check the draft, then save it.`,
      });
    } catch (err) {
      toast.show({
        kind: 'error',
        message:
          err instanceof AdminApiError
            ? `OpenStreetMap starter map: ${err.message}`
            : 'Could not reach the server for a starter map',
      });
    } finally {
      seeding = false;
    }
  }

  /** Add a picture to the site, seen by the owner only, to trace over. */
  async function addPicture(file: File): Promise<UnderlayOption | null> {
    failure = '';
    signedOut = false;
    try {
      const attachment = await adminUpload<Attachment>(
        adminApi('sites', site.id, 'attachments'),
        file,
        { kind: 'map', public: 'false' },
      );
      const option = {
        ref: `upload:${attachment.id}`,
        label: attachment.caption || attachment.original_name || 'map',
        href: attachment.variants.w1600 ?? attachment.url,
        public: attachment.public,
      };
      added = [...added, option];
      return option;
    } catch (err) {
      failure = err instanceof AdminApiError ? err.message : 'Could not upload the picture';
      return null;
    }
  }

  /** The notice about work that was put back, told in the editor too. */
  const restoredWords = $derived(
    restored
      ? `Your unsaved drawing from ${new Date(restored.at).toLocaleString([], {
          dateStyle: 'medium',
          timeStyle: 'short',
        })} is back.${
          restored.newer
            ? ' The map was saved elsewhere since then; saving this one replaces it.'
            : ''
        }`
      : '',
  );

  async function save() {
    editor?.finishShape();
    if (!draft || openId === null) return;
    // Untouched, the drawing is still the stored one; what is saved is what the editor shows.
    if (tooFar) draft = normalizeSiteMap(draft);
    const sent = draft;
    const sentNote = note;
    // Another map may be opened before the answer comes: the answer is for this one.
    const key = editorKey;
    const title = isNew ? 'Created' : '';
    let id = openId;
    let posted = false;
    saving = true;
    failure = '';
    signedOut = false;
    try {
      if (id === NEW && sentMap) id = (await arrived(sentMap)) ?? NEW;
      const before = drawn.find((m) => m.id === id)?.revision;
      posted = id === NEW;
      if (posted) sentMap = { known: drawn.map((m) => m.id), drawing: drawingOf(sent) };
      const stored = await adminJson<SiteMapOut>(
        id === NEW ? adminApi('sites', siteId, 'maps') : adminApi('maps', id),
        id === NEW ? 'POST' : 'PUT',
        { data: sent, note: sentNote.trim() || title },
        SAVE_TIMEOUT_MS,
      );
      if (key !== editorKey) {
        toast.show({ kind: 'success', message: 'The map you closed was saved' });
        await refreshAll();
        return;
      }
      // The open editor covers the page, and its own bar says how the save went.
      if (!expanded)
        toast.show({
          kind: 'success',
          message: stored.revision === before ? 'Nothing changed' : 'Map saved',
        });
      openId = stored.id;
      lastSaved = stored;
      startedFrom = stored.revision;
      sentMap = null;
      if (note === sentNote) note = '';
      restored = null;
      base = JSON.stringify(sent);
      // Drawing went on while the save was running: that part is still to be saved.
      dirty = JSON.stringify(draft) !== base;
      if (unsaved) keep();
      else forget();
      await refreshAll();
    } catch (err) {
      const reason = err instanceof AdminApiError ? err.message : 'No connection.';
      if (key !== editorKey) {
        toast.show({ kind: 'error', message: `The map you closed was not saved: ${reason}` });
        return;
      }
      // Only a clear no to the map itself says that it was not stored.
      if (posted && err instanceof AdminApiError && err.status < 500) sentMap = null;
      keep();
      const where = unkept
        ? 'This browser cannot keep your drawing: do not close this page.'
        : 'Your drawing is kept in this browser.';
      signedOut = err instanceof AdminApiError && err.status === 401;
      if (signedOut)
        failure = unkept
          ? `You are signed out. ${where} Sign in from another tab.`
          : 'You are signed out. Your drawing is kept in this browser. Sign in from another tab, then come back here and save.';
      else
        failure =
          err instanceof AdminApiError ? err.message : `${reason} ${where} Try again later.`;
      if (!expanded) toast.show({ kind: 'error', message: failure });
    } finally {
      saving = false;
    }
  }

  /** The id of a new map that was stored although its answer never came. */
  async function arrived(sent: SentMap): Promise<string | null> {
    const now = await adminJson<Site>(adminApi('sites', siteId), 'GET', undefined, SAVE_TIMEOUT_MS);
    const maps = now.maps.flatMap((m: MapRef) => (m.drawn ? [m.drawn] : []));
    const found = maps.find((m) => !sent.known.includes(m.id) && drawingOf(m) === sent.drawing);
    return found?.id ?? null;
  }

  async function remove(map: SiteMapOut) {
    if (
      !(await confirmDialog({
        title: `Delete “${map.title || defaultTitle(map.kind)}”?`,
        body: 'Dives annotated on it lose their route.',
        danger: true,
      }))
    )
      return;

    try {
      await adminJson(adminApi('maps', map.id), 'DELETE');
    } catch (err) {
      toast.show({
        kind: 'error',
        message: err instanceof AdminApiError ? err.message : 'Could not delete the map',
      });
      return;
    }
    if (openId === map.id) show(null, null, false);
    await refreshAll();
  }

  async function move(i: number, delta: number) {
    const j = i + delta;
    if (j < 0 || j >= drawn.length) return;
    const order = drawn.map((m) => m.id);
    [order[i], order[j]] = [order[j], order[i]];
    try {
      await adminJson(adminApi('sites', site.id, 'maps', 'order'), 'PUT', order);
      announce(`Moved ${delta < 0 ? 'up' : 'down'}`);
    } catch (err) {
      toast.show({
        kind: 'error',
        message: err instanceof AdminApiError ? err.message : 'Could not reorder',
      });
    }
    await refreshAll();
  }

  async function makeFirst(map: SiteMapOut) {
    try {
      await adminJson(adminApi('sites', site.id), 'PATCH', {
        default_map: `drawn:${map.id}`,
      });
      toast.show({
        kind: 'success',
        message: `${map.title || defaultTitle(map.kind)} is shown first on the site page`,
      });
    } catch (err) {
      toast.show({
        kind: 'error',
        message: err instanceof AdminApiError ? err.message : 'Could not change the first map',
      });
    }
    await refreshAll();
  }

  function noteKeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    if ((unsaved || isNew) && !saving) save();
  }
</script>

<svelte:window onbeforeunload={beforeUnload} />

<section class="editor-page">
  <div class="head">
    <h2>Drawn maps</h2>
    <div class="actions">
      <button
        type="button"
        class="dl-btn dl-btn-solid dl-btn-sm"
        onclick={startFromOsm}
        disabled={seeding || !origin}
        aria-busy={seeding}
        aria-describedby={origin ? undefined : 'dl-maps-no-origin'}
      >
        {seeding ? 'Fetching from OpenStreetMap…' : 'Start from OpenStreetMap'}
      </button>

      <button
        type="button"
        class="dl-btn dl-btn-ghost dl-btn-sm"
        onclick={() => startBlank('sitemap')}
      >
        Blank site map
      </button>
      <button
        type="button"
        class="dl-btn dl-btn-ghost dl-btn-sm"
        onclick={() => startBlank('stickmap')}
      >
        Blank stick map
      </button>
    </div>
  </div>
  {#if !origin}
    <p class="muted" id="dl-maps-no-origin">
      This site has no coordinates yet: set them under Details to start from OpenStreetMap and place
      new maps on the globe.
    </p>
  {/if}

  {#if restored && draft && openId !== null}
    <div class="restored" role="status">
      <p>{restoredWords}</p>
      <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" onclick={close}>
        Discard it
      </button>
    </div>
  {/if}

  {#if drawn.length || isNew}
    <ul class="map-list">
      {#each drawn as m, i (m.id)}
        {const title = $derived(m.title || defaultTitle(m.kind))}
        <li class={['map-row', { open: openId === m.id }]}>
          <span class="badge">{defaultTitle(m.kind)}</span>
          <span class="map-title">{title}</span>
          <span class="muted dl-num">
            {mapSummary(m)} · revision {m.revision}{m.from_commons ? ' · from the commons' : ''}
          </span>
          {#if drawn.length > 1}
            <label class="first">
              <input
                type="radio"
                name="dl-first-map-{site.id}"
                checked={shownFirst === m.id}
                onchange={() => makeFirst(m)}
              />
              Shown first
            </label>
          {/if}
          <span class="row-actions">
            {#if drawn.length > 1}
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm"
                onclick={() => move(i, -1)}
                disabled={i <= lowestMovable}
                aria-label="Move {title} up"
              >
                ↑
              </button>
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm"
                onclick={() => move(i, 1)}
                disabled={i < lowestMovable || i === drawn.length - 1}
                aria-label="Move {title} down"
              >
                ↓
              </button>
            {/if}
            <button
              type="button"
              class="dl-btn dl-btn-ghost dl-btn-sm"
              aria-label="{openId === m.id ? 'Close' : 'Edit'} {title}"
              disabled={copying}
              onclick={() => (openId === m.id ? close() : edit(m))}
            >
              {openId === m.id ? 'Close' : 'Edit'}
            </button>

            {#if !m.from_commons}
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm danger"
                aria-label="Delete {title}"
                onclick={() => remove(m)}
              >
                Delete
              </button>
            {/if}
          </span>
        </li>
      {/each}
      {#if isNew && draft}
        <li class="map-row open">
          <span class="badge">{defaultTitle(draft.kind)}</span>
          <span class="map-title">{draft.title || defaultTitle(draft.kind)}</span>
          <span class="unsaved">new · not saved yet</span>
          <span class="row-actions">
            <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" onclick={close}>
              Discard
            </button>
          </span>
        </li>
      {/if}
    </ul>
  {:else}
    <p class="muted">
      No drawn maps yet. A <strong>site map</strong> is a lake, quarry or reef with a shoreline,
      depth contours, dive paths and objects — start it from OpenStreetMap to get the shore for
      free. A <strong>stick map</strong> is a cave line survey: stations, distances, bearings. Both can
      be traced over the locator map or a reference map.
    </p>
  {/if}

  {#if draft && openId !== null}
    <div class="editor dl-card">
      {#key editorKey}
        <SiteMapEditor
          bind:this={editor}
          {shape}
          {tooFar}
          onShape={(next) => {
            shape = next;
            if (unsaved) keepSoon();
            else forget();
          }}
          value={draft}
          {underlays}
          fresh={isNew}
          bind:expanded
          status={saving
            ? 'Saving…'
            : isNew
              ? 'New, not saved'
              : unsaved
                ? 'Not saved yet'
                : 'Saved'}
          message={failure}
          signIn={signedOut ? urls.admin.login() : ''}
          canSave={unsaved}
          {saving}
          notice={restoredWords
            ? {
                text: restoredWords,
                kind: 'status',
                actions: [{ label: 'Discard', onclick: close }],
              }
            : null}
          {note}
          onNote={(next) => {
            note = next;
            keepSoon();
          }}
          onsave={save}
          onAddPicture={addPicture}
          onChange={(m) => {
            draft = m;
            dirty = JSON.stringify(m) !== base;
            blank = isNew && !dirty;
            if (unsaved) keepSoon();
            else forget();
          }}
        />
      {/key}
      <div class="save-row">
        <span class="muted" role="status">
          {isNew ? 'New map, not saved yet' : unsaved ? 'Unsaved changes' : 'Saved'} · every save is one
          git commit
        </span>
        <span class="save-controls">
          <input
            type="text"
            class="note dl-input"
            aria-label="What changed"
            placeholder={isNew
              ? 'What this map is, e.g. Shore and contours from OSM'
              : 'What changed, e.g. Added the second sump'}
            maxlength="200"
            bind:value={note}
            oninput={keepSoon}
            onkeydown={noteKeydown}
          />
          <button
            type="button"
            class="dl-btn dl-btn-solid dl-btn-sm"
            disabled={!(unsaved || isNew) || saving}
            onclick={save}
          >
            {saving ? 'Saving…' : 'Save map'}
          </button>
        </span>
      </div>
      {#if shownMap}
        <div class="history">
          <p class="dl-num">Revision {shownMap.revision}</p>
          <ChangeList entries={shownMap.changelog} />
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .restored {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin-bottom: 8px;
    padding: 8px 12px;
    border: 1px solid var(--dl-color-accent2);
    border-radius: var(--dl-radius);
  }
  .restored p {
    margin: 0;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  h2 {
    font-size: var(--dl-text-body);
    margin: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .map-list {
    list-style: none;
    padding: 0;
    margin: 8px 0 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .map-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding: 8px 10px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    background: var(--dl-color-surface);
  }
  .map-row.open {
    border-color: var(--dl-color-accent2);
  }
  .map-title {
    font-weight: 500;
  }
  .row-actions {
    margin-left: auto;
    display: flex;
    gap: 4px;
  }
  .badge {
    font-size: var(--dl-text-label);
    font-style: italic;
    color: var(--dl-color-text-muted);
  }
  .first {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    cursor: pointer;
  }
  .unsaved {
    color: var(--dl-color-text);
    font-style: italic;
    font-size: var(--dl-text-label);
  }
  .muted {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  .editor {
    padding: 14px;
    background: var(--dl-color-bg-elevated);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .save-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    border-top: 1px solid var(--dl-color-border-strong);
    padding-top: 10px;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  .save-controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1 1 320px;
    justify-content: flex-end;
  }
  .note {
    flex: 1 1 auto;
    min-width: 0;
    max-width: 420px;
  }
  .history {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .history p {
    margin: 0;
    font-size: var(--dl-text-label);
  }
  .danger:hover {
    border-color: var(--dl-color-error);
    color: var(--dl-color-error);
  }
  @media (max-width: 700px) {
    .editor {
      padding: 8px;
    }
    .actions .dl-btn,
    .save-controls .dl-btn {
      min-height: 44px;
    }
  }
  @media (pointer: coarse) {
    .row-actions .dl-btn {
      min-width: var(--dl-tap-min, 44px);
      min-height: var(--dl-tap-min, 44px);
    }
    .first {
      min-height: var(--dl-tap-min, 44px);
    }
    .first input {
      width: 22px;
      height: 22px;
    }
  }
</style>
