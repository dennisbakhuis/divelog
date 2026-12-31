<script lang="ts">
  import { flushSync, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import SiteMapView from '#lib/components/dive/SiteMapView.svelte';
  import SignPicker from '#lib/components/map/SignPicker.svelte';
  import Frame, { type FrameTool } from '#lib/components/map/frame/Frame.svelte';
  import { FRAME_ICONS } from '#lib/components/map/frame/icons.js';
  import type {
    FrameAction,
    FrameFind,
    FrameMessage,
    FramePanel,
  } from '#lib/components/map/frame/types.js';
  import { renderLocatorImage, type TileSource } from '#lib/components/map/locator-image.js';
  import { AdminApiError, adminApi, adminJson } from '#lib/core/admin/client.js';
  import {
    clearOverlayDraft,
    draftOnMap,
    readOverlayDraft,
    writeOverlayDraft,
    type OverlayDraft,
  } from '#lib/core/admin/overlay-draft.js';
  import { sameStored, saveOverlay } from '#lib/core/admin/overlay-save.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { confirmDialog } from '#lib/core/ui/confirm.js';
  import { knownMark, markLabel } from '#lib/core/dive/marks.js';
  import {
    copyRoute,
    drawTo,
    openOverlay,
    partToMap,
    placeOnMap,
    spotAt,
  } from '#lib/core/dive/overlay-edit.js';
  import { LOCATOR_MAP, placeOverlay, type PlacedOverlay } from '#lib/core/dive/overlay.js';
  import type { DiveAdmin, MapDive, OverlayHelp } from '#lib/core/dive/types.js';
  import {
    defaultTitle,
    edgeKey,
    emptySiteMap,
    extentOf,
    findNode,
    mapBounds,
    type DiveMapAnnotation,
    type MapOrigin,
    type MapPoint,
    type SiteMapOut,
  } from '#lib/core/dive/sitemap.js';
  import { overlaySheet } from '#lib/core/dive/overlay-view.js';
  import { OBJECT_KINDS } from '#lib/core/dive/objects.js';
  import type { Act, Hit } from '#lib/core/map/act.js';
  import { chartPalette } from '#lib/core/map/locator.js';
  import { openingBox } from '#lib/core/map/opening.js';
  import { describeHit } from '#lib/core/map/say.js';
  import { locatorFrame } from '#lib/core/map/trace.js';
  import type { EditorCommand } from '#lib/core/ui/editor-keys.js';
  import { legsOnLine } from './handles.js';
  import { hintFor, type Hint } from './hints.js';
  import { copyableOn, type Copyable } from './dive-info.js';
  import OverlayDetails from './OverlayDetails.svelte';
  import OverlayMore from './OverlayMore.svelte';
  import OverlayStrip from './OverlayStrip.svelte';
  import RouteLayer from './RouteLayer.svelte';
  import { OverlayState, type Draw, type ToolName } from './state.svelte.js';
  import { mark } from './tools/mark.js';
  import { going, route } from './tools/route.js';
  import { extrasFor, firstStretch, select, selectionFor } from './tools/select.js';
  import type { Tool } from './tools/types.js';

  const { urls } = getDivelog();

  let {
    open,
    maps,
    siteId = null,
    place = null,
    value,
    saved,
    number = null,
    saves = false,
    help = null,
    oldMap = null,
    placeNew = false,
    viewHref,
    photos = [],
    tanks = [],
    tiles = { indexUrl: urls.tiles('index.json'), tilesBase: urls.tilesBase },
    renderLocator = renderLocatorImage,
    onclose,
    onchange,
    onsaved,
  }: {
    open: boolean;
    /** The drawn maps of the site of the dive. */
    maps: SiteMapOut[];
    siteId?: string | null;
    /** Where the site lies on earth, for drawing on a chart without a map. */
    place?: MapOrigin | null;
    /** The overlay the dive has. */
    value: DiveMapAnnotation | null;
    /** What the server has, when the form is ahead of it. */
    saved?: DiveMapAnnotation | null;
    number?: number | null;
    /** Save stores the overlay of dive `number` alone; else it is kept by `onchange`. */
    saves?: boolean;
    /** How the stored overlay stands on its map. */
    help?: OverlayHelp | null;
    /** The map the overlay was drawn on, when the site's was drawn anew since. */
    oldMap?: SiteMapOut | null;
    /** Asked for on the way here: a dive on a map that was drawn anew is put on the new one at once. */
    placeNew?: boolean;
    viewHref?: string;
    photos?: { id: string; url: string; label: string }[];
    tanks?: string[];
    tiles?: TileSource;
    renderLocator?: typeof renderLocatorImage;
    /** `unsaved` when the drawing is kept in this browser and not stored. */
    onclose: (unsaved: boolean) => void;
    onchange?: (annotation: DiveMapAnnotation | null) => void;
    onsaved?: (annotation: DiveMapAnnotation | null) => void;
  } = $props();

  // What a lake here shows most comes first: a phone has room for three without a swipe.
  const OFTEN = ['pike', 'fish', 'eel'];
  const often = (kind: string) => (OFTEN.includes(kind) ? OFTEN.indexOf(kind) : OFTEN.length);
  const animals = OBJECT_KINDS.filter((o) => o.group === 'Animals').sort(
    (a, b) => often(a.kind) - often(b.kind),
  );
  const TOOLS: Record<ToolName, Tool> = { select, route, mark };
  const desk = new OverlayState();
  let view = $state<ReturnType<typeof SiteMapView>>();
  let frame = $state<ReturnType<typeof Frame>>();
  let textField = $state<HTMLInputElement>();
  let depthField = $state<HTMLInputElement>();
  let coarse = $state(false);
  const pointer = $derived<'touch' | 'mouse'>(coarse ? 'touch' : 'mouse');

  $effect(() => {
    const query = window.matchMedia?.('(pointer: coarse)');
    if (!query) return;
    coarse = query.matches;
    const sync = (e: MediaQueryListEvent) => (coarse = e.matches);
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  });

  let panelOf = $state<'details' | 'more' | 'marks' | null>(null);
  let dives = $state.raw<Copyable[] | null>(null);
  let looking = $state(false);
  let sought = $state.raw<Hit | null>(null);
  let menu = $state.raw<{ x: number; y: number } | null>(null);

  // ── which map ──

  const chart = $derived.by((): SiteMapOut | null => {
    const at = value?.map_id === LOCATOR_MAP ? (value.locator ?? place) : place;
    if (!at) return null;
    return {
      ...emptySiteMap('sitemap', at),
      id: LOCATOR_MAP,
      site_id: siteId ?? '',
      sort: 0,
      revision: 1,
      title: '',
      changelog: [],
      updated_at: null,
      from_commons: false,
    };
  });

  function mapFor(annotation: DiveMapAnnotation): SiteMapOut | null {
    const own = maps.find((m) => m.id === annotation.map_id);
    if (own) return own;
    if (annotation.map_id === LOCATOR_MAP) return chart;
    return overlaySheet(annotation, siteId ?? '');
  }

  let opening = $state.raw<ReturnType<typeof openingBox>>(null);
  let loaded = $state(0);
  let base = $state.raw<DiveMapAnnotation | null>(null);
  /** What was drawn on each map, so changing your mind loses nothing. */
  let drawnOn: Record<string, Draw> = {};

  function frameMap(map: SiteMapOut) {
    const overlay = desk.draw!.overlay;
    const points: MapPoint[] = [...(overlay.parts ?? []).flatMap((p) => p.points), ...overlay.pins];
    if (points.length) {
      const box = extentOf(points);
      const pad = Math.max(20, 0.15 * Math.max(box.maxX - box.minX, box.maxY - box.minY));
      opening = {
        minX: box.minX - pad,
        minY: box.minY - pad,
        maxX: box.maxX + pad,
        maxY: box.maxY + pad,
      };
    } else if (map.id === LOCATOR_MAP) {
      opening = { minX: -150, minY: -150, maxX: 150, maxY: 150 };
    } else {
      const entrance = map.nodes.find((n) => n.type === 'entrance' || n.type === 'entry');
      opening =
        map.kind === 'stickmap'
          ? openingBox(map, entrance?.id ?? null, window.innerWidth, window.innerHeight * 0.6)
          : null;
    }
    loaded++;
  }

  /** The old map the server gave with the stored overlay, for one drawn on that same map. */
  function wasFor(annotation: DiveMapAnnotation | null) {
    if (!annotation || !value || !help || help.old_map) return null;
    const same = annotation.map_id === value.map_id && annotation.revision === value.revision;
    const now = maps.find((m) => m.id === annotation.map_id)?.revision ?? 0;
    return same && annotation.revision < now ? help.was : null;
  }

  function load(map: SiteMapOut, stored: DiveMapAnnotation | null, kept?: Draw | null) {
    desk.load(map, stored, wasFor(stored), kept);
    frameMap(map);
  }

  // ── open ──

  let restored = $state.raw<{ at: number; more: string } | null>(null);
  /** When the draft was written that this editor wrote or put back; another tab may have its own. */
  let draftOf: number | null = null;
  /**
   * Work that made way for the stored drawing (`draw`). The browser keeps it until something else
   * is drawn or saved, or the cross settles it; `at` is when it was written last. `moved` is the
   * stored drawing as it was put on other maps, where nothing was drawn yet. Without `draw`
   * nobody chose the stored drawing: only another map, on which the work has no place.
   */
  let aside = $state.raw<{
    draw: Draw | null;
    moved: Draw[];
    work: Omit<OverlayDraft, 'savedAt'>;
    at: number | null;
  } | null>(null);
  let conflict = $state.raw<{ theirs: DiveMapAnnotation | null } | null>(null);
  let notice = $state.raw<{ id: number; text: string } | null>(null);
  let notices = 0;
  let failure = $state('');
  let signedOut = $state(false);
  let offline = $state(false);
  let saving = $state(false);
  /** An empty drawing was stored just now: that is saved too. */
  let emptied = $state(false);
  let lookAt = $state('');
  /** The map was drawn anew: the old one, with what was drawn on it. */
  let anew = $state.raw<{ map: SiteMapOut; overlay: DiveMapAnnotation } | null>(null);
  let ghost = $state.raw<MapPoint[][]>([]);
  let given: DiveMapAnnotation | null = null;

  const tell = (text: string) => (notice = { id: ++notices, text });

  function start() {
    restored = conflict = notice = null;
    failure = lookAt = '';
    signedOut = offline = emptied = false;
    anew = null;
    draftOf = null;
    aside = null;
    ghost = [];
    drawnOn = {};
    panelOf = null;
    dives = null;
    base = saved === undefined ? value : saved;
    given = value;
    const draft = saves && number !== null ? readOverlayDraft(number) : null;
    const kept = draft && !sameStored(draft.overlay, value) ? draft : null;
    if (draft && !kept) clearOverlayDraft(number!);
    const shown = kept?.overlay ?? value;
    const map = shown ? mapFor(shown) : maps.length === 1 ? maps[0] : maps.length ? null : chart;
    if (!map) {
      desk.unload(value);
      return;
    }
    if (!kept) {
      load(map, value);
      desk.ahead = !sameStored(value, base);
      look();
      return;
    }
    base = JSON.parse(kept.base) as DiveMapAnnotation | null;
    restored = { at: kept.savedAt, more: '' };
    draftOf = kept.savedAt;
    const stored = saved === undefined ? value : saved;
    if (!sameStored(base, stored)) conflict = { theirs: stored };
    if (!kept.overlay) {
      const overlay = { ...openOverlay(map, value!), parts: [], pins: [] };
      load(map, value, { overlay, map: null, added: [] });
      return;
    }
    const mine = kept.overlay;
    const { changed, ...draw } = draftOnMap({ ...kept, overlay: mine }, map, wasFor(mine));
    load(map, value, draw);
    if (!changed) return;
    const { placed, before, freed } = changed;
    const old = kept.on ?? (value?.revision === before.revision ? oldMap : null);
    if (placed.code === 'anew' && old) anew = { map: old, overlay: openOverlay(old, before) };
    else if (placed.state === 'look') showLook(placed);
    const more = freed
      ? 'The map was changed since, so the part you added to it stays free.'
      : lookAt;
    restored = { at: kept.savedAt, more };
  }

  // The form around the editor may hear only now that what it saved is stored.
  let known: DiveMapAnnotation | null | undefined;
  $effect(() => {
    const now = saved;
    untrack(() => {
      if (open && known !== undefined && now !== undefined && sameStored(base, known)) base = now;
      known = now;
    });
  });

  /** What has happened to the map since the dive was drawn on it. */
  function look() {
    if (!value || !help || value.map_id !== desk.map?.id) return;
    if (help.old_map) {
      if (oldMap && value.revision < desk.map.revision)
        anew = { map: oldMap, overlay: openOverlay(oldMap, value) };
      return;
    }
    if (help.state !== 'look') return;
    // The form may still have what the server said before the overlay was saved.
    const placed = placeOverlay(desk.map, value, wasFor(value));
    if (placed.state === 'look') showLook(placed);
  }

  function showLook(placed: PlacedOverlay) {
    lookAt = 'The map has changed here. This part keeps the shape you drew.';
    const id = placed.parts.find((p) => p.legs.some((leg) => leg.how === 'drawn'))?.id;
    const part = desk.parts.find((p) => p.id === id);
    if (!part || part.points.length < 2) return;
    desk.tool = 'select';
    desk.select({
      type: 'stretch',
      part: part.id,
      from: 0,
      to: part.points.length - 2,
      leg: 0,
      at: 0.5,
    });
  }

  $effect.pre(() => {
    if (open) untrack(start);
  });
  // After the editor stands, as if the button was pressed: so it is a change to save or undo.
  $effect(() => {
    if (placeNew && anew) untrack(placeAnew);
  });

  // ── keeping ──

  const UNKEPT = 'This browser cannot keep your drawing: save before you leave.';

  function dropDraft() {
    if (number !== null && draftOf !== null) clearOverlayDraft(number, draftOf);
    draftOf = null;
  }

  function work(): Omit<OverlayDraft, 'savedAt'> {
    const { map, added } = desk.draw!;
    return {
      overlay: desk.result,
      base: JSON.stringify(base),
      map,
      added,
      on: { ...desk.map!, changelog: [] },
    };
  }

  /** The work that made way, while nothing else was drawn. */
  function madeWay() {
    if (!aside || !desk.draw) return null;
    if (desk.draw === aside.draw || aside.moved.includes(desk.draw)) return aside;
    // On its own map a clean drawing means that the work itself was undone.
    const away = !!aside.draw || desk.map?.id !== aside.work.on?.id;
    return !desk.dirty && away ? aside : null;
  }

  /** Whether the stored drawing that the work made way for is on the screen. */
  const onStored = () =>
    !!aside &&
    (desk.draw === aside.draw || (!desk.dirty && desk.map?.id === aside.draw?.overlay.map_id));

  /** Put another drawing or map on the screen as one step, with the steps before it. */
  function swap(map: SiteMapOut, stored: DiveMapAnnotation | null) {
    const { past } = desk.steps;
    desk.takeOver(map, stored, wasFor(stored));
    desk.steps = { ...desk.steps, past: [...past, ...desk.steps.past] };
    frameMap(map);
  }

  /** Keep unsaved work in this browser; false when it cannot be. */
  function keep(): boolean {
    if (!saves || number === null || !desk.draw) return true;
    const held = madeWay();
    if (!desk.dirty && !held) {
      dropDraft();
      return true;
    }
    if (held) {
      const there = readOverlayDraft(number)?.savedAt;
      const others = there !== undefined && there !== draftOf;
      if (others || (held.at !== null && held.at === draftOf)) return true;
    }
    const kept = writeOverlayDraft(number, held ? held.work : work());
    if (kept === null) failure = UNKEPT;
    else {
      draftOf = kept;
      if (held) held.at = kept;
      if (failure === UNKEPT) failure = '';
    }
    return kept !== null;
  }

  /** Whether leaving the page now loses the drawing. */
  export function loses(): boolean {
    return open && !keep();
  }

  $effect(() => {
    if (!open || !desk.draw) return;
    const dirty = desk.dirty;
    if (!saves) {
      const next = desk.result;
      if (JSON.stringify(next) === JSON.stringify(given)) return;
      given = next;
      untrack(() => onchange?.(next));
      return;
    }
    if (!dirty) {
      untrack(keep);
      return;
    }
    const timer = setTimeout(keep, 400);
    return () => clearTimeout(timer);
  });

  function flush() {
    if (open) keep();
  }

  /** The saved drawing in place of the recovered one, as one step that Undo takes back. */
  function backToSaved() {
    // The answer to a save is about the drawing that was sent.
    if (saving) return;
    const map = value ? mapFor(value) : desk.map;
    if (!map) {
      failure = 'The map of the saved drawing is not there any more.';
      return;
    }
    const at = keep() ? draftOf : null;
    const mine = work();
    restored = null;
    swap(map, value);
    desk.ahead = !sameStored(value, base);
    aside = { draw: desk.draw!, moved: [], work: mine, at };
    lookAt = '';
    look();
    if (anew || lookAt) return;
    tell(
      value
        ? 'This is the saved drawing. Undo brings yours back.'
        : 'The drawing is empty again. Undo brings yours back.',
    );
  }

  // ── saving ──

  async function close() {
    // Going back to the saved drawing and then closing on it is a choice made twice.
    if (onStored()) {
      aside = null;
      dropDraft();
      onclose(false);
      return;
    }
    const safe = keep();
    const mayLose =
      safe ||
      (await confirmDialog({
        title: 'Close without saving?',
        body: 'This browser cannot keep the drawing; it is lost when you close it.',
        confirmLabel: 'Close',
        cancelLabel: 'Stay',
        danger: true,
      }));
    if (mayLose) onclose(safe && saves && (desk.dirty || !!madeWay()));
  }

  export async function save(force = false) {
    if (!saves) return close();
    if (number === null || !desk.draw || saving) return;
    saving = true;
    failure = '';
    signedOut = offline = false;
    const sent = desk.draw;
    const out = await saveOverlay({
      number,
      siteId,
      base,
      overlay: desk.result,
      map: sent.map,
      added: sent.added,
      force,
    });
    saving = false;
    if (out.type === 'saved') {
      base = out.overlay;
      emptied = !out.overlay;
      conflict = restored = anew = aside = null;
      lookAt = '';
      desk.kept(out.overlay, sent, out.map, out.mapFailed);
      keep();
      if (out.mapFailed) tell('The map could not be saved, so the part stays free.');
      onsaved?.(out.overlay);
      return;
    }
    if (out.map) desk.mapKept(sent, out.map);
    keep();
    if (out.type === 'changed') conflict = { theirs: out.theirs };
    else if (out.type === 'signed-out') signedOut = true;
    else if (out.type === 'offline') offline = true;
    else failure = out.message;
  }

  function takeTheirs() {
    if (saving) return;
    const theirs = conflict!.theirs;
    const map = theirs ? mapFor(theirs) : desk.map;
    conflict = null;
    if (!map) {
      failure = 'The map of the other drawing is not there any more.';
      return;
    }
    const at = keep() ? draftOf : null;
    const mine = work();
    restored = anew = null;
    lookAt = '';
    base = theirs;
    swap(map, theirs);
    aside = { draw: desk.draw!, moved: [], work: mine, at };
    tell('This is the other drawing. Undo brings yours back.');
  }

  /** The overlay needs a look and is right as it shows. */
  function looksRight() {
    if (saving) return;
    anew = null;
    lookAt = '';
    desk.accept();
    void save();
  }

  function step(way: 'undo' | 'redo') {
    const from = desk.map?.id;
    if (way === 'undo' && aside && desk.draw === aside.draw) {
      // What was said is about the saved drawing, which goes.
      anew = notice = null;
      lookAt = '';
    }
    desk[way]();
    const { map, draw, steps, flags, ahead } = desk;
    if (!map || map.id === from) return;
    // What counts as changed is worked out for the map that is on the screen.
    desk.load(map, desk.stored, wasFor(desk.stored), draw);
    desk.steps = steps;
    desk.flags = flags;
    desk.ahead = ahead;
    notice = null;
    frameMap(map);
  }

  function download() {
    const link = document.createElement('a');
    const text = JSON.stringify(conflict!.theirs, null, 2);
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = `dive-${number}-overlay.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  // ── other maps and dives ──

  function chooseMap(target: SiteMapOut) {
    // The answer to a save is about the map that was sent; the list stays open for another tap.
    if (saving) return;
    panelOf = null;
    dives = null;
    if (target.id === desk.map?.id) return;
    // Undo leads back to the recovered work from here on.
    restored = notice = null;
    const from = desk.draw ? { map: desk.shownMap!, overlay: desk.draw.overlay } : null;
    if (from) drawnOn[from.map.id] = desk.draw!;
    const before = drawnOn[target.id];
    const mine = desk.stored ?? value;
    if (!from) {
      load(target, mine);
      return;
    }
    const { ahead } = desk;
    const held = madeWay();
    // The work itself was undone on its own map: nothing is left to go back to.
    if (!held && !desk.dirty) aside = null;
    const drawn =
      saves && desk.dirty && !held
        ? { draw: null, moved: [], at: keep() ? draftOf : null, work: work() }
        : null;
    swap(target, mine);
    const { steps } = desk;
    fill(target, from, before);
    // Choosing the map and what is put on it is one step.
    desk.steps = steps;
    desk.ahead = ahead;
    if (held) held.moved.push(desk.draw!);
    else if (drawn && !desk.dirty) aside = drawn;
  }

  /** What was drawn goes along to a chosen map, or what was drawn there before comes back. */
  function fill(
    target: SiteMapOut,
    from: { map: SiteMapOut; overlay: DiveMapAnnotation },
    before: Draw | undefined,
  ) {
    if (before) {
      desk.commit(before.overlay, null, { map: before.map, added: before.added });
      desk.use('select');
      return;
    }
    const count = (o: DiveMapAnnotation) =>
      (o.parts ?? []).reduce((n, p) => n + p.points.length, 0) + o.pins.length;
    const all = count(from.overlay);
    if (!all) return;
    const placed = placeOnMap(from.map, from.overlay, target);
    const there = count(placed.overlay);
    // Nothing of it here: what is stored on this map stays, rather than an empty drawing over it.
    if (there) {
      desk.commit(placed.overlay);
      desk.use('select');
    }
    frameMap(target);
    if (there < all)
      tell(
        there
          ? `${there} of ${all} points are placed. The rest is left out; choose the other map again to have it back.`
          : 'What you drew is not on this map. Go back to the other map to have it again.',
      );
  }

  const others = $derived(maps.filter((m) => m.id !== desk.map?.id));

  function placeAnew() {
    const { map: from, overlay: old } = anew!;
    const placed = placeOnMap(from, old, desk.map!);
    ghost = (old.parts ?? []).map((p) => p.points);
    desk.place(placed.overlay);
    desk.use('select');
    // Taken hold of already: a finger can put a bend right without a tap on the route first.
    const first = desk.parts.find((p) => p.points.length > 1);
    if (first) desk.select(firstStretch(desk, first));
    anew = null;
    const missing = placed.missing[0]?.text;
    if (missing) tell(missing);
  }

  async function loadDives() {
    const map = desk.map;
    if (!map || map.id === LOCATOR_MAP) return;
    looking = true;
    try {
      const found = await adminJson<MapDive[]>(adminApi('maps', map.id, 'dives'));
      const others = found.filter((d) => d.number !== number).slice(-24);
      const full = await Promise.all(
        others.map((d) => adminJson<DiveAdmin>(adminApi('dives', d.number))),
      );
      dives = full.map((d) => copyableOn(map, d)).filter((d) => d !== null);
    } catch (err) {
      failure = err instanceof AdminApiError ? err.message : 'No connection.';
      panelOf = null;
    } finally {
      looking = false;
    }
  }

  function copy(dive: Copyable) {
    const mine = desk.overlay;
    const theirs = copyRoute(desk.shownMap!, dive.annotation);
    desk.commit({ ...theirs, pins: mine.pins, note: mine.note });
    panelOf = null;
    desk.use('select');
    frameMap(desk.map!);
  }

  /** "More" was opened to copy a dive: those stand first then, and else the maps. */
  let copying = $state(false);

  function openMore(toCopy = false) {
    copying = toCopy;
    panelOf = 'more';
    if (toCopy) void loadDives();
  }

  const canAdd = $derived(saves && !!siteId && desk.map?.id !== LOCATOR_MAP);

  function addToMap(id: string) {
    const out = partToMap(desk.shownMap!, desk.overlay, id, 'unsurveyed');
    const map = { ...desk.shownMap!, ...out.map };
    desk.commit(out.overlay, null, { map, added: [...desk.draw!.added, ...out.stations] });
    desk.select(null);
    tell('Added to the map. Save stores the map first, then the dive.');
  }

  // ── the chart under a site without a map ──

  let drawing = $state<HTMLDivElement>();
  let locator = $state.raw<{
    href: string;
    scale: number;
    dx: number;
    dy: number;
    rotation: number;
    opacity: number;
    width: number;
    height: number;
  } | null>(null);

  $effect(() => {
    const map = desk.map;
    locator = null;
    if (!open || map?.id !== LOCATOR_MAP || !drawing) return;
    const framed = locatorFrame(map);
    if (!framed) return;
    const style = getComputedStyle(drawing);
    const palette = chartPalette((token) => style.getPropertyValue(token).trim());
    renderLocator(framed, tiles, undefined, palette).then(
      (image) => {
        if (desk.map !== map) return;
        locator = {
          href: image.href,
          ...framed.placement,
          width: framed.width,
          height: framed.height,
          opacity: 0.6,
        };
      },
      () => tell('The chart could not be drawn. You can draw without it.'),
    );
  });

  // ── acting ──

  let rightClick = { x: 0, y: 0 };

  /** Everything the pointer does; `SiteMapView` calls it within the event. */
  export function act(a: Act): boolean | void {
    if (!desk.draw || a.type === 'hover') return;
    desk.k = view?.pixel() ?? desk.k;
    if (a.type === 'menu') {
      if (desk.tool === 'select') select.act({ ...a, type: 'tap' }, desk);
      menu = rightClick;
      return;
    }
    if (a.type === 'tap') sought = null;
    const wanted = desk.wantsText;
    const taken = TOOLS[desk.tool].act(a, desk);
    // At once: a phone opens its keyboard only while the tap is being handled.
    if (desk.wantsText !== wanted) {
      flushSync();
      textField?.focus();
    }
    return taken;
  }

  function oncommand(command: EditorCommand): boolean {
    if (!desk.draw) return false;
    desk.k = view?.pixel() ?? desk.k;
    if (command.type === 'escape') {
      if (view?.cancelDrag()) {
        desk.preview(null);
        return true;
      }
    }
    if (command.type === 'digit') {
      // Not taken: the key is typed in the field that has the focus now.
      if (desk.chosen?.type === 'pin') depthField?.select();
      depthField?.focus();
      return false;
    }
    if (command.type === 'space' && desk.tool === 'route' && !desk.cave) {
      const on = going(desk);
      const last = on?.part.points.at(on.end === 'end' ? -1 : 0);
      if (!on || !last) return false;
      const beside = spotAt(desk.shownMap!, { x: last.x + 24 * desk.k, y: last.y }, 0, true);
      const way = { part: on.part.id, end: on.end, free: true };
      desk.commit(drawTo(desk.shownMap!, desk.overlay, beside, way));
      return true;
    }
    return TOOLS[desk.tool].command(command, desk);
  }

  // ── what is on screen ──

  const tool = $derived(TOOLS[desk.tool]);
  const shown = $derived(desk.draw ? desk.shownMap : null);
  const onLineKeys = $derived.by(() => {
    const keys = new SvelteSet<string>();
    const loose: string[] = [];
    if (!shown) return { keys, loose };
    const byKey = new Set(shown.edges.map((e) => edgeKey(e.from, e.to)));
    for (const part of desk.parts) {
      const online = shown.kind === 'stickmap' ? legsOnLine(shown, part) : [];
      online.forEach((on, i) => {
        const [a, b] = [part.points[i], part.points[(i + 1) % part.points.length]];
        if (!on) return loose.push(`${part.id}:${i}`);
        const edge = a.edge ?? b.edge;
        const key =
          a.node && b.node ? edgeKey(a.node, b.node) : edge && edgeKey(edge.from, edge.to);
        if (key && byKey.has(key)) keys.add(key);
      });
    }
    return { keys, loose };
  });

  const extras = $derived(desk.draw && desk.tool === 'select' ? extrasFor(desk, pointer) : []);
  const selection = $derived(
    desk.draw && desk.chosen ? selectionFor(desk, pointer) : sought ? [sought] : [],
  );
  const pins = $derived(
    (desk.draw ? desk.overlay.pins : []).map((p) =>
      p.kind ? { ...p, note: p.note || markLabel(p.kind) } : p,
    ),
  );
  const chosenPin = $derived(desk.chosen?.type === 'pin' ? desk.chosen.id : null);
  const pinShown = $derived(
    desk.draw && chosenPin ? desk.overlay.pins.find((p) => p.id === chosenPin) : undefined,
  );

  const nowhere = $derived(!desk.draw && !maps.length && !chart);
  const choosing = $derived(!desk.draw && !nowhere);

  const hint = $derived.by((): Hint => {
    if (nowhere)
      return {
        text: 'This site has no map and no position on earth, so there is nothing to draw on yet.',
      };
    if (!desk.draw) return hintFor({ at: 'choose-map' }, coarse);
    return hintFor(tool.hint(desk), coarse);
  });

  const label = (thing: Hit) => {
    if (thing.on === 'extra' || ('of' in thing && thing.of === 'extra'))
      return `${hint.strong ?? ''} ${hint.text}`.trim();
    return shown ? describeHit(shown, pins, thing) : '';
  };

  const kept = $derived(coarse ? 'phone' : 'Mac');
  const dirty = $derived(!!desk.draw && desk.dirty);
  const status = $derived.by(() => {
    if (saving) return 'Saving…';
    if (signedOut) return 'Log in again to save';
    if (offline) return `No connection, kept on this ${kept}`;
    if (!saves) return 'Goes with the dive when you save it';
    if (dirty || (aside && !aside.draw && madeWay())) return 'Not saved yet';
    return desk.stored || emptied ? 'Saved' : 'Nothing drawn yet';
  });

  const clock = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const message = $derived.by((): FrameMessage | null => {
    if (conflict && !saving)
      return {
        id: 'conflict',
        kind: 'alert',
        text: 'The drawing of this dive was changed elsewhere.',
        actions: [
          { label: 'Save mine on top', onclick: () => void save(true) },
          { label: 'Take the other', onclick: takeTheirs },
          { label: 'Download the other', onclick: download },
        ],
      };
    if (signedOut)
      return {
        id: 'signed-out',
        kind: 'alert',
        text: `You are signed out. Your drawing is kept on this ${kept}.`,
        actions: [{ label: 'Log in', href: urls.admin.login(), newTab: true }],
      };
    if (failure) return { id: 'failure', kind: 'alert', text: failure };
    if (anew)
      return {
        id: 'anew',
        kind: 'alert',
        text: 'This map was drawn anew. The route shows as you drew it.',
        actions: [
          { label: 'Place it on the new map', onclick: placeAnew },
          ...(saves ? [{ label: 'Keep it as drawn', onclick: looksRight }] : []),
        ],
      };
    if (restored && !saving)
      return {
        id: 'restored',
        kind: 'status',
        text: `Not saved yet, from ${clock(restored.at)}${restored.more ? `. ${restored.more}` : ''}`,
        actions: [
          {
            label: value ? 'Back to the saved one' : 'Back to an empty one',
            onclick: backToSaved,
            quiet: true,
          },
        ],
      };
    if (notice) return { id: `notice-${notice.id}`, kind: 'status', text: notice.text };
    if (lookAt)
      return {
        id: 'look',
        kind: 'status',
        text: lookAt,
        actions: saves ? [{ label: 'Looks right', onclick: looksRight }] : undefined,
      };
    return null;
  });

  const tools = $derived<FrameTool[]>(
    desk.draw
      ? [
          { value: 'select', label: 'Select', icon: FRAME_ICONS.select },
          { value: 'route', label: 'Route', icon: FRAME_ICONS.route },
          { value: 'mark', label: 'Mark', icon: FRAME_ICONS.pin },
        ]
      : [],
  );

  const actions = $derived<FrameAction[]>(
    !desk.draw
      ? []
      : tool.actions(desk).map((a) => ({
          id: a.id,
          label: a.label,
          icon: a.icon && FRAME_ICONS[a.icon],
          main: a.main,
          off: a.off,
          onclick: a.id === 'details' ? () => (panelOf = 'details') : a.run,
        })),
  );

  const panel = $derived.by((): FramePanel | null => {
    if (choosing)
      return {
        title: 'Which map did you dive?',
        content: moreContent,
        onclose: () => void close(),
      };
    const onclose = () => (panelOf = null);
    if (panelOf === 'details' && pinShown) return { title: 'Details', content: details, onclose };
    if (panelOf === 'marks') return { title: 'All marks', content: allMarks, onclose };
    if (panelOf === 'more') return { title: 'More', content: moreContent, onclose };
    return null;
  });

  const find = $derived.by((): FrameFind | undefined => {
    const map = shown;
    if (!map) return undefined;
    const kindOf = (kind: string | null) => OBJECT_KINDS.find((o) => o.kind === kind);
    const named = map.nodes.flatMap((n) => {
      const kind = n.type === 'object' ? kindOf(n.object_kind) : undefined;
      if (!n.label && !kind) return [];
      return [
        {
          id: `n:${n.id}`,
          name: n.label || kind!.label,
          about: [kind?.label, n.depth === null ? '' : `${n.depth} m`].filter(Boolean).join(', '),
          words: kind ? [kind.label, ...kind.terms] : [],
        },
      ];
    });
    const marks = desk.overlay.pins.map((p, i) => ({
      id: `p:${p.id}`,
      name: p.note || markLabel(p.kind),
      about: `Mark ${i + 1}`,
      words: [markLabel(p.kind)],
    }));
    return {
      items: [...named, ...marks],
      onpick: (item) => {
        const [type, id] = [item.id[0], item.id.slice(2)];
        const at = type === 'n' ? findNode(map, id) : desk.overlay.pins.find((p) => p.id === id);
        if (!at) return;
        const bounds = mapBounds(map, 0);
        view?.focusOn(at, Math.min(60, bounds.maxX - bounds.minX || 60));
        if (type === 'p') {
          desk.use('select');
          desk.select({ type: 'pin', id });
        } else if (desk.tool === 'route') {
          const hit: Hit = { on: 'node', id };
          act({ type: 'tap', x: at.x, y: at.y, hit, under: [], pointer, shift: false });
        } else sought = { on: 'node', id };
      },
    };
  });

  const menuView = {
    zoomIn: () => view?.zoomIn(),
    zoomOut: () => view?.zoomOut(),
    fit: () => view?.fit(),
    turnBy: (degrees: number) => view?.turnBy(degrees),
    panBy: (dx: number, dy: number) => view?.panBy(dx, dy),
  };
</script>

<svelte:window
  onpagehide={flush}
  onbeforeunload={(e) => {
    if (loses()) e.preventDefault();
  }}
/>
<svelte:document
  onvisibilitychange={() => {
    if (document.visibilityState === 'hidden') flush();
  }}
/>

{#snippet moreContent()}
  <OverlayMore
    {maps}
    current={desk.draw ? desk.map : null}
    onmap={chooseMap}
    {dives}
    loading={looking}
    {copying}
    oncopylist={() => void loadDives()}
    oncopy={desk.draw && desk.map?.id !== LOCATOR_MAP ? copy : undefined}
    note={desk.draw ? desk.overlay.note : null}
    onnote={(note) => desk.commit({ ...desk.overlay, note }, 'note')}
    viewHref={desk.draw ? viewHref : undefined}
    onkeys={desk.draw
      ? () => {
          panelOf = null;
          frame?.showKeys();
        }
      : undefined}
  />
{/snippet}

{#snippet details()}
  {#if pinShown}<OverlayDetails state={desk} pin={pinShown} {tanks} />{/if}
{/snippet}

{#snippet allMarks()}
  <div class="all-marks">
    <SignPicker
      of="marks"
      value={knownMark(desk.markKind)}
      onpick={(kind) => {
        desk.markKind = kind;
        desk.use('mark');
        panelOf = null;
      }}
    />
  </div>
{/snippet}

{#snippet hintLine()}
  {#if hint.strong}<strong>{hint.strong}</strong>{/if}
  {hint.text}
{/snippet}

{#snippet corner()}
  <button
    type="button"
    class="dl-chip other"
    onclick={() => (others.length === 1 ? chooseMap(others[0]) : openMore())}
  >
    Other map
  </button>
  <span class="map-name">{desk.map?.title}</span>
{/snippet}

{#snippet strip()}
  {#if desk.draw}
    <OverlayStrip
      state={desk}
      {animals}
      {photos}
      canCopy={desk.map?.id !== LOCATOR_MAP}
      {canAdd}
      oncopy={() => openMore(true)}
      onadd={addToMap}
      onallmarks={() => (panelOf = 'marks')}
      bind:textField
      bind:depthField
    />
  {:else if nowhere && siteId}
    <a class="dl-chip" href={urls.admin.site(siteId)}>Give the site a position</a>
  {/if}
{/snippet}

<div
  class="overlay-editor"
  role="presentation"
  oncontextmenucapture={(e) => (rightClick = { x: e.clientX, y: e.clientY })}
>
  <Frame
    bind:this={frame}
    {open}
    label="Overlay editor"
    {status}
    viewHref={status === 'Saved' ? viewHref : undefined}
    {tools}
    tool={desk.tool}
    ontool={(t) => {
      desk.use(t as ToolName);
      panelOf = null;
    }}
    more={!!desk.draw}
    onmore={() => openMore()}
    canUndo={desk.canUndo}
    canRedo={desk.canRedo}
    onundo={() => step('undo')}
    onredo={() => step('redo')}
    onclose={() => void close()}
    canSave={!saving && !!desk.draw && (!saves || dirty)}
    saveLabel={saves ? 'Save' : 'Done'}
    onsave={() => void save()}
    {find}
    {actions}
    {menu}
    onmenuclose={() => (menu = null)}
    hint={hintLine}
    {strip}
    corner={desk.draw && maps.length > 1 ? corner : undefined}
    {message}
    {panel}
    view={desk.draw ? menuView : undefined}
    {oncommand}
  >
    <div class="stage" bind:this={drawing}>
      {#if shown}
        {#key `${shown.id}:${loaded}`}
          <SiteMapView
            bind:this={view}
            map={shown}
            title={shown.title || defaultTitle(shown.kind)}
            fill
            steady
            {opening}
            {locator}
            route={onLineKeys.keys}
            {pins}
            {selection}
            {extras}
            empty={tool.empty(desk)}
            join={tool.join}
            {label}
            onact={act}
          >
            {#snippet layers(layer)}
              <RouteLayer
                {layer}
                parts={desk.parts}
                turned={desk.overlay.turned}
                loose={onLineKeys.loose}
                current={desk.tool === 'route' ? (desk.parts.at(-1)?.id ?? null) : null}
                stretch={desk.chosen?.type === 'stretch' ? desk.chosen : null}
                {ghost}
                pins={desk.overlay.pins}
                {chosenPin}
              />
            {/snippet}
          </SiteMapView>
        {/key}
      {/if}
    </div>
  </Frame>
</div>

<style>
  .overlay-editor :global(a.dl-chip) {
    display: inline-flex;
    align-items: center;
    color: var(--dl-color-text);
    text-decoration: none;
  }
  .overlay-editor {
    display: contents;
  }
  .map-name {
    margin-left: 6px;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
    pointer-events: none;
    paint-order: stroke;
    text-shadow:
      0 0 4px var(--dl-color-bg),
      0 0 4px var(--dl-color-bg);
  }
  .other {
    background: var(--dl-color-bg-elevated);
  }
  .stage {
    height: 100%;
  }
  .all-marks {
    padding: 0 12px 12px;
  }
</style>
