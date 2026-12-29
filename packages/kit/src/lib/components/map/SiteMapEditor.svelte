<script lang="ts" module>
  /** A picture the editor can trace over: a sketch, a reference map or an upload. */
  export type UnderlayOption = {
    ref: string;
    label: string;
    href: string;
    /** Visitors see the picture itself on the site page. */
    public?: boolean;
  };

  /** The `localStorage` key of the "Enable single-key shortcuts" switch. */
  export const SHORTCUTS_KEY = 'dl-map-editor-shortcuts';

  /** Whether single-key shortcuts are on (the default) for this browser. */
  export function readShortcutsSetting(): boolean {
    try {
      return localStorage.getItem(SHORTCUTS_KEY) !== 'off';
    } catch {
      return true;
    }
  }

  /** Remember the shortcuts switch; storage may be unavailable, the setting then lasts the page. */
  export function writeShortcutsSetting(on: boolean): void {
    try {
      localStorage.setItem(SHORTCUTS_KEY, on ? 'on' : 'off');
    } catch {
      // private mode or blocked storage
    }
  }
</script>

<script lang="ts">
  import SiteMapView from '#lib/components/dive/SiteMapView.svelte';
  import FindStation, { FIND_FROM, spanAround } from './FindStation.svelte';
  import EditorFrame, { FRAME_ICONS, PHONE_QUERY, type FrameTool } from './EditorFrame.svelte';
  import NumberField, { parseNumber } from './NumberField.svelte';
  import { knownKind } from '#lib/core/dive/objects.js';
  import SignPicker from './SignPicker.svelte';
  import Toolbar, { type ToolItem } from '#lib/components/ui/Toolbar.svelte';
  import Popover from '#lib/components/ui/Popover.svelte';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { edgeAt, guessDepth, splitEdge } from '#lib/core/dive/map-edit.js';
  import { behindDialog, editorCommand, inField } from '#lib/core/ui/editor-keys.js';
  import {
    locatorFrame,
    moveUnderlay,
    rescaleUnderlay,
    rotateUnderlay,
    underlayCentre,
  } from '#lib/core/map/trace.js';
  import { renderLocatorImage, LocatorImageError, type TileSource } from './locator-image';
  import { chartPalette } from '#lib/core/map/locator.js';
  import { noSteps, record, redoStep, undoStep } from '#lib/core/ui/steps.js';
  import { flushSync, tick, untrack } from 'svelte';
  import type { UnfinishedShape } from '#lib/core/admin/map-draft.js';
  import {
    addArea,
    isObjectNode,
    addLine,
    addNode,
    addSurveyShot,
    AREA_KINDS,
    defaultTitle,
    edgeStylesFor,
    findNode,
    LINE_KINDS,
    lineLength,
    MAP_KINDS,
    mapSummary,
    moveAreaPoint,
    moveLinePoint,
    moveNode,
    NODE_TYPES,
    nodeTypesFor,
    normalizeSiteMap,
    farPointCount,
    farPointsText,
    OBJECT_KINDS,
    removeArea,
    removeLine,
    removeNode,
    snap,
    toggleEdge,
    updateArea,
    updateEdge,
    updateLine,
    updateNode,
    type AreaKind,
    type LineKind,
    type MapArea,
    type MapEdge,
    type MapKind,
    type MapLine,
    type MapNode,
    type MapPoint,
    type NodeType,
    type ObjectKind,
    type SiteMap,
  } from '#lib/core/dive/sitemap.js';
  import { PHOTO_TYPES } from '../../core/admin/uploads.js';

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
    canSave = false,
    saving = false,
    onsave,
    onAddPicture,
    shape = null,
    onShape,
    tooFar = 0,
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
    /** On a phone: whether the editor fills the screen. */
    expanded?: boolean;
    /** For the bar over the full-screen drawing: whether the map is saved, and what went wrong. */
    status?: string;
    message?: string;
    /** Where to sign in again, when that is what went wrong. */
    signIn?: string;
    canSave?: boolean;
    saving?: boolean;
    onsave?: () => void;
    /** Upload a picture to trace over; gives its option, or null when it failed. */
    onAddPicture?: (file: File) => Promise<UnderlayOption | null>;
    /** A line or area that was being drawn when the work was kept, to go on with. */
    shape?: UnfinishedShape | null;
    /** Called when the shape being drawn changes; null when there is none. */
    onShape?: (shape: UnfinishedShape | null) => void;
    /** How many points of the stored map are too far out to show; saving removes them. */
    tooFar?: number;
  } = $props();

  const farWarning = $derived(
    tooFar ? `This map has ${farPointsText(tooFar)}. Saving removes them.` : '',
  );

  function isEmpty(m: SiteMap): boolean {
    return !m.nodes.length && !m.areas.length && !m.lines.length;
  }

  type Tool = 'add' | 'connect' | 'move' | 'area' | 'line' | 'object' | 'survey';

  // The parent re-keys this component when it opens another map, so the
  // initial value is all we need here.
  // svelte-ignore state_referenced_locally
  let map = $state.raw<SiteMap>(normalizeSiteMap(value));
  // Without anything to correct, the first tap should place something.
  // svelte-ignore state_referenced_locally
  let tool = $state<Tool>(shape?.tool ?? (fresh || isEmpty(map) ? 'add' : 'move'));
  let grid = $state(1);
  // svelte-ignore state_referenced_locally
  let selectedNode = $state<string | null>(
    tool === 'add' ? (map.nodes.findLast((n) => !isObjectNode(n))?.id ?? null) : null,
  );
  let selectedEdge = $state<{ from: string; to: string } | null>(null);
  let selectedArea = $state<string | null>(null);
  let selectedLine = $state<string | null>(null);
  let connectFrom = $state<string | null>(null);
  // svelte-ignore state_referenced_locally
  let draft = $state<MapPoint[]>(shape?.points ?? []);
  // svelte-ignore state_referenced_locally
  let draftKind = $state<AreaKind>(shape?.tool === 'area' ? shape.kind : 'outline');
  // svelte-ignore state_referenced_locally
  let lineKind = $state<LineKind>(shape?.tool === 'line' ? shape.kind : 'shoreline');
  // svelte-ignore state_referenced_locally
  let lineClosed = $state(shape?.tool === 'line' && shape.closed);
  let objectKind = $state<ObjectKind>('bus');
  let survey = $state({ distance: '', azimuth: '', depth: '' });
  let showUnderlay = $state(true);
  /** What a step takes back: the map, and the shape being drawn on it. */
  type Snapshot = {
    map: SiteMap;
    draft: MapPoint[];
    tool: Tool;
    node: string | null;
    edge: { from: string; to: string } | null;
    area: string | null;
    line: string | null;
  };
  let steps = $state.raw(noSteps<Snapshot>());
  let showJson = $state(false);
  let jsonText = $state('');
  let jsonError = $state('');

  let shortcutsOn = $state(readShortcutsSetting());
  let canvasFocus = $state(false);
  let helpOpen = $state(false);
  let sheetOpen = $state(true);
  let canvasEl = $state<HTMLDivElement>();

  let aligning = $state(false);
  let measure = $state<MapPoint[] | null>(null);
  let measureDistance = $state('');
  let underlaySize = $state<{ w: number; h: number } | null>(null);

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
  let locatorShown = $state(true);
  let locatorBusy = $state(false);
  let locatorError = $state('');
  let locatorAttribution = $state('');
  let locatorZoom = $state<number | null>(null);

  type Menu = { kind: 'node' | 'line' | 'area' | 'edge' | 'canvas'; x: number; y: number };
  let menu = $state<Menu | null>(null);
  let menuEl = $state<HTMLDivElement>();

  const node = $derived(selectedNode ? findNode(map, selectedNode) : undefined);
  const edge = $derived(
    selectedEdge
      ? map.edges.find(
          (e) =>
            (e.from === selectedEdge!.from && e.to === selectedEdge!.to) ||
            (e.from === selectedEdge!.to && e.to === selectedEdge!.from),
        )
      : undefined,
  );
  const area = $derived(selectedArea ? map.areas.find((a) => a.id === selectedArea) : undefined);
  const line = $derived(selectedLine ? map.lines.find((l) => l.id === selectedLine) : undefined);
  const selection = $derived({
    node: selectedNode ?? undefined,
    edge: selectedEdge ?? undefined,
    area: selectedArea ?? undefined,
    line: selectedLine ?? undefined,
  });
  const hasSelection = $derived(!!(selectedNode || selectedEdge || selectedArea || selectedLine));
  const nodeTypes = $derived.by(() => {
    const list = nodeTypesFor(map.kind);
    if (node && !list.some((t) => t.type === node.type)) {
      const extra = NODE_TYPES.find((t) => t.type === node.type);
      return extra ? [...list, extra] : list;
    }
    return list;
  });
  const underlayPicture = $derived(underlays.find((u) => u.ref === map.underlay?.ref));
  const underlayHref = $derived(underlayPicture?.href ?? null);
  const locatorLayer = $derived(
    locator && locatorShown ? { ...locator, opacity: locatorOpacity } : null,
  );

  $effect(() => {
    const href = underlayHref;
    underlaySize = null;
    if (!href || typeof Image === 'undefined') return;
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) return;
      underlaySize = { w: img.naturalWidth, h: img.naturalHeight };
      placePicture(underlaySize);
    };
    img.src = href;
    return () => {
      img.onload = null;
    };
  });

  const now = (): Snapshot => ({
    map,
    draft: [...draft],
    tool,
    node: selectedNode,
    edge: selectedEdge,
    area: selectedArea,
    line: selectedLine,
  });

  // An unfinished line or area is work too: the page keeps it with the rest.
  // svelte-ignore state_referenced_locally
  let handed = !!shape;
  $effect(() => {
    const points = $state.snapshot(draft);
    const next: UnfinishedShape | null = !points.length
      ? null
      : untrack(() => tool) === 'area'
        ? { tool: 'area', kind: draftKind, points }
        : { tool: 'line', kind: lineKind, closed: lineClosed, points };
    if (!next && !handed) return;
    handed = !!next;
    untrack(() => onShape?.(next));
  });

  /** Change the map as one undo step; changes with the same `tag` in a row are one step. */
  function commit(next: SiteMap, tag: string | null = null) {
    steps = record(steps, now(), tag);
    map = next;
    onChange(next);
  }

  /** Change the shape being drawn; each point is a step of its own. */
  function setDraft(next: MapPoint[]) {
    steps = record(steps, now());
    draft = next;
  }

  function restore(to: Snapshot) {
    map = to.map;
    draft = to.draft;
    if (draft.length) tool = to.tool;
    // What was selected comes back too: on a cave line the next station hangs on it.
    const shapes = tool === 'move';
    selectedNode = map.nodes.some((n) => n.id === to.node) ? to.node : null;
    selectedArea = shapes && map.areas.some((a) => a.id === to.area) ? to.area : null;
    selectedLine = shapes && map.lines.some((l) => l.id === to.line) ? to.line : null;
    selectedEdge = shapes ? to.edge : null;
    if (!edge) selectedEdge = null;
    connectFrom = null;
    onChange(map);
  }

  function undo() {
    const step = undoStep(steps, now());
    if (!step) return;
    steps = step.steps;
    restore(step.value);
  }

  function redo() {
    const step = redoStep(steps, now());
    if (!step) return;
    steps = step.steps;
    restore(step.value);
  }

  function clearSelection() {
    selectedNode = null;
    selectedEdge = null;
    selectedArea = null;
    selectedLine = null;
    connectFrom = null;
  }

  let phone = $state(false);
  $effect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(PHONE_QUERY);
    phone = query.matches;
    const sync = (e: MediaQueryListEvent) => (phone = e.matches);
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  });
  /** The editor fills the screen of a phone. */
  const full = $derived(phone && expanded);
  let moreOpen = $state(false);
  let view = $state<ReturnType<typeof SiteMapView>>();

  // What a tap may land on. While something is being placed the drawing lets every tap
  // through, so a point can go inside an area or on a shoreline.
  const picksNodes = $derived(!measure && ['add', 'connect', 'move', 'survey'].includes(tool));
  const picksShapes = $derived(!measure && tool === 'move');
  // On a phone a drag pans unless the tool is there to change things.
  const movesNodes = $derived(picksNodes && (!full || tool === 'move'));

  // ── Find a station on a large map ──

  function goTo(n: MapNode) {
    clearSelection();
    tool = 'move';
    selectedNode = n.id;
    view?.focusOn(n, spanAround(map.nodes, n));
  }

  // ── A picture from the phone to trace over ──

  let adding = $state(false);

  async function addPicture(file: File | undefined) {
    if (!file || !onAddPicture) return;
    adding = true;
    const picture = await onAddPicture(file);
    adding = false;
    if (!picture) return;
    chooseUnderlay(picture.ref);
    startAligning();
  }

  function startAligning() {
    aligning = true;
    measure = null;
    showUnderlay = true;
    moreOpen = false;
  }

  /** Whether the shape being drawn has enough points to be one. */
  const finishable = $derived(draft.length >= (tool === 'area' ? 3 : 2));

  /** Make the line or area being drawn part of the map, when it has enough points. */
  export function finishShape() {
    if (draft.length && finishable) finishDraft();
  }

  function setTool(next: string) {
    // Choosing another tool ends the shape being drawn: finished if it can be, and one step
    // for Undo either way.
    if (next !== tool && draft.length) {
      if (finishable) finishDraft();
      else setDraft([]);
    }
    tool = next as Tool;
    moreOpen = false;
    if (tool !== 'move') {
      selectedEdge = null;
      selectedArea = null;
      selectedLine = null;
    }
    if (tool !== 'connect') connectFrom = null;
    aligning = false;
    measure = null;
  }

  /** What the ring is around, for a point that can be named. */
  const ringed = $derived(
    node ? node.label || (node.type === 'entry' ? 'The entry' : 'The last one') : '',
  );

  /** A station without a depth between two that have one: shown as a guess, never stored. */
  const depthGuess = $derived.by(() => {
    const guess = node && node.depth === null ? guessDepth(map, node.id) : null;
    return guess === null ? '' : `about ${guess}`;
  });

  let depthField = $state<HTMLInputElement>();
  let typingDepth = false;
  let nameInput = $state<HTMLInputElement>();
  let typingName = false;

  function onCanvasClick(x: number, y: number) {
    if (menu) {
      // The tap that closes the menu does nothing else.
      menu = null;
      return;
    }
    if (measure) {
      if (measure.length < 2) measure = [...measure, { x, y }];
      else {
        // Both are there: this tap puts the nearer one right.
        const [a, b] = measure.map((p) => Math.hypot(p.x - x, p.y - y));
        measure = a < b ? [{ x, y }, measure[1]] : [measure[0], { x, y }];
      }
      if (measure.length === 2) {
        // At once: a phone opens its keyboard only while the tap is being handled.
        flushSync();
        document.getElementById(distanceId)?.focus();
      }
      return;
    }
    if (aligning) return;
    const sx = snap(x, grid);
    const sy = snap(y, grid);
    if (tool === 'area' || tool === 'line') {
      const first = draft[0];
      // A finger is wide: on a large map two metres would be two pixels.
      const near = Math.max(grid * 2, (phone ? 22 : 10) * (view?.pixel() ?? 0));
      if (first && draft.length >= 2 && Math.hypot(first.x - x, first.y - y) <= near) {
        finishDraft(true);
        return;
      }
      setDraft([...draft, { x: sx, y: sy }]);
      return;
    }
    selectedEdge = null;
    selectedArea = null;
    selectedLine = null;
    if (tool === 'add') {
      // A cave is laid station after station along its line; on open water points stand alone.
      const from = map.kind === 'stickmap' ? selectedNode : null;
      const hit = edgeAt(map, x, y, (phone ? 14 : 8) * (view?.pixel() ?? 0));
      const { map: next, id } = hit ? splitEdge(map, hit.edge, hit.at) : addNode(map, sx, sy, from);
      commit(next);
      selectedNode = id;
      if (typingDepth) {
        // Typing depths one after another: the keyboard stays for the next one.
        flushSync();
        depthField?.focus();
      }
    } else if (tool === 'object') {
      if (full && typingName) {
        // The tap after naming one is there to put the keyboard away.
        nameInput?.blur();
        return;
      }
      const { map: added, id } = addNode(map, sx, sy, null);
      commit(updateNode(added, id, { type: 'object', object_kind: objectKind }));
      selectedNode = id;
    } else {
      clearSelection();
    }
  }

  /** The picture just chosen, until its size is known. */
  let unplaced = '';

  /** A new picture opens in the middle of what is in view, as large as fits. */
  function placePicture(size: { w: number; h: number }) {
    if (!map.underlay || map.underlay.ref !== unplaced) return;
    unplaced = '';
    const seen = view?.visibleBounds();
    if (!seen) return;
    const w = seen.maxX - seen.minX;
    const h = seen.maxY - seen.minY;
    const scale = Math.min(w / size.w, h / size.h) * 0.9;
    patchUnderlay(
      {
        scale: Number(scale.toPrecision(4)),
        dx: Math.round((seen.minX + (w - size.w * scale) / 2) * 10) / 10,
        dy: Math.round((seen.minY + (h - size.h * scale) / 2) * 10) / 10,
      },
      'picture',
    );
  }

  /** Close the polygon or polyline being drawn; `closedByClick` when the first point was hit. */
  function finishDraft(closedByClick = false) {
    if (tool === 'area') {
      if (draft.length < 3) return;
      const { map: next, id } = addArea(map, draftKind, draft);
      commit(next);
      draft = [];
      clearSelection();
      selectedArea = id;
    } else {
      if (draft.length < 2) return;
      const closed = lineClosed || (closedByClick && draft.length >= 3);
      const { map: next, id } = addLine(map, lineKind, draft, closed);
      commit(next);
      draft = [];
      clearSelection();
      selectedLine = id;
    }
    tool = 'move';
  }

  function onNodeClick(id: string, shift: boolean) {
    if (tool === 'area' || tool === 'line') return;
    selectedEdge = null;
    selectedArea = null;
    selectedLine = null;
    if (tool === 'connect' || shift) {
      if (connectFrom && connectFrom !== id) {
        commit(toggleEdge(map, connectFrom, id));
        connectFrom = null;
        selectedNode = id;
      } else {
        connectFrom = id;
        selectedNode = id;
      }
      return;
    }
    selectedNode = id;
  }

  function onEdgeClick(e: MapEdge) {
    if (tool === 'area' || tool === 'line') return;
    clearSelection();
    selectedEdge = { from: e.from, to: e.to };
  }

  function onAreaClick(a: MapArea) {
    if (tool === 'area' || tool === 'line') return;
    clearSelection();
    selectedArea = a.id;
  }

  function onLineClick(l: MapLine) {
    if (tool === 'area' || tool === 'line') return;
    clearSelection();
    selectedLine = l.id;
  }

  let dragStart: SiteMap | null = null;

  /** Follow a drag live; on release, record one undo step from where it started. */
  function dragTo(next: SiteMap, done: boolean) {
    if (!dragStart) dragStart = map;
    if (done) {
      const start = dragStart;
      dragStart = null;
      steps = record(steps, { ...now(), map: start });
      map = next;
      onChange(next);
    } else {
      map = next;
    }
  }

  function onNodeMove(id: string, x: number, y: number, done: boolean) {
    dragTo(moveNode(map, id, snap(x, grid), snap(y, grid)), done);
    if (done) selectedNode = id;
  }

  function onLinePointMove(id: string, index: number, x: number, y: number, done: boolean) {
    dragTo(moveLinePoint(map, id, index, snap(x, grid), snap(y, grid)), done);
  }

  function onAreaPointMove(id: string, index: number, x: number, y: number, done: boolean) {
    dragTo(moveAreaPoint(map, id, index, snap(x, grid), snap(y, grid)), done);
  }

  function onUnderlayMove(dx: number, dy: number, done: boolean) {
    const start = dragStart ?? map;
    if (!start.underlay) return;
    dragTo({ ...map, underlay: moveUnderlay(start.underlay, dx, dy) }, done);
  }

  function onUnderlayRotate(rotation: number, done: boolean) {
    const start = dragStart ?? map;
    if (!start.underlay || !underlaySize) return;
    const pivot = underlayCentre(start.underlay, underlaySize);
    dragTo({ ...map, underlay: rotateUnderlay(start.underlay, Math.round(rotation), pivot) }, done);
  }

  function deleteSelection() {
    if (selectedNode) {
      const gone = selectedNode;
      const hung =
        map.edges.find((e) => e.to === gone)?.from ?? map.edges.find((e) => e.from === gone)?.to;
      commit(removeNode(map, gone));
      // Laying a line goes on from the station before.
      selectedNode = tool === 'add' ? (hung ?? null) : null;
    } else if (selectedEdge) {
      commit(toggleEdge(map, selectedEdge.from, selectedEdge.to));
      selectedEdge = null;
    } else if (selectedArea) {
      commit(removeArea(map, selectedArea));
      selectedArea = null;
    } else if (selectedLine) {
      commit(removeLine(map, selectedLine));
      selectedLine = null;
    }
  }

  function addShot() {
    if (!selectedNode) return;
    const distance = parseNumber(survey.distance);
    const azimuth = parseNumber(survey.azimuth);
    const depth = parseNumber(survey.depth);
    if (!distance || distance < 0 || azimuth === null || azimuth === undefined) return;
    if (depth === undefined) return;
    const { map: next, id } = addSurveyShot(map, selectedNode, distance, azimuth, depth);
    if (!id) return;
    commit(next);
    selectedNode = id;
    survey = { distance: '', azimuth: '', depth: survey.depth };
  }

  function patchNode(patch: Partial<(typeof map.nodes)[number]>, tag: string | null = null) {
    if (!selectedNode) return;
    commit(updateNode(map, selectedNode, patch), tag && `${tag}:${selectedNode}`);
  }

  function patchEdge(patch: Partial<MapEdge>, tag: string | null = null) {
    if (!selectedEdge) return;
    commit(
      updateEdge(map, selectedEdge.from, selectedEdge.to, patch),
      tag && `${tag}:${selectedEdge.from}|${selectedEdge.to}`,
    );
  }

  function patchArea(patch: Partial<MapArea>, tag: string | null = null) {
    if (!selectedArea) return;
    commit(updateArea(map, selectedArea, patch), tag && `${tag}:${selectedArea}`);
  }

  function patchLine(patch: Partial<MapLine>, tag: string | null = null) {
    if (!selectedLine) return;
    commit(updateLine(map, selectedLine, patch), tag && `${tag}:${selectedLine}`);
  }

  function patchUnderlay(
    patch: Partial<NonNullable<SiteMap['underlay']>>,
    tag: string | null = null,
  ) {
    if (!map.underlay) return;
    commit({ ...map, underlay: { ...map.underlay, ...patch } }, tag);
  }

  function chooseUnderlay(ref: string) {
    aligning = false;
    measure = null;
    if (!ref) {
      commit({ ...map, underlay: null });
      return;
    }
    if (!map.underlay) unplaced = ref;
    commit(
      {
        ...map,
        underlay: {
          ref,
          scale: map.underlay?.scale ?? 0.1,
          dx: map.underlay?.dx ?? 0,
          dy: map.underlay?.dy ?? 0,
          rotation: map.underlay?.rotation ?? 0,
          opacity: map.underlay?.opacity ?? 0.5,
        },
      },
      'picture',
    );
    showUnderlay = true;
  }

  const uid = $props.id();
  const distanceId = `dl-map-${uid}-distance`;

  function startMeasure() {
    aligning = false;
    moreOpen = false;
    measure = [];
    measureDistance = '';
    showUnderlay = true;
  }

  const measuredMetres = $derived(parseNumber(measureDistance) ?? NaN);

  const notNumber = (text: string) => parseNumber(text) === undefined || undefined;
  const notLength = (text: string) =>
    (!!text.trim() && !((parseNumber(text) ?? 0) > 0)) || undefined;

  function applyMeasure() {
    if (!map.underlay || !measure || measure.length < 2) return;
    const metres = measuredMetres;
    const next = rescaleUnderlay(map.underlay, measure[0], measure[1], metres);
    if (!next) return;
    const [first, second] = measure;
    const drawn = Math.hypot(second.x - first.x, second.y - first.y);
    commit({ ...map, underlay: next });
    measure = null;
    measureDistance = '';
    // To scale the picture may be many times larger: on the screen it stays as it was placed.
    flushSync();
    view?.zoomAround(first, drawn / metres);
  }

  async function traceLocator() {
    const frame = locatorFrame(map, locatorZoom === null ? {} : { zoom: locatorZoom });
    if (!frame) return;
    locatorBusy = true;
    locatorError = '';
    try {
      const style = canvasEl ? getComputedStyle(canvasEl) : null;
      const palette = style
        ? chartPalette((token) => style.getPropertyValue(token).trim())
        : undefined;
      const image = await renderLocator(frame, tiles, undefined, palette);
      locator = {
        href: image.href,
        ...frame.placement,
        width: frame.width,
        height: frame.height,
        zoom: frame.zoom,
      };
      locatorZoom = frame.zoom;
      locatorShown = true;
      locatorAttribution = image.attribution.replace(/<[^>]*>/g, '').trim();
    } catch (err) {
      locatorError =
        err instanceof LocatorImageError ? err.message : 'The locator map could not be drawn';
    } finally {
      locatorBusy = false;
    }
  }

  const TOOL_KEYS: Record<string, Tool> = {
    a: 'add',
    c: 'connect',
    m: 'move',
    r: 'area',
    l: 'line',
    o: 'object',
    s: 'survey',
  };

  function isField(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    return !!el && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(el.tagName);
  }

  /** Keys of both editors, from anywhere on the page while this one is open. */
  function onEditorKey(e: KeyboardEvent) {
    if ((phone && !expanded) || behindDialog(document)) return;
    const command = editorCommand(e);
    if (!command) return;
    if (command.type === 'save') save();
    else if (command.type === 'undo' && steps.past.length) undo();
    else if (command.type === 'redo' && steps.future.length) redo();
    else if (command.type === 'delete' && (measure?.length || draft.length || hasSelection))
      removeLast();
    else if (command.type === 'enter' && draft.length) finishDraft();
    else if (command.type !== 'escape' || !goBack()) return;
    e.preventDefault();
  }

  function removeLast() {
    if (measure?.length) measure = measure.slice(0, -1);
    else if (draft.length) setDraft(draft.slice(0, -1));
    else deleteSelection();
  }

  /** One level back; false when there is none here, so a popover or the frame takes the key. */
  function goBack(): boolean {
    if (helpOpen || (full && moreOpen)) return false;
    if (menu) menu = null;
    else if (measure) measure = null;
    else if (aligning) aligning = false;
    else if (draft.length) setDraft([]);
    else if (connectFrom) connectFrom = null;
    else if (hasSelection) clearSelection();
    else return false;
    return true;
  }

  function save() {
    // A field that hands on only when it is left does so now.
    const field = document.activeElement;
    if (field instanceof HTMLElement && inField(field)) {
      field.blur();
      field.focus();
    }
    if (!canSave || saving || (draft.length && !finishable)) return;
    finishShape();
    onsave?.();
  }

  /** Drawing keys, live only while the canvas has focus; letters only with the switch on. */
  function onCanvasKey(e: KeyboardEvent) {
    if (menu && e.key === 'Escape') {
      e.preventDefault();
      menu = null;
      canvasEl?.focus({ preventScroll: true });
      return;
    }
    if (isField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (!shortcutsOn || e.key.length !== 1) return;
    const key = e.key.toLowerCase();
    const next = TOOL_KEYS[key];
    if (next && tools.some((t) => t.tool === next && t.kinds.includes(map.kind))) {
      e.preventDefault();
      setTool(next);
    } else if (key === 'u') {
      e.preventDefault();
      showUnderlay = !showUnderlay;
    } else if (e.key === '?') {
      e.preventDefault();
      helpOpen = true;
    }
  }

  function onCanvasPointerDown() {
    typingDepth = !!depthField && document.activeElement === depthField;
    // Typing a number again after a tap on the map is another step for Undo.
    steps = { ...steps, tag: null };
    typingName = !!nameInput && document.activeElement === nameInput;
    if (full) return;
    if (canvasEl && !canvasEl.contains(document.activeElement))
      canvasEl.focus({ preventScroll: true });
  }

  function onCanvasFocusOut(e: FocusEvent) {
    if (!canvasEl?.contains(e.relatedTarget as Node | null)) canvasFocus = false;
  }

  function toggleShortcuts(on: boolean) {
    shortcutsOn = on;
    writeShortcutsSetting(on);
  }

  function onLongPress(
    target: { kind: Menu['kind']; id?: string },
    _at: MapPoint,
    client: { x: number; y: number },
  ) {
    if (target.kind !== 'canvas' && target.id) {
      clearSelection();
      if (target.kind === 'node') selectedNode = target.id;
      else if (target.kind === 'line') selectedLine = target.id;
      else if (target.kind === 'area') selectedArea = target.id;
      else {
        const [from, to] = target.id.split('|');
        selectedEdge = { from, to };
      }
    }
    const box = canvasEl?.getBoundingClientRect();
    menu = {
      kind: target.kind,
      x: Math.max(0, Math.min(client.x - (box?.left ?? 0), (box?.width ?? 0) - 170)),
      y: Math.max(0, Math.min(client.y - (box?.top ?? 0), (box?.height ?? 0) - 150)),
    };
    tick().then(() => menuEl?.querySelector<HTMLButtonElement>('button')?.focus());
  }

  /** Arrow keys, Home and End move between the long-press menu's items, wrapping around. */
  function onMenuKey(e: KeyboardEvent) {
    const items = [
      ...(menuEl?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []),
    ];
    if (!items.length) return;
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    if (e.key === 'ArrowDown') next = (at + 1) % items.length;
    else if (e.key === 'ArrowUp') next = (at - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    items[next].focus();
  }

  function menuAction(action: () => void) {
    action();
    menu = null;
    canvasEl?.focus({ preventScroll: true });
  }

  function openJson() {
    jsonText = JSON.stringify(map, null, 2);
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
      commit(normalizeSiteMap(typed));
      clearSelection();
      jsonError = '';
      showJson = false;
    } catch (err) {
      jsonError = err instanceof Error ? err.message : 'Invalid JSON';
    }
  }

  function clear() {
    commit({ ...map, nodes: [], edges: [], areas: [], lines: [] });
    draft = [];
    tool = 'add';
    clearSelection();
  }

  const tools: { tool: Tool; label: string; title: string; key: string; kinds: MapKind[] }[] = [
    {
      tool: 'add',
      label: 'Station',
      title: 'Click the canvas to add a station linked to the selected one',
      key: 'A',
      kinds: ['stickmap', 'sitemap'],
    },
    {
      tool: 'survey',
      label: 'Survey',
      title: 'Type distance, bearing and depth to place the next station from the selected one',
      key: 'S',
      kinds: ['stickmap'],
    },
    {
      tool: 'connect',
      label: 'Connect',
      title: 'Click two stations to add or remove the line between them',
      key: 'C',
      kinds: ['stickmap', 'sitemap'],
    },
    {
      tool: 'move',
      label: 'Select',
      title: 'Click things to edit them, drag them to move them',
      key: 'M',
      kinds: ['stickmap', 'sitemap'],
    },
    {
      tool: 'line',
      label: 'Line',
      title: 'Click points of a shoreline, depth contour or dive path; Enter to finish',
      key: 'L',
      kinds: ['stickmap', 'sitemap'],
    },
    {
      tool: 'area',
      label: 'Area',
      title:
        'Click corners of a shore, wreck or shallows; click the first point or press Enter to close',
      key: 'R',
      kinds: ['stickmap', 'sitemap'],
    },
    {
      tool: 'object',
      label: 'Object',
      title: 'Click to drop a bus, wipkip, platform or other object',
      key: 'O',
      kinds: ['sitemap', 'stickmap'],
    },
  ];

  const toolItems = $derived<ToolItem[]>(
    tools
      .filter((t) => t.kinds.includes(map.kind))
      .map((t) => ({
        value: t.tool,
        label: t.label,
        hint: t.title,
        shortcut: shortcutsOn ? t.key : undefined,
      })),
  );

  const frameTools = $derived<FrameTool[]>([
    { value: 'move', label: 'Select', icon: FRAME_ICONS.select },
    {
      value: 'add',
      label: map.kind === 'sitemap' ? 'Point' : 'Station',
      icon: FRAME_ICONS.point,
    },
    // On a cave map the line runs between stations; a loose line is under "More".
    map.kind === 'stickmap'
      ? { value: 'connect', label: 'Connect', icon: FRAME_ICONS.connect }
      : { value: 'line', label: 'Line', icon: FRAME_ICONS.line },
    { value: 'area', label: 'Area', icon: FRAME_ICONS.area },
    { value: 'object', label: 'Object', icon: FRAME_ICONS.object },
  ]);

  const SHORTCUTS: [string, string][] = [
    ['A S C M L R O', 'Station, Survey, Connect, Select, Line, Area, Object tool'],
    ['U', 'Show or hide the underlay'],
    ['?', 'This list'],
  ];
  const ALWAYS: [string, string][] = [
    ['Delete, Backspace', 'Remove the selection, or the last point of a shape'],
    ['Enter', 'Finish the line or area being drawn'],
    ['Escape', 'Cancel drawing, measuring or aligning; clear the selection'],
    ['Ctrl/⌘ S', 'Save'],
    ['Ctrl/⌘ Z', 'Undo'],
    ['Ctrl/⌘ Shift Z', 'Redo'],
    ['+ − [ ] 0, arrows', 'Zoom, rotate, reset and pan the view (map focused)'],
  ];
</script>

{#snippet meta()}
  <div class="meta">
    <label>
      Kind
      <select
        value={map.kind}
        onchange={(e) => commit({ ...map, kind: e.currentTarget.value as MapKind })}
      >
        {#each MAP_KINDS as k (k.kind)}<option value={k.kind}>{k.label}</option>{/each}
      </select>
    </label>
    <label class="grow">
      Title
      <input
        type="text"
        value={map.title}
        maxlength="120"
        placeholder={defaultTitle(map.kind)}
        onchange={(e) => commit({ ...map, title: e.currentTarget.value })}
      />
    </label>
  </div>
{/snippet}

{#snippet canvas()}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class={['canvas-focus', { focused: canvasFocus, full }]}
    bind:this={canvasEl}
    tabindex="0"
    role="group"
    aria-label="Drawing canvas"
    aria-describedby="{distanceId}-hint"
    onkeydown={onCanvasKey}
    onfocusin={() => (canvasFocus = true)}
    onfocusout={onCanvasFocusOut}
    onpointerdowncapture={onCanvasPointerDown}
    onmousedown={(e) => {
      // A tap on the drawing must not close the keyboard of a depth being typed.
      if (full) e.preventDefault();
    }}
  >
    <SiteMapView
      bind:this={view}
      {map}
      editable
      steady
      fill={full}
      {selection}
      draft={measure ?? draft}
      {underlayHref}
      {showUnderlay}
      placing={full && (tool === 'add' || tool === 'object')}
      locator={showUnderlay ? locatorLayer : null}
      alignUnderlay={aligning}
      {underlaySize}
      {onCanvasClick}
      onNodeClick={picksNodes ? onNodeClick : undefined}
      onEdgeClick={picksShapes ? onEdgeClick : undefined}
      onAreaClick={picksShapes ? onAreaClick : undefined}
      onLineClick={picksShapes ? onLineClick : undefined}
      onNodeMove={movesNodes ? onNodeMove : undefined}
      {onLinePointMove}
      {onAreaPointMove}
      {onUnderlayMove}
      {onUnderlayRotate}
      onLongPress={full ? undefined : onLongPress}
    />
    {#if menu}
      <div
        class="context-menu"
        role="menu"
        aria-label="Actions"
        bind:this={menuEl}
        tabindex="-1"
        onkeydown={onMenuKey}
        style:left="{menu.x}px"
        style:top="{menu.y}px"
      >
        {#if menu.kind !== 'canvas'}
          <button
            type="button"
            role="menuitem"
            onclick={() => menuAction(() => (sheetOpen = true))}
          >
            Edit details
          </button>
          <button type="button" role="menuitem" onclick={() => menuAction(deleteSelection)}>
            Delete
          </button>
        {:else}
          {#if draft.length}
            <button type="button" role="menuitem" onclick={() => menuAction(() => finishDraft())}>
              Finish shape
            </button>
          {/if}
          <button
            type="button"
            role="menuitem"
            disabled={!steps.past.length}
            onclick={() => menuAction(undo)}
          >
            Undo
          </button>
        {/if}
        <button type="button" role="menuitem" onclick={() => menuAction(() => {})}> Cancel </button>
      </div>
    {/if}
  </div>
{/snippet}

{#snippet details()}
  {#if tool === 'survey' && node}
    <h3>Shot from <span class="dl-num">{node.label || node.id}</span></h3>
    <div class="xy">
      <label>
        Distance (m)<input
          type="text"
          inputmode="decimal"
          aria-invalid={notNumber(survey.distance)}
          bind:value={survey.distance}
        />
      </label>
      <label>
        Bearing (°)<input
          type="text"
          inputmode="decimal"
          aria-invalid={notNumber(survey.azimuth)}
          bind:value={survey.azimuth}
        />
      </label>
    </div>
    <label>
      Depth at new station (m)<input
        type="text"
        inputmode="decimal"
        aria-invalid={notNumber(survey.depth)}
        bind:value={survey.depth}
      />
    </label>
    <button type="button" class="dl-btn dl-btn-solid dl-btn-sm" onclick={addShot}>
      Add station
    </button>
    <p class="muted">
      Compass bearings are true to the drawing's north ({map.north}°). Each shot becomes a station
      and a surveyed line with its distance and azimuth stored.
    </p>
  {:else if node}
    <h3>
      {node.type === 'object' ? 'Object' : 'Station'} <span class="dl-num">{node.id}</span>
    </h3>
    <label>
      Type
      <select
        value={node.type}
        onchange={(e) => patchNode({ type: e.currentTarget.value as NodeType })}
      >
        {#each nodeTypes as t (t.type)}
          <option value={t.type} title={t.hint}>{t.label}</option>
        {/each}
      </select>
    </label>
    {#if node.type === 'object'}
      <div class="field">
        <span>Object</span>
        <SignPicker
          of="objects"
          value={knownKind(node.object_kind)}
          onpick={(kind) => patchNode({ object_kind: kind })}
        />
      </div>
      <label class="row">
        Colour
        <input
          type="color"
          value={node.color ?? '#94a3b8'}
          oninput={(e) => patchNode({ color: e.currentTarget.value }, 'color')}
        />
        {#if node.color}
          <button
            type="button"
            class="dl-btn dl-btn-ghost dl-btn-sm"
            onclick={() => patchNode({ color: null })}
          >
            default
          </button>
        {/if}
      </label>
    {/if}
    <label>
      Name
      <input
        type="text"
        value={node.label}
        maxlength="80"
        onchange={(e) => patchNode({ label: e.currentTarget.value })}
      />
    </label>
    <NumberField
      plain
      label="Depth (m)"
      of={node.id}
      value={node.depth}
      placeholder={depthGuess}
      oninput={(depth) => patchNode({ depth }, 'depth')}
    />
    <div class="xy">
      <NumberField
        plain
        label="East (m)"
        of={node.id}
        value={node.x}
        required
        oninput={(x) => patchNode({ x: x! }, 'x')}
      />
      <NumberField
        plain
        label="South (m)"
        of={node.id}
        value={node.y}
        required
        oninput={(y) => patchNode({ y: y! }, 'y')}
      />
    </div>
    {#if map.kind === 'stickmap'}
      <div class="xy">
        <NumberField
          plain
          label="Left (m)"
          of={node.id}
          value={node.left}
          placeholder="passage"
          oninput={(left) => patchNode({ left }, 'left')}
        />
        <NumberField
          plain
          label="Right (m)"
          of={node.id}
          value={node.right}
          placeholder="width"
          oninput={(right) => patchNode({ right }, 'right')}
        />
      </div>
    {/if}
  {:else if edge}
    <h3>Line <span class="dl-num">{edge.from} → {edge.to}</span></h3>
    <div class="xy">
      <NumberField
        plain
        label="Distance (m)"
        of="{edge.from}|{edge.to}"
        value={edge.distance}
        placeholder="drawn length"
        oninput={(distance) => patchEdge({ distance }, 'distance')}
      />
      <NumberField
        plain
        label="Azimuth (°)"
        of="{edge.from}|{edge.to}"
        value={edge.azimuth}
        oninput={(azimuth) => patchEdge({ azimuth }, 'azimuth')}
      />
    </div>
    <label>
      Style
      <select
        value={edge.style}
        onchange={(e) => patchEdge({ style: e.currentTarget.value as MapEdge['style'] })}
      >
        {#each edgeStylesFor(map.kind) as s (s.style)}<option value={s.style}>
            {s.label}
          </option>{/each}
      </select>
    </label>
    <label>
      Note
      <input
        type="text"
        value={edge.note}
        maxlength="120"
        placeholder="e.g. silty, low, arrows point out"
        onchange={(e) => patchEdge({ note: e.currentTarget.value })}
      />
    </label>
  {:else if line}
    <h3>
      {LINE_KINDS.find((k) => k.kind === line.kind)?.label}
      <span class="dl-num">{line.id}</span>
    </h3>
    <label>
      Kind
      <select
        value={line.kind}
        onchange={(e) => patchLine({ kind: e.currentTarget.value as LineKind })}
      >
        {#each LINE_KINDS as l (l.kind)}<option value={l.kind}>{l.label}</option>{/each}
      </select>
    </label>
    <label>
      Name
      <input
        type="text"
        value={line.label}
        maxlength="80"
        placeholder={line.kind === 'path' ? 'e.g. the classic loop' : ''}
        onchange={(e) => patchLine({ label: e.currentTarget.value })}
      />
    </label>
    <NumberField
      plain
      label="Depth (m)"
      of={line.id}
      value={line.depth}
      placeholder={line.kind === 'depth' ? 'depth of this contour' : 'optional'}
      oninput={(depth) => patchLine({ depth }, 'depth')}
    />
    <label class="row">
      <input
        type="checkbox"
        checked={line.closed}
        onchange={(e) => patchLine({ closed: e.currentTarget.checked })}
      /> closed loop
    </label>
    <p class="muted">
      {line.points.length} points · {Math.round(lineLength(line))} m. Drag the handles to reshape.
    </p>
  {:else if area}
    <h3>Area <span class="dl-num">{area.id}</span></h3>
    <label>
      Kind
      <select
        value={area.kind}
        onchange={(e) => patchArea({ kind: e.currentTarget.value as AreaKind })}
      >
        {#each AREA_KINDS as a (a.kind)}<option value={a.kind}>{a.label}</option>{/each}
      </select>
    </label>
    <label>
      Name
      <input
        type="text"
        value={area.label}
        maxlength="80"
        onchange={(e) => patchArea({ label: e.currentTarget.value })}
      />
    </label>
    <NumberField
      plain
      label="Depth (m)"
      of={area.id}
      value={area.depth}
      placeholder={area.kind === 'depth' ? 'shallow edge of the band' : 'optional'}
      oninput={(depth) => patchArea({ depth }, 'depth')}
    />
    <p class="muted">{area.points.length} corners. Drag the corners to reshape.</p>
  {:else if !full}
    <h3>{map.title || defaultTitle(map.kind)}</h3>
    <p class="muted">{mapSummary(map)}</p>
    <p class="muted">
      Select a station, a line, a contour or an area to edit it. Coordinates are metres in plan
      view; the compass follows the north bearing below.
    </p>
  {/if}

  <details class="section" open={!node && !edge && !line && !area}>
    <summary>Map</summary>
    <NumberField
      plain
      label="North (°)"
      of="north"
      value={map.north}
      required
      oninput={(north) => commit({ ...map, north: north! }, 'north')}
    />
    {#if !full}
      <div class="xy">
        <NumberField
          plain
          label="Origin lat"
          of="origin-lat"
          value={map.origin?.lat ?? null}
          lazy
          placeholder="of (0, 0)"
          oninput={(lat) =>
            commit({ ...map, origin: lat === null ? null : { lat, lon: map.origin?.lon ?? 0 } })}
        />
        <NumberField
          plain
          label="Origin lon"
          of="origin-lon"
          value={map.origin?.lon ?? null}
          lazy
          oninput={(lon) =>
            commit({ ...map, origin: lon === null ? null : { lat: map.origin?.lat ?? 0, lon } })}
        />
      </div>
    {/if}
    <label>
      Notes
      <textarea
        rows="3"
        value={map.notes}
        maxlength="2000"
        onchange={(e) => commit({ ...map, notes: e.currentTarget.value })}></textarea>
    </label>
  </details>

  {#if map.origin || underlays.length}
    <details class="section" open={!!map.underlay || !!locator}>
      <summary>Trace over</summary>
      {#if map.origin}
        <div class="trace-block">
          <div class="trace-actions">
            <button
              type="button"
              class="dl-btn dl-btn-ghost dl-btn-sm"
              aria-busy={locatorBusy}
              disabled={locatorBusy}
              onclick={traceLocator}
            >
              {locatorBusy
                ? 'Drawing the locator map…'
                : locator
                  ? 'Re-render the locator map'
                  : 'Trace over the locator map'}
            </button>
            {#if locator}
              <label class="inline">
                <input type="checkbox" bind:checked={locatorShown} /> show
              </label>
            {/if}
          </div>
          <div class="xy">
            <NumberField
              plain
              label="Detail (zoom)"
              of="zoom"
              value={locatorZoom}
              placeholder="auto"
              oninput={(zoom) => (locatorZoom = zoom === null ? null : Math.round(zoom))}
            />
            {#if locator}
              <label>
                Opacity<input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  bind:value={locatorOpacity}
                />
              </label>
            {/if}
          </div>
          {#if locatorError}<p class="error" role="alert">{locatorError}</p>{/if}
          <p class="muted">
            The basemap is drawn at the map's origin, north-up and to scale, so it needs no
            aligning. It stays in this browser and is never saved.
          </p>
          {#if locatorAttribution}<p class="muted">Basemap {locatorAttribution}</p>{/if}
        </div>
      {/if}
      {#if underlays.length}
        <label>
          Underlay
          <select
            value={map.underlay?.ref ?? ''}
            onchange={(e) => chooseUnderlay(e.currentTarget.value)}
          >
            <option value="">— none —</option>
            {#each underlays as u (u.ref)}<option value={u.ref}>{u.label}</option>{/each}
          </select>
        </label>
      {/if}
      {#if map.underlay && underlayHref}
        <div class="trace-actions">
          <button
            type="button"
            class={['dl-btn dl-btn-sm', { 'dl-btn-solid': aligning, 'dl-btn-ghost': !aligning }]}
            aria-pressed={aligning}
            onclick={() => {
              aligning = !aligning;
              measure = null;
              showUnderlay = true;
            }}
          >
            Drag to align
          </button>
          <button
            type="button"
            class={['dl-btn dl-btn-sm', { 'dl-btn-solid': !!measure, 'dl-btn-ghost': !measure }]}
            aria-pressed={!!measure}
            onclick={() => (measure ? (measure = null) : startMeasure())}
          >
            Scale by two points
          </button>
        </div>
        {#if measure}
          <div class="measure">
            <label for={distanceId}>Distance between the points (m)</label>
            <div class="measure-row">
              <input
                id={distanceId}
                type="text"
                inputmode="decimal"
                aria-invalid={notLength(measureDistance)}
                bind:value={measureDistance}
                disabled={measure.length < 2}
                onkeydown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    applyMeasure();
                  }
                }}
              />
              <button
                type="button"
                class="dl-btn dl-btn-solid dl-btn-sm"
                disabled={measure.length < 2 || !(measuredMetres > 0)}
                onclick={applyMeasure}
              >
                Apply scale
              </button>
            </div>
            <p class="muted">
              {measure.length < 2
                ? `Click ${2 - measure.length} more point${measure.length === 1 ? '' : 's'} on the canvas.`
                : 'The first point stays put; the underlay grows or shrinks around it.'}
            </p>
          </div>
        {/if}
      {/if}
      {#if map.underlay}
        <div class="xy">
          <NumberField
            plain
            label="Scale (m/px)"
            of="underlay"
            value={map.underlay.scale}
            required
            positive
            oninput={(scale) => patchUnderlay({ scale: scale! }, 'scale')}
          />
          <NumberField
            plain
            label="Rotation (°)"
            of="underlay"
            value={map.underlay.rotation}
            required
            oninput={(rotation) => patchUnderlay({ rotation: rotation! }, 'rotation')}
          />
        </div>
        <div class="xy">
          <NumberField
            plain
            label="Shift east (m)"
            of="underlay"
            value={map.underlay.dx}
            required
            oninput={(dx) => patchUnderlay({ dx: dx! }, 'dx')}
          />
          <NumberField
            plain
            label="Shift south (m)"
            of="underlay"
            value={map.underlay.dy}
            required
            oninput={(dy) => patchUnderlay({ dy: dy! }, 'dy')}
          />
        </div>
        <label>
          Opacity<input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={map.underlay.opacity}
            oninput={(e) => patchUnderlay({ opacity: Number(e.currentTarget.value) }, 'opacity')}
          />
        </label>
        <p class="muted">
          The underlay is a tracing aid only — it is never part of the published drawing.
        </p>
        {#if underlayPicture?.public}
          <p class="error" role="note">
            Visitors can see this picture on the site page. If it is not yours to publish, untick
            “public” in the Photos tab.
          </p>
        {/if}
      {/if}
    </details>
  {/if}
{/snippet}

{#snippet json()}
  {#if showJson}
    <div class="json">
      <textarea rows="10" aria-label="The map as JSON" bind:value={jsonText} spellcheck="false"
      ></textarea>
      {#if jsonError}<p class="error" role="alert">{jsonError}</p>{/if}
      <div class="json-actions">
        <button type="button" class="dl-btn dl-btn-solid dl-btn-sm" onclick={applyJson}>
          Apply JSON
        </button>
        <button
          type="button"
          class="dl-btn dl-btn-ghost dl-btn-sm"
          onclick={() => (showJson = false)}
        >
          Close
        </button>
        <span class="muted">Paste a map exported from survey software, or copy this one out.</span>
      </div>
    </div>
  {/if}
{/snippet}

{#snippet nameField(value: string, onname: (label: string) => void, label = 'Name')}
  <label class="name">
    <span>{label}</span>
    <input
      type="text"
      {value}
      bind:this={nameInput}
      maxlength="80"
      placeholder="optional"
      autocomplete="off"
      enterkeyhint="done"
      oninput={(e) => onname(e.currentTarget.value)}
      onkeydown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  </label>
{/snippet}

{#snippet deleteButton(what: string)}
  <button type="button" class="chip" aria-label="Delete {what}" onclick={deleteSelection}>
    Delete
  </button>
{/snippet}

{#snippet strip()}
  {#if measure}
    {#if measure.length === 2}
      <label class="name">
        <span>Distance (m)</span>
        <input
          id={distanceId}
          type="text"
          inputmode="decimal"
          autocomplete="off"
          enterkeyhint="done"
          aria-invalid={notLength(measureDistance)}
          bind:value={measureDistance}
          onkeydown={(e) => {
            if (e.key === 'Enter') applyMeasure();
          }}
        />
      </label>
      <button
        type="button"
        class="chip main"
        disabled={!(measuredMetres > 0)}
        onclick={applyMeasure}
      >
        Set scale
      </button>
    {/if}
    <button type="button" class="chip" onclick={() => (measure = null)}>Cancel</button>
  {:else if aligning}
    <button type="button" class="chip main" onclick={startMeasure}>Set the scale</button>
    <button type="button" class="chip" onclick={() => (aligning = false)}>Done</button>
  {:else if tool === 'line' || tool === 'area'}
    <label class="name">
      <span>{tool === 'line' ? 'Kind of line' : 'Kind of area'}</span>
      {#if tool === 'line'}
        <select bind:value={lineKind}>
          {#each LINE_KINDS as l (l.kind)}<option value={l.kind}>{l.label}</option>{/each}
        </select>
      {:else}
        <select bind:value={draftKind}>
          {#each AREA_KINDS as a (a.kind)}<option value={a.kind}>{a.label}</option>{/each}
        </select>
      {/if}
    </label>
    <button
      type="button"
      class="chip main"
      disabled={draft.length < (tool === 'area' ? 3 : 2)}
      onclick={() => finishDraft()}
    >
      Finish
    </button>
  {:else if tool === 'survey' && node}
    <label class="name">
      <span>Distance (m)</span>
      <input
        type="text"
        inputmode="decimal"
        aria-invalid={notNumber(survey.distance)}
        bind:value={survey.distance}
      />
    </label>
    <label class="name">
      <span>Bearing (°)</span>
      <input
        type="text"
        inputmode="decimal"
        aria-invalid={notNumber(survey.azimuth)}
        bind:value={survey.azimuth}
      />
    </label>
    <label class="name">
      <span>Depth (m)</span>
      <input
        type="text"
        inputmode="decimal"
        aria-invalid={notNumber(survey.depth)}
        bind:value={survey.depth}
      />
    </label>
    <button type="button" class="chip main" onclick={addShot}>Add</button>
  {:else if node}
    {#if isObjectNode(node)}
      {@render nameField(node.label, (label) => patchNode({ label }, 'label'))}
      <label class="name">
        <span>Kind</span>
        <select
          value={knownKind(node.object_kind)}
          onchange={(e) => {
            objectKind = e.currentTarget.value as ObjectKind;
            patchNode({ type: 'object', object_kind: objectKind });
          }}
        >
          {#each OBJECT_KINDS as o (o.kind)}<option value={o.kind}>{o.label}</option>{/each}
        </select>
      </label>
    {:else}
      <NumberField
        label="Depth (m)"
        of={node.id}
        value={node.depth}
        placeholder={depthGuess}
        bind:element={depthField}
        oninput={(depth) => patchNode({ depth }, 'depth')}
      />
      {@render nameField(node.label, (label) => patchNode({ label }, 'label'))}
    {/if}
    {@render deleteButton(node.label || node.id)}
  {:else if tool === 'object'}
    <label class="name">
      <span>Kind of object</span>
      <select bind:value={objectKind}>
        {#each OBJECT_KINDS as o (o.kind)}<option value={o.kind}>{o.label}</option>{/each}
      </select>
    </label>
  {:else if edge}
    <NumberField
      label="Length (m)"
      of="{edge.from}|{edge.to}"
      value={edge.distance}
      placeholder="drawn"
      oninput={(distance) => patchEdge({ distance }, 'distance')}
    />
    <label class="name">
      <span>Style</span>
      <select
        value={edge.style}
        onchange={(e) => patchEdge({ style: e.currentTarget.value as MapEdge['style'] })}
      >
        {#each edgeStylesFor(map.kind) as s (s.style)}
          <option value={s.style}>{s.label}</option>
        {/each}
      </select>
    </label>
    {@render deleteButton('line')}
  {:else if line}
    <NumberField
      label="Depth (m)"
      of={line.id}
      value={line.depth}
      oninput={(depth) => patchLine({ depth }, 'depth')}
    />
    {@render nameField(line.label, (label) => patchLine({ label }, 'label'))}
    {@render deleteButton('line')}
  {:else if area}
    <NumberField
      label="Depth (m)"
      of={area.id}
      value={area.depth}
      oninput={(depth) => patchArea({ depth }, 'depth')}
    />
    {@render nameField(area.label, (label) => patchArea({ label }, 'label'))}
    {@render deleteButton('area')}
  {:else if map.nodes.length > FIND_FROM}
    <FindStation nodes={map.nodes} onfind={goTo} />
  {/if}
{/snippet}

{#snippet phoneHint()}
  {#if measure}
    {measure.length < 2
      ? `Tap ${measure.length ? 'the second' : 'the first'} of two spots you know the distance between.`
      : 'How far apart are they in reality? Tap beside a spot to move it.'}
  {:else if aligning}
    Drag the picture into place; the round handle turns it. Then set the scale.
  {:else if tool === 'area' || tool === 'line'}
    {draft.length
      ? finishable
        ? `${draft.length} points. Tap the next, or Finish.`
        : `${draft.length} ${draft.length === 1 ? 'point' : 'points'}. Tap the next.`
      : tool === 'area'
        ? 'Tap the corners of the area.'
        : 'Tap along the line.'}
  {:else if tool === 'survey'}
    {node
      ? `From ${node.label || node.id}: type distance and bearing, then Add.`
      : 'Tap the station to measure from.'}
  {:else if tool === 'object' && node}
    {node.label ? `${node.label} is on the map. Tap` : 'Placed. Give it a name, or tap'} where the next
    one is.
  {:else if tool === 'object'}
    Tap where the {OBJECT_KINDS.find((o) => o.kind === objectKind)?.label.toLowerCase()} is.
  {:else if tool === 'connect'}
    {connectFrom
      ? 'Tap the other station. A line that is there goes.'
      : 'Tap the first of two stations.'}
  {:else if tool === 'add'}
    {#if !map.nodes.some((n) => !isObjectNode(n))}
      Tap where the {map.kind === 'sitemap' ? 'entry' : 'entrance'} is.
    {:else if map.kind === 'sitemap'}
      {ringed ? `${ringed} is ringed. ` : ''}Tap where the next point is, or tap a point to change
      it.
    {:else if node && !isObjectNode(node)}
      Tap the next point after {node.label || 'the ringed one'}. To branch, tap another station
      first.
    {:else}
      Tap to place a point, or tap a station to go on from it.
    {/if}
  {:else if node}
    Drag it to move it.
  {:else if edge || line || area}
    {edge ? 'The line between two stations.' : 'Drag its points to change the shape.'}
  {:else if isEmpty(map)}
    Nothing here yet. Pick a tool below to begin.
  {:else}
    Tap something to change or move it.
  {/if}
{/snippet}

{#snippet more()}
  <div class="editor in-sheet">
    <div class="more-actions">
      {#if onAddPicture}
        <label class={['chip', { busy: adding }]}>
          {adding ? 'Uploading…' : 'Trace over a picture'}
          <input
            type="file"
            accept={PHOTO_TYPES}
            class="dl-visually-hidden"
            disabled={adding}
            onchange={(e) => {
              void addPicture(e.currentTarget.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
        </label>
      {/if}
      {#if map.underlay && underlayHref}
        <button type="button" class="chip" onclick={startAligning}>Move the picture</button>
      {/if}
      {#if map.kind === 'stickmap'}
        <button type="button" class="chip" onclick={() => setTool('survey')}>
          Survey by numbers
        </button>
        <button type="button" class="chip" onclick={() => setTool('line')}>
          Draw a shore or contour
        </button>
      {:else}
        <button type="button" class="chip" onclick={() => setTool('connect')}>
          Connect points
        </button>
      {/if}
    </div>
    <label>
      Snap to
      <select bind:value={grid}>
        <option value={0.5}>0.5 m</option>
        <option value={1}>1 m</option>
        <option value={5}>5 m</option>
      </select>
    </label>
    {@render meta()}
    {@render details()}
    <button type="button" class="chip" onclick={clear}>Remove everything</button>
  </div>
{/snippet}

<svelte:window onkeydown={onEditorKey} />

{#if farWarning}<p class="error" role="alert">{farWarning}</p>{/if}

{#if phone}
  <div class="phone">
    {#if !expanded}
      <SiteMapView {map} title={map.title || defaultTitle(map.kind)} zoomControls={false} />
      <button
        type="button"
        class="dl-btn dl-btn-solid"
        aria-haspopup="dialog"
        onclick={() => (expanded = true)}
      >
        Draw on the map
      </button>
    {/if}
    <EditorFrame
      open={expanded}
      label="Map editor"
      {status}
      message={message || farWarning}
      {signIn}
      tools={frameTools}
      tool={aligning || measure ? '' : tool}
      ontool={setTool}
      canUndo={steps.past.length > 0}
      canRedo={steps.future.length > 0}
      onundo={undo}
      onredo={redo}
      closeLabel="Close the drawing"
      onclose={() => (expanded = false)}
      saveLabel={saving ? 'Saving…' : 'Save'}
      canSave={canSave && !saving && (!draft.length || finishable)}
      onsave={() => {
        finishShape();
        onsave?.();
      }}
      bind:sheetOpen={moreOpen}
      sheetLabel="More"
      hint={phoneHint}
      {strip}
      sheet={more}
    >
      {@render canvas()}
    </EditorFrame>
  </div>
{:else}
  <div class="editor">
    {@render meta()}
    <div class="toolbar">
      <Toolbar
        items={toolItems}
        value={tool}
        label="Drawing tool"
        showShortcuts={shortcutsOn}
        class="tools"
        onchange={setTool}
      />
      {#if tool === 'area'}
        <label class="inline">
          as
          <select bind:value={draftKind}>
            {#each AREA_KINDS as a (a.kind)}<option value={a.kind}>{a.label}</option>{/each}
          </select>
        </label>
      {:else if tool === 'line'}
        <label class="inline">
          as
          <select bind:value={lineKind}>
            {#each LINE_KINDS as l (l.kind)}<option value={l.kind}>{l.label}</option>{/each}
          </select>
        </label>
        <label class="inline"><input type="checkbox" bind:checked={lineClosed} /> closed</label>
      {/if}
      <label class="inline">
        Snap
        <select bind:value={grid}>
          <option value={0.5}>0.5 m</option>
          <option value={1}>1 m</option>
          <option value={5}>5 m</option>
        </select>
      </label>
      {#if map.underlay || locator}
        <label class="inline">
          <input type="checkbox" bind:checked={showUnderlay} /> underlay{#if shortcutsOn}
            <kbd>U</kbd>{/if}
        </label>
      {/if}
      <span class="spacer"></span>
      <span class="tool-actions">
        <button
          type="button"
          class="dl-btn dl-btn-ghost dl-btn-sm"
          onclick={undo}
          disabled={!steps.past.length}
        >
          Undo
        </button>
        <button
          type="button"
          class="dl-btn dl-btn-ghost dl-btn-sm"
          onclick={redo}
          disabled={!steps.future.length}
        >
          Redo
        </button>
        <button
          type="button"
          class="dl-btn dl-btn-ghost dl-btn-sm"
          onclick={deleteSelection}
          disabled={!hasSelection}
        >
          Delete
        </button>
        <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" onclick={openJson}>JSON</button>
        <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm danger" onclick={clear}>
          Clear
        </button>
        <span class="help-wrap">
          <Popover bind:open={helpOpen} label="Keyboard shortcuts" focus="first" class="help">
            {#snippet trigger(props)}
              <button
                {...props}
                class="dl-btn dl-btn-ghost dl-btn-sm"
                aria-label="Keyboard shortcuts"
              >
                ?
              </button>
            {/snippet}
            <label class="switch">
              <input
                type="checkbox"
                role="switch"
                checked={shortcutsOn}
                onchange={(e) => toggleShortcuts(e.currentTarget.checked)}
              />
              Enable single-key shortcuts
            </label>
            <p class="muted">
              Single keys work while the drawing canvas has focus (click or Tab to it).
            </p>
            <dl class="keys">
              {#each shortcutsOn ? [...SHORTCUTS, ...ALWAYS] : ALWAYS as [k, what] (k)}
                <dt><kbd>{k}</kbd></dt>
                <dd>{what}</dd>
              {/each}
            </dl>
          </Popover>
        </span>
      </span>
    </div>

    <div class="canvas-row">
      <div class="canvas">
        {@render canvas()}
        {#if canvasFocus && shortcutsOn}
          <p class="focus-note" aria-hidden="true">Shortcuts active · <kbd>?</kbd> lists them</p>
        {/if}
        {#if tool === 'object' && !aligning && !measure}
          <SignPicker of="objects" value={objectKind} onpick={(kind) => (objectKind = kind)} />
        {/if}
        <p class="hint" id="{distanceId}-hint">
          {#if measure}
            {measure.length < 2
              ? `Click point ${measure.length + 1} of 2 on the underlay, two spots a known distance apart.`
              : 'Type the real distance between the two points in the panel.'}
          {:else if aligning}
            Drag to move the underlay; drag the round handle to turn it. Escape ends aligning.
          {:else if tool === 'area' || tool === 'line'}
            {draft.length
              ? `${draft.length} points. Press Enter to finish${tool === 'area' ? ', or click the first point to close' : ''}; Backspace removes the last point.`
              : tool === 'area'
                ? 'Click the corners of the area. Areas sit under everything else.'
                : 'Click along the line. A depth contour gets its depth in the panel afterwards; a dive path shows direction arrows.'}
          {:else if tool === 'survey'}
            {node
              ? `Shooting from ${node.label || node.id}. Enter distance and bearing in the panel.`
              : 'Select the station to shoot from first.'}
          {:else if tool === 'object'}
            Click to place a {OBJECT_KINDS.find((o) => o.kind === objectKind)?.label.toLowerCase()}.
          {:else if tool === 'add' && map.nodes.every(isObjectNode)}
            Click anywhere to place the {map.kind === 'sitemap'
              ? 'entry point'
              : 'entrance, then keep clicking to lay the line'}. Drag to move, shift-click two
            stations to connect them; on a touch screen, pinch to zoom and press and hold for
            actions.
          {:else if tool === 'add' && map.kind === 'sitemap'}
            Click where the next point is. Shift-click two points to connect them.
          {:else if tool === 'add'}
            Adding after <strong>{node?.label || node?.id || 'nothing'}</strong>. Click a station
            first to branch from it.
          {:else if tool === 'connect'}
            {connectFrom
              ? `Now click the other end for ${connectFrom}.`
              : 'Click the first station.'}
          {:else}
            Drag stations, line points and area corners. Click a line, contour or area to edit it.
          {/if}
        </p>
      </div>

      <aside class={['panel', { closed: !sheetOpen }]} aria-label="Map details">
        <button
          type="button"
          class="sheet-toggle"
          aria-expanded={sheetOpen}
          onclick={() => (sheetOpen = !sheetOpen)}
        >
          {sheetOpen ? 'Hide details' : 'Show details'}
        </button>
        <div class="sheet-body">
          {@render details()}
        </div>
      </aside>
    </div>

    {@render json()}
  </div>
{/if}

<style>
  .phone {
    display: grid;
    gap: 12px;
  }
  .phone > .dl-btn {
    min-height: 48px;
  }
  .canvas-focus.full {
    height: 100%;
  }
  .name {
    flex: 1 1 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
  .name input,
  .name select {
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 0 10px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    color: var(--dl-color-text);
    font: inherit;
    font-size: 16px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    background: none;
    color: var(--dl-color-text);
    font: inherit;
    font-size: var(--dl-text-label);
    cursor: pointer;
  }
  .chip.main {
    border-color: transparent;
    background: var(--dl-color-button-bg);
    color: var(--dl-color-button-text);
    font-weight: 600;
  }
  .chip:disabled {
    opacity: 0.45;
  }
  .more-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .editor {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  /* The editor lives on the public site too, so it brings its own form styling. */
  .editor label,
  .editor .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .editor input,
  .editor select,
  .editor textarea {
    font: inherit;
    font-size: var(--dl-text-small);
    min-height: 36px;
    color: var(--dl-color-text);
    background: var(--dl-color-bg-elevated);
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    padding: 6px 8px;
    width: 100%;
  }
  .editor input:focus-visible,
  .editor select:focus-visible,
  .editor textarea:focus-visible {
    outline: var(--dl-focus-ring);
    outline-offset: var(--dl-focus-offset);
  }
  .editor input[type='color'] {
    padding: 2px;
  }
  .editor input[type='checkbox'],
  .editor input[type='range'] {
    width: auto;
  }
  .meta {
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
  }
  .meta label {
    min-width: 160px;
  }
  .meta .grow {
    flex: 1;
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .editor .inline {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    font-size: var(--dl-text-label);
  }
  .inline select {
    width: auto;
    padding: 4px 8px;
  }
  .inline input[type='checkbox'],
  .row input[type='checkbox'] {
    width: auto;
  }
  .editor .row {
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }
  .spacer {
    flex: 1;
  }
  .canvas-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 280px;
    gap: 16px;
    align-items: start;
  }
  .hint {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    margin: 8px 0 0;
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    background: var(--dl-color-surface);
  }
  .panel h3 {
    font-family: var(--dl-font-display);
    font-stretch: var(--dl-h3-wdth);
    font-size: var(--dl-text-body);
    font-weight: 600;
    margin: 0;
  }
  .section {
    border-top: 1px solid var(--dl-color-border);
    padding-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .in-sheet .section summary {
    min-height: 44px;
  }
  .section summary {
    min-height: 32px;
    display: flex;
    align-items: center;
    font-size: var(--dl-text-label);
    font-weight: 600;
    color: var(--dl-color-text);
    cursor: pointer;
  }
  .xy {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .muted {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
    margin: 0;
  }
  .danger:hover {
    border-color: var(--dl-color-error);
    color: var(--dl-color-error);
  }
  .json textarea {
    font-family: var(--dl-font-mono);
    font-size: var(--dl-text-label);
    width: 100%;
  }
  .json-actions {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin-top: 8px;
  }
  .error {
    color: var(--dl-color-error);
    font-size: var(--dl-text-label);
  }
  .tool-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .toolbar {
    position: relative;
  }
  .help-wrap :global(.help) {
    min-width: min(360px, calc(100vw - 32px));
  }
  .switch {
    flex-direction: row !important;
    align-items: center;
    gap: 8px !important;
    font-size: var(--dl-text-label) !important;
    color: var(--dl-color-text) !important;
    margin-bottom: 6px;
  }
  .keys {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 12px;
    margin: 8px 0 0;
    font-size: var(--dl-text-label);
  }
  .keys dt {
    white-space: nowrap;
  }
  .keys dd {
    margin: 0;
    color: var(--dl-color-text-muted);
  }
  kbd {
    font-family: var(--dl-font-mono);
    font-size: var(--dl-text-micro);
    padding: 0 4px;
    border: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius-sm);
    color: var(--dl-color-text-muted);
  }
  .canvas-focus {
    position: relative;
    border-radius: var(--dl-radius);
  }
  .canvas-focus:focus-visible {
    outline: var(--dl-focus-ring);
    outline-offset: 2px;
  }
  .canvas-focus.focused {
    outline: var(--dl-rule-hair) solid var(--dl-color-accent);
  }
  .focus-note {
    margin: 6px 0 0;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .context-menu {
    position: absolute;
    z-index: 5;
    display: flex;
    flex-direction: column;
    min-width: 160px;
    padding: 4px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg-elevated);
    box-shadow: var(--dl-shadow-md);
  }
  .context-menu button {
    min-height: 44px;
    padding: 0 12px;
    text-align: left;
    font: inherit;
    font-size: var(--dl-text-small);
    color: var(--dl-color-text);
    background: none;
    border: 0;
    border-radius: var(--dl-radius-sm);
    cursor: pointer;
  }
  .context-menu button:hover,
  .context-menu button:focus-visible {
    background: var(--dl-color-accent-soft);
  }
  .context-menu button:disabled {
    color: var(--dl-color-text-faint);
    cursor: not-allowed;
  }
  .sheet-toggle {
    display: none;
  }
  .sheet-body {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .trace-block,
  .measure {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .trace-actions,
  .measure-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .measure-row input {
    flex: 1 1 100px;
  }
  @media (max-width: 700px) {
    .canvas-row {
      grid-template-columns: 1fr;
    }
    .editor input,
    .editor select {
      min-height: var(--dl-tap-min);
      font-size: var(--dl-text-body);
    }
    .editor input[type='checkbox'],
    .editor input[type='range'] {
      min-height: 0;
    }
    .toolbar {
      order: 3;
      position: sticky;
      bottom: 0;
      z-index: 4;
      flex-wrap: nowrap;
      overflow-x: auto;
      padding: 8px 0;
      background: var(--dl-color-bg-elevated);
      border-top: 1px solid var(--dl-color-border);
    }
    .toolbar :global(.tools),
    .tool-actions {
      flex-wrap: nowrap;
    }
    .help-wrap :global(.help) {
      position: fixed;
      left: 16px;
      right: 16px;
      top: auto;
      bottom: 72px;
      min-width: 0;
      max-width: none;
    }
    .toolbar :global(.dl-tool),
    .toolbar .dl-btn {
      min-height: 44px;
      min-width: 44px;
      flex: 0 0 auto;
    }
    .canvas-row {
      order: 2;
    }
    .json {
      order: 4;
    }
    .panel {
      max-height: 55vh;
      overflow: auto;
      padding: 0 14px 14px;
    }
    .sheet-toggle {
      display: block;
      position: sticky;
      top: 0;
      z-index: 1;
      width: calc(100% + 28px);
      margin: 0 -14px;
      min-height: 44px;
      font: inherit;
      font-size: var(--dl-text-small);
      font-weight: 600;
      color: var(--dl-color-text);
      background: var(--dl-color-surface-2);
      border: 0;
      border-bottom: 1px solid var(--dl-color-border);
      cursor: pointer;
    }
    .panel.closed .sheet-body {
      display: none;
    }
  }
</style>
