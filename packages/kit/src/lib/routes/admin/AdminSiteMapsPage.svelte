<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { afterNavigate, beforeNavigate, goto, refreshAll } from '$app/navigation';
  import { adminApi, adminJson, adminUpload, AdminApiError } from '#lib/core/admin/client.js';
  import {
    answerMessage,
    conflictMessage,
    failureText,
    keepAside,
    looksText,
    mapDives,
    noteSavedHere,
    saveMap,
    versionOf,
  } from '#lib/core/admin/map-save.js';
  import MapVersions from '#lib/components/map/after/MapVersions.svelte';
  import OverlayLook from '#lib/components/map/after/OverlayLook.svelte';
  import Message from '#lib/components/map/frame/Message.svelte';
  import type { FrameMessage } from '#lib/components/map/frame/types.js';
  import {
    clearMapDraft,
    readMapDraft,
    writeMapDraft,
    type MapDraft,
    type SentMap,
    type UnfinishedShape,
  } from '#lib/core/admin/map-draft.js';
  import { confirmDialog } from '#lib/core/ui/confirm.js';
  import { formatDate } from '#lib/core/dive/format.js';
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
  let offline = $state(false);
  /** Unsaved work of an earlier visit that was put back. */
  let restored = $state<{ at: number; newer: boolean } | null>(null);
  /** What a save or a brought back version says: the coming `message` of the editor. */
  let said = $state.raw<FrameMessage | null>(null);
  /** The dives whose overlay is being looked at. */
  let looking = $state.raw<number[] | null>(null);
  /** The earlier version the drawing was taken from, until it is changed or saved. */
  let restoredFrom: { revision: number; drawing: string } | null = null;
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
  const changed = $derived(dirty || !!shape || (isNew && !blank));
  const unsaved = $derived(changed || tooFar > 0);

  // ── Unsaved work stays in this browser ──

  type Work = Omit<MapDraft, 'savedAt'>;

  let keepTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the copy was written that this page wrote or put back, and what is in it. */
  let ours: { at: number; text: string } | null = null;
  /** Why it is not kept: the copy of another tab is there. */
  let otherTab = false;

  /** One side of "Back to the saved one": what belongs to the drawing besides the drawing. */
  type Side = { drawing: string; revision: number; note: string };
  /**
   * Recovered work that made way for the saved map. Undo and Redo go from one side to the other;
   * what is drawn after that belongs to the side it was drawn on.
   */
  let way: {
    work: Work;
    mine: Side;
    saved: Side;
    at: 'mine' | 'saved';
    /** The browser keeps `work` until something else is saved, or the cross settles it. */
    held: boolean;
  } | null = null;

  /** What tells the sides apart: the ids a save adds to every step do not. */
  function sideOf(map: SiteMap, unfinished: UnfinishedShape | null): string {
    const plain = { ...normalizeSiteMap(map), retired_nodes: undefined, renamed_nodes: undefined };
    return JSON.stringify([plain, unfinished]);
  }

  /** After each change: whether Undo or Redo went over to the other side. */
  function crossOver() {
    if (!way || !draft || way.mine.drawing === way.saved.drawing) return;
    const other = way.at === 'mine' ? 'saved' : 'mine';
    if (sideOf(draft, shape) !== way[other].drawing) return;
    way[way.at] = { ...way[way.at], revision: startedFrom, note };
    way.at = other;
    startedFrom = way[other].revision;
    note = way[other].note;
  }

  function work(): Work | null {
    if (!draft || openId === null) return null;
    return { id: openId, revision: startedFrom, map: draft, note, shape, sent: sentMap };
  }

  function keep() {
    clearTimeout(keepTimer);
    const kept = way?.held && !changed ? way.work : unsaved ? work() : null;
    if (!kept) return;
    const text = JSON.stringify(kept);
    const there = readMapDraft(siteId);
    if (there && there.savedAt !== ours?.at) {
      // Another tab keeps its work there: that is not written over, so this must be saved.
      otherTab = true;
      if (!unkept)
        said = {
          id: 'other-tab',
          kind: 'alert',
          text: 'Another tab has unsaved work here, so this drawing is not kept in the browser. Save it before you leave.',
        };
      unkept = true;
      return;
    }
    if (there && ours?.text === text) {
      unkept = false;
      return;
    }
    const at = writeMapDraft(siteId, kept);
    unkept = at === null;
    otherTab = false;
    if (at === null) return;
    ours = { at, text };
    if (said?.id === 'other-tab') said = null;
  }

  function keepSoon() {
    clearTimeout(keepTimer);
    keepTimer = setTimeout(keep, 300);
  }

  function forget() {
    clearTimeout(keepTimer);
    unkept = false;
    if (way) way.held = false;
    if (ours) clearMapDraft(siteId, ours.at);
    ours = null;
  }

  /** After a change: keep what is not saved, or let the copy go when nothing is left of it. */
  function settle() {
    crossOver();
    if (unsaved || way?.held) keepSoon();
    else forget();
  }

  onMount(() => {
    const kept = readMapDraft(siteId);
    const stored = kept?.id ? drawn.find((m) => m.id === kept.id) : undefined;
    // Also a copy for a map that is gone: nobody can go on with that, so it may be replaced.
    if (kept) ours = { at: kept.savedAt, text: '' };
    if (kept && (!kept.id || stored)) {
      show(kept.id, kept.map, true, false);
      shape = kept.shape;
      if (stored) base = JSON.stringify(normalizeSiteMap(stored));
      note = kept.note;
      startedFrom = kept.revision;
      sentMap = kept.sent ?? null;
      restored = { at: kept.savedAt, newer: !!stored && stored.revision > kept.revision };
      // Written again only when it is changed: until then it is the same copy in every tab.
      ours = { at: kept.savedAt, text: JSON.stringify(work()) };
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
      // The focus starts on the answer that loses nothing.
      danger: true,
    });
  }

  function show(id: string | null, map: SiteMap | null, fresh: boolean, draw = true) {
    if (id === null || draw) forget();
    way = null;
    said = null;
    restoredFrom = null;
    openId = id;
    draft = map;
    dirty = fresh;
    blank = false;
    shape = null;
    note = '';
    lastSaved = null;
    failure = '';
    signedOut = false;
    offline = false;
    restored = null;
    startedFrom = map && 'revision' in map ? Number(map.revision) : 0;
    sentMap = null;
    // Work that was never stored has nothing to go back to.
    base = map && !fresh ? JSON.stringify(normalizeSiteMap(map)) : '';
    unkept = false;
    if (fresh && draw) keepSoon();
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
    const id = openId;
    show(null, null, false);
    void focusRow(id);
  }

  let section = $state<HTMLElement>();

  /**
   * The button that opened a dialog may be another one by now, or gone: then the first button of
   * the map gets the focus, or that of the page when the map has no row any more.
   */
  async function focusRow(id: string | null) {
    await tick();
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest('dialog')) return;
    const rows = [...(section?.querySelectorAll<HTMLElement>('.map-row') ?? [])];
    const button =
      rows.find((row) => row.dataset.map === id)?.querySelector<HTMLElement>('[data-open]') ??
      section?.querySelector<HTMLElement>('.head button:not(:disabled)');
    button?.focus({ preventScroll: true });
  }

  /** The editor closed on work that is not saved: say so, and where it is. */
  function closed() {
    void focusRow(openId);
    // Going back to the saved map and then closing on it is a choice made twice.
    if (way?.held && !changed) {
      forget();
      said = null;
      return;
    }
    // A save that is still running says itself how it ended.
    if (!unsaved || saving) return;
    keep();
    toast.show(
      unkept
        ? {
            kind: 'error',
            message: otherTab
              ? 'Not saved yet, and not kept in the browser: another tab has unsaved work here. Save before you leave.'
              : 'Not saved yet, and this browser cannot keep the drawing: save before you leave.',
          }
        : { kind: 'info', message: 'Not saved yet. The drawing is kept in this browser.' },
    );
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

  /** `?edit=<map id>`, from "Edit map" on the public page. */
  function wanted(): SiteMapOut | undefined {
    const id = new URLSearchParams(window.location.search).get('edit');
    return id ? drawn.find((m) => m.id === id) : undefined;
  }

  /** `?draft=sitemap|stickmap` (from "Create & draw a map") opens a blank map straight away. */
  onMount(() => {
    const kind = draftKind();
    if (kind) void startBlank(kind);
    const map = wanted();
    if (!map) return;
    // Unsaved work on that very map is back already: it is not thrown away for the stored one.
    if (openId === map.id) expanded = true;
    else void edit(map);
  });

  // `draft` leaves the address only once the navigation that brought it has finished:
  // a shallow `goto` before that would abort it.
  afterNavigate(({ shallow, type }) => {
    if ((shallow && type === 'goto') || !(draftKind() || wanted())) return;
    const rest = window.location.search
      .slice(1)
      .split('&')
      .filter((part) => part && !part.startsWith('draft=') && !part.startsWith('edit='))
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
    offline = false;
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
            ? ' The map was saved elsewhere since then; saving asks which one goes on.'
            : ''
        }`
      : '',
  );

  async function save(over = false) {
    editor?.finishShape();
    if (!draft || openId === null) return;
    // Untouched, the drawing is still the stored one; what is saved is what the editor shows.
    if (tooFar) draft = normalizeSiteMap(draft);
    const sent = draft;
    const sentNote = note;
    // Another map may be opened before the answer comes: the answer is for this one.
    const key = editorKey;
    const title = isNew ? 'Created' : '';
    const id = openId;
    saving = true;
    failure = '';
    signedOut = false;
    offline = false;
    said = null;
    try {
      const outcome = await saveMap(adminJson, {
        siteId,
        id,
        map: sent,
        note: sentNote,
        title,
        base: startedFrom,
        before: drawn.find((m) => m.id === id)?.revision,
        sent: sentMap,
        known: drawn.map((m) => m.id),
        over,
        restored: restoredFrom,
        posting: (kept) => (sentMap = kept),
      });
      if (outcome.kind === 'saved') {
        const { stored, changed, dives } = outcome;
        if (changed) noteSavedHere(stored.id, stored.revision);
        if (key !== editorKey) {
          toast.show({ kind: 'success', message: 'The map you closed was saved' });
          await refreshAll();
          return;
        }
        // Before the message: a change of the drawing takes that away.
        const settled = editor?.accept(sent, stored) ?? sent;
        const answer = changed ? answerMessage(dives, () => lookAt(stored.id)) : null;
        if (answer) tell(answer);
        else if (!expanded)
          toast.show({ kind: 'success', message: changed ? 'Map saved' : 'Nothing changed' });
        openId = stored.id;
        lastSaved = stored;
        startedFrom = stored.revision;
        sentMap = null;
        restoredFrom = null;
        if (note === sentNote) note = '';
        restored = null;
        if (way) {
          // Work that began on an older map than the saved one must still ask after Undo.
          const { mine, saved } = way;
          if (way.at === 'mine' || mine.revision === saved.revision)
            mine.revision = stored.revision;
          saved.revision = stored.revision;
          way.held = false;
        }
        base = JSON.stringify(settled);
        // Drawing went on while the save was running: that part is still to be saved.
        dirty = JSON.stringify(draft) !== base;
        if (unsaved) keep();
        else forget();
        await refreshAll();
        return;
      }
      if (key !== editorKey) {
        const reason =
          outcome.kind === 'conflict' ? 'It was changed on another device.' : outcome.reason;
        if (outcome.kind === 'conflict') keepAside(id, sent, 'mine');
        toast.show({ kind: 'error', message: `The map you closed was not saved: ${reason}` });
        return;
      }
      if (outcome.kind === 'conflict') {
        keep();
        const { theirs } = outcome;
        tell(
          conflictMessage({
            mine: () => saveOnTop(theirs),
            theirs: () => void takeTheOther(theirs),
          }),
        );
        return;
      }
      sentMap = outcome.sent;
      keep();
      signedOut = outcome.kind === 'signed-out';
      offline = outcome.kind === 'offline';
      failure = failureText(outcome, !unkept);
      if (!expanded) toast.show({ kind: 'error', message: failure });
    } finally {
      saving = false;
    }
  }

  // ── After a save: around the editor as it is mounted now ──

  /** Said in the editor when it is open, so a save never ends the drawing; else on the page. */
  function tell(message: FrameMessage) {
    said = message;
  }

  /** The page may be scrolled down to the drawing when the message comes. */
  function inSight(el: HTMLElement) {
    void said;
    el.scrollIntoView?.({ block: 'nearest' });
  }

  function saveOnTop(theirs: SiteMapOut) {
    keepAside(theirs.id, normalizeSiteMap(theirs), 'other');
    startedFrom = theirs.revision;
    void save(true);
  }

  /** The map as the other device left it; the drawing made here stays in the browser. */
  async function takeTheOther(theirs: SiteMapOut) {
    editor?.finishShape();
    const kept = !!draft && keepAside(theirs.id, normalizeSiteMap(draft), 'mine');
    if (!kept && !(await mayDiscard())) return;
    show(theirs.id, theirs, false);
    lastSaved = theirs;
    await refreshAll();
  }

  /** An earlier version as one change in the editor, which its Undo takes back. */
  function bringBack(map: SiteMap, revision: number | null) {
    editor?.finishShape();
    if (!draft) return;
    expanded = true;
    editor?.replace(map);
    restoredFrom = revision === null ? null : { revision, drawing: versionOf(draft) };
    said = {
      id: `back-${revision}`,
      kind: 'status',
      text: 'The earlier version is back. Save keeps it, Undo takes it away again.',
    };
  }

  /** The saved map in place of the recovered drawing, as one change that Undo takes back. */
  function backToSaved() {
    const mine = work();
    const saved = isNew && draft ? emptySiteMap(draft.kind, origin) : shownMap;
    // The answer to a save is about the drawing that was sent.
    if (!mine || !saved || saving) return;
    const revision = isNew ? 0 : (shownMap?.revision ?? 0);
    way = {
      work: mine,
      mine: { drawing: sideOf(mine.map, shape), revision: startedFrom, note },
      saved: { drawing: sideOf(saved, null), revision, note: '' },
      at: 'saved',
      held: true,
    };
    startedFrom = revision;
    note = '';
    restored = null;
    base = JSON.stringify(normalizeSiteMap(saved));
    editor?.replace(saved);
    said = {
      id: 'saved-one',
      kind: 'status',
      text: isNew
        ? 'The map is empty again. Undo brings yours back.'
        : 'This is the saved map. Undo brings yours back.',
    };
  }

  function lookAt(mapId: string) {
    void mapDives(adminJson, mapId).then((dives) => {
      const numbers = dives.filter((d) => d.state === 'look').map((d) => d.number);
      if (numbers.length) looking = numbers;
      else toast.show({ kind: 'info', message: 'No dive on this map needs a look now' });
    });
  }

  async function remove(map: SiteMapOut) {
    const title = map.title || defaultTitle(map.kind);
    // A dive drawn on the map keeps the server from deleting it: say which ones beforehand.
    const dives = await mapDives(adminJson, map.id);
    if (dives.length) {
      const names = dives.map((d) => `#${d.number} (${formatDate(d.date)})`).join(', ');
      const open = await confirmDialog({
        title: `“${title}” cannot be deleted yet`,
        body: `${dives.length === 1 ? 'This dive is' : 'These dives are'} drawn on it: ${names}. Take the route off first, then delete the map.`,
        confirmLabel: `Open dive #${dives[0].number}`,
        cancelLabel: 'Keep the map',
      });
      if (open) await goto(urls.admin.dive(dives[0].number));
      return;
    }
    if (
      !(await confirmDialog({
        title: `Delete “${title}”?`,
        body: 'No dive is drawn on it.',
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
    if ((unsaved || isNew) && !saving) void save();
  }
</script>

<svelte:window onbeforeunload={beforeUnload} />

<section class="editor-page" bind:this={section}>
  {#if restored && draft && openId !== null}
    <div class="restored" role="status">
      <p>{restoredWords}</p>
      <span class="answers">
        <button
          type="button"
          class="dl-btn dl-btn-solid dl-btn-sm"
          onclick={() => (expanded = true)}
        >
          Go on drawing
        </button>
        <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" onclick={close}>
          Discard it
        </button>
      </span>
    </div>
  {/if}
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

  {#if said && !expanded}
    <div class="said" {@attach inSight}>
      <Message message={said} />
    </div>
  {/if}

  {#if drawn.length || isNew}
    <ul class="map-list">
      {#each drawn as m, i (m.id)}
        {const title = $derived(m.title || defaultTitle(m.kind))}
        {const looks = $derived(site.maps.find((r) => r.ref === `drawn:${m.id}`)?.needs_look ?? 0)}
        <li class={['map-row', { open: openId === m.id }]} data-map={m.id}>
          <span class="badge">{defaultTitle(m.kind)}</span>
          <span class="map-title">{title}</span>
          <span class="muted dl-num">
            {mapSummary(m)} · revision {m.revision}{m.from_commons ? ' · from the commons' : ''}
          </span>
          {#if openId === m.id && unsaved}<span class="unsaved">Not saved yet</span>{/if}
          {#if looks}
            <button
              type="button"
              class="dl-btn dl-btn-ghost dl-btn-sm look"
              onclick={() => lookAt(m.id)}
            >
              <span class="mark" aria-hidden="true">!</span>
              {looksText(looks)}
            </button>
          {/if}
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
            {#if openId === m.id && unsaved}
              {@render goOn(title)}
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm danger"
                aria-label="Discard changes to {title}"
                onclick={close}
              >
                Discard changes
              </button>
            {:else}
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm"
                data-open
                aria-label="{openId === m.id ? 'Close' : 'Edit'} {title}"
                disabled={copying}
                onclick={() => (openId === m.id ? close() : edit(m))}
              >
                {openId === m.id ? 'Close' : 'Edit'}
              </button>
            {/if}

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
        <li class="map-row open" data-map={NEW}>
          <span class="badge">{defaultTitle(draft.kind)}</span>
          <span class="map-title">{draft.title || defaultTitle(draft.kind)}</span>
          <span class="unsaved">new · not saved yet</span>
          <span class="row-actions">
            {@render goOn(draft.title || defaultTitle(draft.kind))}
            <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm danger" onclick={close}>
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
          stored={shownMap}
          onShape={(next) => {
            shape = next;
            settle();
          }}
          value={draft}
          {underlays}
          fresh={isNew}
          bind:expanded
          history={shownMap ? earlier : undefined}
          viewHref={isNew ? undefined : `${urls.site(siteId)}#map-${openId}`}
          status={saving
            ? 'Saving…'
            : isNew
              ? 'New, not saved'
              : unsaved
                ? 'Not saved yet'
                : 'Saved'}
          message={failure}
          signIn={signedOut ? urls.admin.login() : ''}
          {offline}
          canSave={unsaved}
          {saving}
          notice={said
            ? said
            : restoredWords && !saving
              ? {
                  text: restoredWords,
                  kind: 'status',
                  actions: [
                    {
                      label: isNew ? 'Back to an empty map' : 'Back to the saved one',
                      onclick: backToSaved,
                      quiet: true,
                    },
                  ],
                }
              : null}
          {note}
          onNote={(next) => {
            note = next;
            keepSoon();
          }}
          onsave={() => void save()}
          onAddPicture={addPicture}
          onChange={(m) => {
            if (said?.id !== 'conflict' && said?.id !== 'other-tab') said = null;
            draft = m;
            dirty = JSON.stringify(m) !== base;
            blank = isNew && !dirty;
            settle();
          }}
          onclosed={closed}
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
            onclick={() => save()}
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

{#snippet goOn(title: string)}
  <button
    type="button"
    class="dl-btn dl-btn-ghost dl-btn-sm"
    data-open
    aria-label="Go on drawing {title}"
    onclick={() => (expanded = true)}
  >
    Go on drawing
  </button>
{/snippet}

{#snippet earlier()}
  {#if shownMap}
    <MapVersions mapId={shownMap.id} revision={shownMap.revision} onversion={bringBack} />
  {/if}
{/snippet}

{#if looking}
  <OverlayLook
    dives={looking}
    onclose={() => {
      looking = null;
      void refreshAll();
    }}
  />
{/if}

<style>
  .said {
    margin-bottom: 8px;
  }
  .said :global(.message) {
    position: static;
    transform: none;
    width: auto;
    max-width: none;
    flex-wrap: wrap;
  }
  .said :global(.message p) {
    flex-basis: 150px;
  }
  .said :global(button) {
    font-family: inherit;
    cursor: pointer;
  }
  .said :global(button:not(.dl-main)) {
    color: inherit;
  }
  .look {
    gap: 8px;
  }
  .mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border: 2px solid var(--dl-color-accent2);
    border-radius: 50%;
    font-weight: 700;
    line-height: 1;
  }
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
  .answers {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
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
    flex-wrap: wrap;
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
    .look,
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
