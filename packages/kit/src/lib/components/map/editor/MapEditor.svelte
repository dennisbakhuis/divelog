<script lang="ts">
  import { flushSync, untrack, type Snippet } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import SiteMapView from '#lib/components/dive/SiteMapView.svelte';
  import { getDivelog } from '#lib/core/dive/context.js';
  import {
    NODE_TYPES,
    defaultTitle,
    farPointsText,
    findNode,
    isObjectNode,
    normalizeSiteMap,
    type MapNode,
    type SiteMap,
  } from '#lib/core/dive/sitemap.js';
  import {
    OBJECT_KINDS,
    knownKind,
    objectLabel,
    readRecent,
    rememberRecent,
  } from '#lib/core/dive/objects.js';
  import { locatorFrame, underlayPoint } from '#lib/core/map/trace.js';
  import { openingBox, spanAround } from '#lib/core/map/opening.js';
  import { chartPalette } from '#lib/core/map/locator.js';
  import { inField, type EditorCommand } from '#lib/core/ui/editor-keys.js';
  import type { Act, Extra, Layer } from '#lib/core/map/act.js';
  import type { UnfinishedShape } from '#lib/core/admin/map-draft.js';
  import { renderLocatorImage, LocatorImageError, type TileSource } from '../locator-image';
  import SignPicker from '../SignPicker.svelte';
  import Frame from '../frame/Frame.svelte';
  import { buildSheet, printSheet, savePicture } from '#lib/components/dive/map-sheet.js';
  import { FRAME_ICONS } from '../frame/icons.js';
  import type { FindItem, FrameAction, FrameMessage, FramePanel } from '../frame/types.js';
  import { EditorState, TEXT_KIND, type Env, type ToolName } from './state.svelte.js';
  import { toolOf } from './tools/index.js';
  import { groupHandle, turnHandle } from './tools/move.js';
  import { startPicture } from './tools/picture.js';
  import Strip from './Strip.svelte';
  import Details from './Details.svelte';
  import More, { type UnderlayOption } from './More.svelte';
  import Layers from './Layers.svelte';

  const { urls } = getDivelog();

  let {
    value,
    underlays = [],
    onChange,
    tiles = { indexUrl: urls.tiles('index.json'), tilesBase: urls.tilesBase },
    renderLocator = renderLocatorImage,
    fresh = false,
    expanded = $bindable(false),
    status = '',
    message = '',
    signIn = '',
    offline = false,
    canSave = false,
    saving = false,
    onsave,
    onAddPicture,
    shape = null,
    onShape,
    stored = null,
    tooFar = 0,
    viewHref,
    notice = null,
    note,
    onNote,
    history,
    onprint,
    onpicture,
    onclosed,
  }: {
    value: SiteMap;
    /** Maps that can be traced over: sketches, reference maps, uploads. */
    underlays?: UnderlayOption[];
    onChange: (map: SiteMap) => void;
    /** Where the locator tiles live; the dive log's own by default. */
    tiles?: TileSource;
    /** Draws the locator picture; replaceable for tests. */
    renderLocator?: typeof renderLocatorImage;
    /** A map that was never saved starts with the tool that places points. */
    fresh?: boolean;
    /** Whether the editor fills the screen. */
    expanded?: boolean;
    /** For the bar: whether the map is saved, and what went wrong. */
    status?: string;
    message?: string;
    /** Where to sign in again, when that is what went wrong. */
    signIn?: string;
    /** The last save found no connection; the browser saying so counts too. */
    offline?: boolean;
    canSave?: boolean;
    saving?: boolean;
    onsave?: () => void;
    /** Upload a picture to trace over; gives its option, or null when it failed. */
    onAddPicture?: (file: File) => Promise<UnderlayOption | null>;
    /** A line or area that was being drawn when the work was kept, to go on with. */
    shape?: UnfinishedShape | null;
    /** Called when the shape being drawn changes; null when there is none. */
    onShape?: (shape: UnfinishedShape | null) => void;
    /** The map as it is in the file: its ids are taken, also when the work here lost them. */
    stored?: SiteMap | null;
    /** How many points of the stored map are too far out to show; saving removes them. */
    tooFar?: number;
    /** The public page of the map. */
    viewHref?: string;
    /** Something to tell about work that was put back. */
    notice?: FrameMessage | null;
    /** What changed, stored with the next save. */
    note?: string;
    onNote?: (note: string) => void;
    /** The earlier versions of a saved map, for "More". */
    history?: Snippet;
    /** Replaces printing the sheet of the map. */
    onprint?: () => void;
    /** Replaces saving the sheet of the map as a picture. */
    onpicture?: () => void;
    /** The cross was pressed, after `onChange` had the last of what was typed. */
    onclosed?: () => void;
  } = $props();

  const coarse = () => !!window.matchMedia?.('(pointer: coarse)').matches;

  let root = $state<HTMLDivElement>();
  let view = $state<ReturnType<typeof SiteMapView>>();
  let frame = $state<ReturnType<typeof Frame>>();
  let menu = $state<{ x: number; y: number } | null>(null);
  let pointer = { x: 0, y: 0 };

  const field = (name: string) =>
    root?.querySelector<HTMLInputElement>(`[data-field="${name}"] input`);

  const env: Env = {
    coarse,
    pixel: () => view?.pixel() || 1,
    focus(name) {
      flushSync();
      const input = field(name);
      input?.focus({ preventScroll: true });
      // What is typed takes the place of what is there.
      input?.select();
    },
    zoom: (at, factor) => view?.zoomAbout(at, factor),
    show: (at) => view?.show(at),
    typing: (name) => !!document.activeElement && field(name) === document.activeElement,
    leave() {
      const active = document.activeElement;
      if (active instanceof HTMLElement && root?.contains(active) && inField(active)) active.blur();
    },
    type(name, text) {
      flushSync();
      const input = field(name);
      if (!input) return;
      input.focus({ preventScroll: true });
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    },
  };

  // The parent re-keys this component when it opens another map, so the initial value is all we
  // need here.
  // svelte-ignore state_referenced_locally
  const ed = new EditorState(normalizeSiteMap(value), env, (map) => onChange(map), {
    fresh,
    shape,
    stored,
  });
  ed.objectKind = knownKind(readRecent('objects')[0] ?? 'boat');

  const tool = $derived(toolOf(ed));
  const finishable = $derived(ed.draft.length >= (ed.tool === 'area' ? 3 : 2));

  /** Take another drawing of this map as one change, which Undo takes back. */
  export function replace(map: SiteMap) {
    ed.panel = null;
    ed.select();
    ed.commit(normalizeSiteMap(map));
    // A shape or picture in the making belongs to the drawing that goes; Undo has the shape.
    ed.draft = [];
    ed.picture = null;
  }

  /** `sent` is stored as `answer`: go on with the ids it has there. Gives `sent` with them. */
  export function accept(sent: SiteMap, answer: SiteMap): SiteMap {
    return ed.accept(sent, answer);
  }

  /** Make the line or area being drawn part of the map, when it has enough points. */
  export function finishShape() {
    ed.finishPicture();
    if (ed.draft.length && finishable) ed.finishShape();
  }

  // An unfinished line or area is work too: the page keeps it with the rest.
  // svelte-ignore state_referenced_locally
  let handed = !!shape;
  $effect(() => {
    const points = $state.snapshot(ed.draft);
    const next: UnfinishedShape | null = !points.length
      ? null
      : untrack(() => ed.tool) === 'area'
        ? { tool: 'area', kind: ed.areaKind, points }
        : { tool: 'line', kind: ed.lineKind, closed: ed.lineClosed, points };
    if (!next && !handed) return;
    handed = !!next;
    untrack(() => onShape?.(next));
  });

  // ── The picture that is traced ──

  let adding = $state(false);
  let shown = $state(true);
  const underlayHref = $derived(
    underlays.find((u) => u.ref === ed.map.underlay?.ref)?.href ?? null,
  );

  $effect(() => {
    const href = underlayHref;
    ed.pictureSize = null;
    if (!href || typeof Image === 'undefined') return;
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) return;
      ed.pictureSize = { w: img.naturalWidth, h: img.naturalHeight };
      untrack(() => placePicture(ed.pictureSize!));
    };
    img.src = href;
    return () => {
      img.onload = null;
    };
  });

  /** The picture just chosen, until its size is known. */
  let unplaced = '';

  /** A new picture opens in the middle of what is in view, as large as fits. */
  function placePicture(size: { w: number; h: number }) {
    const underlay = ed.map.underlay;
    if (!underlay || underlay.ref !== unplaced) return;
    unplaced = '';
    const seen = view?.visibleBounds();
    if (!seen) return;
    const w = seen.maxX - seen.minX;
    const h = seen.maxY - seen.minY;
    const scale = Math.min(w / size.w, h / size.h) * 0.9;
    const placed = {
      ...underlay,
      scale: Number(scale.toPrecision(4)),
      dx: Math.round((seen.minX + (w - size.w * scale) / 2) * 10) / 10,
      dy: Math.round((seen.minY + (h - size.h * scale) / 2) * 10) / 10,
    };
    ed.commit({ ...ed.map, underlay: placed }, 'picture');
  }

  function chooseUnderlay(ref: string) {
    ed.picture = null;
    if (!ref) {
      locator = null;
      if (ed.map.underlay) ed.commit({ ...ed.map, underlay: null });
      ed.panel = null;
      return;
    }
    const old = ed.map.underlay;
    if (!old) unplaced = ref;
    const chosen = {
      ref,
      scale: old?.scale ?? 0.1,
      dx: old?.dx ?? 0,
      dy: old?.dy ?? 0,
      rotation: old?.rotation ?? 0,
      opacity: old?.opacity ?? 0.5,
    };
    ed.commit({ ...ed.map, underlay: chosen }, 'picture');
    shown = true;
    startPicture(ed);
  }

  async function addPicture(file: File | undefined) {
    if (!file || !onAddPicture) return;
    adding = true;
    const picture = await onAddPicture(file);
    adding = false;
    if (picture) chooseUnderlay(picture.ref);
  }

  type Locator = {
    href: string;
    scale: number;
    dx: number;
    dy: number;
    rotation: number;
    width: number;
    height: number;
    zoom: number;
  };
  let locator = $state<Locator | null>(null);
  let locatorOpacity = $state(0.6);
  let locatorBusy = $state(false);
  let locatorError = $state('');
  let locatorAttribution = $state('');
  let locatorZoom = $state<number | null>(null);
  const locatorLayer = $derived(locator && shown ? { ...locator, opacity: locatorOpacity } : null);

  async function traceLocator() {
    const placed = locatorFrame(ed.map, locatorZoom === null ? {} : { zoom: locatorZoom });
    if (!placed) return;
    locatorBusy = true;
    locatorError = '';
    try {
      const style = root ? getComputedStyle(root) : null;
      const palette = style
        ? chartPalette((token) => style.getPropertyValue(token).trim())
        : undefined;
      const image = await renderLocator(placed, tiles, undefined, palette);
      locator = {
        href: image.href,
        ...placed.placement,
        width: placed.width,
        height: placed.height,
        zoom: placed.zoom,
      };
      locatorZoom = placed.zoom;
      shown = true;
      locatorAttribution = image.attribution.replace(/<[^>]*>/g, '').trim();
      ed.panel = null;
    } catch (err) {
      locatorError =
        err instanceof LocatorImageError ? err.message : 'The locator map could not be drawn';
    } finally {
      locatorBusy = false;
    }
  }

  const fade = $derived(ed.map.underlay?.opacity ?? locatorOpacity);

  function setFade(opacity: number) {
    if (ed.map.underlay) ed.fade(opacity);
    else locatorOpacity = opacity;
  }

  // ── What the drawing is given ──

  const corners = $derived.by(() => {
    const under = ed.map.underlay;
    const size = ed.pictureSize;
    if (!under || !size) return null;
    return [
      { x: 0, y: 0 },
      { x: size.w, y: 0 },
      { x: size.w, y: size.h },
      { x: 0, y: size.h },
    ].map((corner) => underlayPoint(under, corner));
  });

  const extras = $derived.by((): Extra[] => {
    const list: Extra[] = [];
    if (ed.picture) {
      if (corners) {
        list.push({ id: 'picture', points: corners, closed: true, drag: 'at-once', handles: [] });
        list.push({ id: 'turnpic', points: [corners[1]], drag: 'at-once' });
      }
      if (ed.picture.spots.length)
        list.push({ id: 'spots', points: ed.picture.spots, drag: 'never' });
      return list;
    }
    if (ed.ruler) return list;
    if (ed.draft.length) list.push({ id: 'draft', points: ed.draft, drag: 'never' });
    const handle = turnHandle(ed);
    if (handle && ed.tool !== 'line' && ed.tool !== 'area')
      list.push({ id: 'handle', points: [handle], drag: 'at-once' });
    const group = ed.several && ed.selection.length > 1 ? groupHandle(ed) : null;
    if (group) list.push({ id: 'group', points: [group.handle], drag: 'at-once' });
    return list;
  });

  /** A map too large to work on as a whole opens near its way in. */
  const opening = openingBox(
    ed.map,
    ed.map.nodes.find((n) => n.type === 'entrance')?.id ?? null,
    typeof window === 'undefined' ? 800 : window.innerWidth,
    typeof window === 'undefined' ? 600 : window.innerHeight - 170,
  );

  function onact(act: Act): boolean | void {
    if (act.type === 'hover') return;
    if (act.type === 'tap') ed.seal();
    const took = toolOf(ed).act(act, ed);
    if (act.type === 'menu') menu = pointer;
    return took;
  }

  const viewKeys = {
    zoomIn: () => view?.zoomIn(),
    zoomOut: () => view?.zoomOut(),
    fit: () => view?.fit(),
    turnBy: (degrees: number) => view?.turnBy(degrees),
    panBy: (dx: number, dy: number) => view?.panBy(dx, dy),
  };

  // ── Keys ──

  function oncommand(command: EditorCommand): boolean {
    if (command.type === 'escape' && view?.cancelDrag()) return true;
    if (command.type === 'go') {
      const hit = view?.nextThing(command.dx, command.dy);
      if (hit) ed.select(hit);
      return true;
    }
    return toolOf(ed).command(command, ed);
  }

  // ── Find ──

  const item = (n: MapNode): FindItem => {
    const object = isObjectNode(n);
    const kind = object
      ? objectLabel(n.object_kind)
      : (NODE_TYPES.find((t) => t.type === n.type)?.label ?? 'Station');
    return {
      id: `n:${n.id}`,
      name: n.label || kind,
      nameless: !n.label && n.type === 'station',
      about: [n.label ? kind : null, n.depth === null ? null : `${n.depth} m`]
        .filter(Boolean)
        .join(', '),
      words: object ? [...(OBJECT_KINDS.find((k) => k.kind === n.object_kind)?.terms ?? [])] : [],
    };
  };

  /** Stations from the entrance along the lines, then objects, then named shapes. */
  function findList(map: SiteMap): FindItem[] {
    const next = new SvelteMap<string, string[]>();
    for (const e of map.edges) {
      next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
      next.set(e.to, [...(next.get(e.to) ?? []), e.from]);
    }
    const starts = map.nodes
      .filter((n) => !isObjectNode(n))
      .sort((a, b) => Number(b.type === 'entrance') - Number(a.type === 'entrance'));
    const seen = new SvelteSet<string>();
    const order: MapNode[] = [];
    for (const start of starts) {
      const queue = [start.id];
      for (let i = 0; i < queue.length; i++) {
        const id = queue[i];
        if (seen.has(id)) continue;
        seen.add(id);
        const found = findNode(map, id);
        if (found && !isObjectNode(found)) order.push(found);
        queue.push(...(next.get(id) ?? []));
      }
    }
    const shapes = [
      ...map.lines
        .filter((l) => l.label)
        .map((l) => ({ id: `l:${l.id}`, name: l.label, about: 'Line' })),
      ...map.areas
        .filter((a) => a.label)
        .map((a) => ({ id: `a:${a.id}`, name: a.label, about: 'Area' })),
    ];
    return [...order.map(item), ...map.nodes.filter(isObjectNode).map(item), ...shapes];
  }
  const findItems = $derived(findList(ed.map));

  function goTo(found: FindItem) {
    const [kind, id] = [found.id[0], found.id.slice(2)];
    ed.setTool('select');
    ed.clearSelection();
    if (kind === 'n') {
      const node = findNode(ed.map, id)!;
      ed.select({ on: 'node', id });
      view?.focusOn(node, spanAround(ed.map.nodes, node));
      return;
    }
    const shapes = kind === 'l' ? ed.map.lines : ed.map.areas;
    const shape = shapes.find((s) => s.id === id);
    ed.select({ on: kind === 'l' ? 'line' : 'area', id });
    if (shape) view?.focusOn(shape.points[0], 40);
  }

  // ── What the frame shows ──

  const water = $derived(ed.map.kind === 'sitemap');
  const tools = $derived([
    { value: 'select', label: 'Select', icon: FRAME_ICONS.select },
    { value: 'station', label: water ? 'Point' : 'Station', icon: FRAME_ICONS.point },
    { value: 'line', label: 'Line', icon: FRAME_ICONS.line },
    { value: 'area', label: 'Area', icon: FRAME_ICONS.area },
    { value: 'object', label: 'Object', icon: FRAME_ICONS.object },
  ]);

  const ICONS: Record<string, string> = {
    duplicate: FRAME_ICONS.duplicate,
    delete: FRAME_ICONS.delete,
    details: FRAME_ICONS.details,
  };
  const actions = $derived<FrameAction[]>(
    tool.actions(ed).map((a) => ({
      id: a.id,
      label: a.label,
      main: a.main,
      off: a.off,
      icon: ICONS[a.id],
      onclick: a.run,
    })),
  );
  const hint = $derived(tool.hint(ed));

  let connected = $state(true);
  $effect(() => {
    const sync = () => (connected = navigator.onLine !== false);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  });

  const words = $derived.by(() => {
    if (signIn) return 'Log in again to save';
    if (canSave && !saving && (offline || !connected))
      return `No connection, kept on this ${coarse() ? 'phone' : 'Mac'}`;
    return status;
  });

  /** What went wrong on paper or in the picture, until the next try. */
  let paper = $state('');

  const sheet = () => ({ map: ed.map, title: ed.map.title || defaultTitle(ed.map.kind) });

  function print() {
    paper = '';
    ed.panel = null;
    try {
      printSheet(buildSheet(sheet()));
    } catch {
      paper = 'Could not make the sheet.';
    }
  }

  async function picture() {
    paper = '';
    ed.panel = null;
    try {
      await savePicture(buildSheet(sheet()), sheet().title);
    } catch {
      paper = 'Could not make the picture.';
    }
  }

  const told = $derived.by((): FrameMessage | null => {
    if (paper) return { text: paper, kind: 'alert' };
    if (message)
      return {
        text: message,
        kind: 'alert',
        actions: signIn ? [{ label: 'Log in again', href: signIn, newTab: true }] : undefined,
      };
    if (tooFar)
      return {
        text: `This map has ${farPointsText(tooFar)}. Saving removes them.`,
        kind: 'alert',
      };
    if (locatorError && ed.panel !== 'more') return { text: locatorError, kind: 'alert' };
    return notice;
  });

  const close = () => (ed.panel = null);
  const panel = $derived<FramePanel | null>(
    ed.panel === 'more'
      ? { title: 'More', content: more, onclose: close }
      : ed.panel === 'details'
        ? { title: 'Details', content: details, onclose: close }
        : ed.panel === 'picker'
          ? { title: 'Which object?', content: picker, head: onlyName, onclose: close }
          : null,
  );

  /** The picker was asked for by "Find": its field takes the keyboard. */
  let seeking = $state(false);
  $effect(() => {
    if (ed.panel !== 'picker') seeking = false;
  });

  function findSign() {
    seeking = true;
    ed.panel = 'picker';
    flushSync();
    root
      ?.querySelector<HTMLInputElement>('.picker input[type="search"]')
      ?.focus({ preventScroll: true });
  }

  function pickKind(kind: string) {
    const chosen = knownKind(kind);
    ed.objectKind = chosen;
    ed.panel = null;
    if (ed.node && isObjectNode(ed.node)) ed.patchNode({ type: 'object', object_kind: chosen });
    if (kind !== TEXT_KIND) rememberRecent('objects', kind);
  }

  const canStore = $derived(canSave && !saving && !(ed.draft.length && !finishable));

  function save() {
    // A field that hands on only when it is left does so now.
    const active = document.activeElement;
    if (active instanceof HTMLElement && inField(active)) {
      active.blur();
      active.focus();
    }
    if (!canStore) return;
    finishShape();
    onsave?.();
  }

  function clear() {
    ed.commit({ ...ed.map, nodes: [], edges: [], areas: [], lines: [] });
    ed.draft = [];
    ed.setTool('station');
    ed.clearSelection();
    ed.panel = null;
  }

  function toggleRuler() {
    const on = !ed.ruler;
    if (on) ed.clearSelection();
    ed.ruler = on;
    ed.rule = [];
  }
</script>

{#snippet layers(layer: Layer)}
  <Layers state={ed} {layer} />
{/snippet}

{#snippet hintLine()}
  {#if hint.strong}<strong>{`${hint.strong} `}</strong>{/if}{hint.text}
{/snippet}

{#snippet strip()}
  <Strip state={ed} onfind={findSign} />
{/snippet}

{#snippet details()}
  <Details state={ed} />
{/snippet}

{#snippet more()}
  <More
    state={ed}
    {underlays}
    {adding}
    onAdd={onAddPicture ? addPicture : undefined}
    choose={chooseUnderlay}
    locator={{
      offered: !!ed.map.origin,
      shown: !!locator,
      busy: locatorBusy,
      error: locatorError,
      attribution: locatorAttribution,
      zoom: locatorZoom,
      trace: traceLocator,
      setZoom: (zoom) => (locatorZoom = zoom),
    }}
    {history}
    {note}
    {onNote}
    {viewHref}
    onprint={onprint ?? print}
    onpicture={onpicture ?? picture}
    onkeys={() => {
      ed.panel = null;
      frame?.showKeys();
    }}
    onclear={clear}
  />
{/snippet}

{#snippet onlyName()}
  <button type="button" class="dl-chip" onclick={() => pickKind(TEXT_KIND)}>Only a name</button>
{/snippet}

{#snippet picker()}
  <div class="picker">
    <SignPicker
      of="objects"
      value={ed.node && isObjectNode(ed.node) ? knownKind(ed.node.object_kind) : ed.objectKind}
      findFirst={seeking || !coarse()}
      onpick={pickKind}
    />
  </div>
{/snippet}

{#snippet corner()}
  {#if !ed.picture && (ed.map.underlay || locator)}
    <div class="picture">
      <button type="button" class="dl-chip" aria-pressed={!shown} onclick={() => (shown = !shown)}>
        {shown ? 'Hide' : 'Show'}
      </button>
      <button type="button" class="dl-chip" onclick={() => chooseUnderlay('')}>Remove</button>
      {#if !ed.env.coarse()}<span aria-hidden="true">Fade</span>{/if}
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        aria-label="Fade the picture"
        value={fade}
        oninput={(e) => setFade(Number(e.currentTarget.value))}
      />
    </div>
  {/if}
{/snippet}

<div
  class="map-editor"
  bind:this={root}
  onpointerdowncapture={(e) => (pointer = { x: e.clientX, y: e.clientY })}
  oncontextmenucapture={(e) => (pointer = { x: e.clientX, y: e.clientY })}
  onfocusin={() => ed.seal()}
>
  {#if !expanded}
    <figure>
      <SiteMapView map={ed.map} zoomControls={false} />
    </figure>
    <button type="button" class="dl-btn dl-btn-solid draw" onclick={() => (expanded = true)}>
      Draw on the map
    </button>
  {/if}

  <Frame
    bind:this={frame}
    open={expanded}
    label="Map editor"
    status={words}
    viewHref={canSave ? undefined : viewHref}
    {tools}
    tool={ed.picture ? 'select' : ed.tool}
    ontool={(next) => {
      ed.ruler = false;
      ed.panel = null;
      ed.setTool(next as ToolName);
    }}
    more
    onmore={() => (ed.panel = ed.panel === 'more' ? null : 'more')}
    canUndo={ed.canUndo}
    canRedo={ed.canRedo}
    onundo={() => ed.undo()}
    onredo={() => ed.redo()}
    onclose={() => {
      env.leave();
      expanded = false;
      onclosed?.();
    }}
    canSave={canStore}
    onsave={save}
    find={{ items: findItems, onpick: goTo }}
    {actions}
    {menu}
    onmenuclose={() => (menu = null)}
    hint={hintLine}
    {strip}
    {corner}
    message={told}
    {panel}
    view={viewKeys}
    ruler={ed.ruler}
    onruler={toggleRuler}
    {oncommand}
  >
    <!-- A new one each time it opens, so the view starts where the work is. -->
    {#if expanded}
      <SiteMapView
        bind:this={view}
        map={ed.map}
        title={ed.map.title || defaultTitle(ed.map.kind)}
        editable
        steady
        fill
        {opening}
        selection={ed.selection}
        {underlayHref}
        showUnderlay={shown}
        underlaySize={ed.pictureSize}
        locator={locatorLayer}
        {onact}
        {extras}
        empty={tool.empty(ed)}
        join={tool.join(ed)}
        {layers}
        zoomControls={false}
      />
    {/if}
  </Frame>
</div>

<style>
  .map-editor {
    display: grid;
    gap: var(--dl-space-3);
    min-width: 0;
  }
  figure {
    min-width: 0;
    margin: 0;
  }
  .draw {
    justify-self: start;
  }
  .picker {
    padding-top: 2px;
  }
  .picker :global(.list) {
    max-height: none;
    overflow: visible;
  }
  .picture {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px;
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg-elevated);
  }
  :global(:is(.map-frame, #map-frame)) .picture input[type='range'] {
    width: 110px;
  }
</style>
