<script lang="ts">
  import Icon from '../ui/Icon.svelte';
  import SiteMapView from '#lib/components/dive/SiteMapView.svelte';
  import EditorFrame, {
    FRAME_ICONS,
    PHONE_QUERY,
    type FrameTool,
  } from '#lib/components/map/EditorFrame.svelte';
  import FindStation, { FIND_FROM, spanAround } from '#lib/components/map/FindStation.svelte';
  import { flushSync, tick, untrack } from 'svelte';
  import { noSteps, record, redoStep, undoStep } from '#lib/core/ui/steps.js';
  import { behindDialog, editorCommand } from '#lib/core/ui/editor-keys.js';
  import Toolbar, { type ToolItem } from '#lib/components/ui/Toolbar.svelte';
  import {
    addPin,
    annotationSummary,
    defaultTitle,
    emptyAnnotation,
    extendRoute,
    extendRouteAlong,
    edgeLength,
    mapBounds,
    findNode,
    pathLength,
    movePin,
    removePin,
    routeStart,
    shortenRoute,
    routeEnd,
    routeKeys,
    updatePin,
    type DiveMapAnnotation,
    type DiveMapPin,
    type MapEdge,
    type SiteMapOut,
  } from '#lib/core/dive/sitemap.js';

  let {
    maps,
    value: given,
    onChange,
    unsaved = false,
    saving = false,
    failure = '',
    signIn = '',
    onSave,
  }: {
    /** The site's drawn maps. */
    maps: SiteMapOut[];
    value: DiveMapAnnotation | null;
    onChange: (annotation: DiveMapAnnotation | null) => void;
    /** Whether the dive has changes that are not saved. */
    unsaved?: boolean;
    saving?: boolean;
    /** Why the last save failed, when nothing on the form can be done about it. */
    failure?: string;
    /** Where to sign in again, when that is why. */
    signIn?: string;
    /** Save the dive from the full-screen drawing; false when it could not. */
    onSave?: () => Promise<boolean>;
  } = $props();

  const mapsKey = $derived(maps.map((m) => m.id).join(' '));
  // The maps "— none —" was chosen for: a single map is not picked again by itself.
  let dismissedFor = $state<string | null>(null);
  /** The annotation being edited; with a single map that map is picked until one is chosen. */
  const value = $derived(
    given ?? (dismissedFor !== mapsKey && maps.length === 1 ? emptyAnnotation(maps[0]) : null),
  );

  type Tool = 'route' | 'turn' | 'pin';
  /** The next tap says where the route ends. */
  let shortening = $state(false);
  let tool = $state<Tool>('route');

  let selectedPin = $state<string | null>(null);
  let expanded = $state(false);
  let narrow = $state(false);
  let coarse = $state(false);

  $effect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const narrowQuery = window.matchMedia(PHONE_QUERY);
    const coarseQuery = window.matchMedia('(pointer: coarse)');
    narrow = narrowQuery.matches;
    coarse = coarseQuery.matches;
    const syncNarrow = (e: MediaQueryListEvent) => (narrow = e.matches);
    const syncCoarse = (e: MediaQueryListEvent) => (coarse = e.matches);
    narrowQuery.addEventListener?.('change', syncNarrow);
    coarseQuery.addEventListener?.('change', syncCoarse);
    return () => {
      narrowQuery.removeEventListener?.('change', syncNarrow);
      coarseQuery.removeEventListener?.('change', syncCoarse);
    };
  });

  const Tap = $derived(coarse ? 'Tap' : 'Click');
  const tap = $derived(coarse ? 'tap' : 'click');
  const tapped = $derived(coarse ? 'tapped' : 'clicked');
  const tapping = $derived(coarse ? 'tapping' : 'clicking');

  const map = $derived(value ? maps.find((m) => m.id === value.map_id) : undefined);
  const route = $derived(value ? routeKeys(value) : new Set<string>());
  // A stick map's route follows the drawn line; a site map takes a free-drawn track.
  const free = $derived(map?.kind === 'sitemap');
  const toolItems = $derived<ToolItem[]>([
    {
      value: 'route',
      label: 'Route',
      hint: free ? `${Tap} along the way you swam` : `${Tap} the stations you passed, in order`,
    },
    {
      value: 'turn',
      label: 'Turn point',
      hint: free
        ? `${Tap} the point of the track where you turned`
        : `${Tap} the station where you turned`,
    },
    { value: 'pin', label: 'Note pin', hint: `${Tap} anywhere to drop a numbered note` },
  ]);

  // Every change is a step: the route, the turn, the pins and their notes. The steps hold only
  // while the annotation is the one this editor made last (not a re-pin, not another map).
  let steps = $state.raw(noSteps<DiveMapAnnotation>());
  let made = $state('');
  const ours = $derived(
    !!value && steps.past.length + steps.future.length > 0 && same(value, made),
  );
  const canUndo = $derived(ours && steps.past.length > 0);
  const canRedo = $derived(ours && steps.future.length > 0);

  function same(a: DiveMapAnnotation, json: string): boolean {
    return JSON.stringify(a) === json;
  }

  function give(next: DiveMapAnnotation) {
    made = JSON.stringify(next);
    onChange(next);
  }

  const end = $derived(value && map ? routeEnd(map, value) : null);
  const endLabel = $derived.by(() => {
    const node = end && map ? findNode(map, end) : undefined;
    return node ? node.label || node.id : '';
  });
  /** For the phone: an id like "s6" is nowhere on the map, the ring around the end is. */
  const endName = $derived((end && map && findNode(map, end)?.label) || 'the ringed station');
  let view = $state<ReturnType<typeof SiteMapView>>();
  /** A station looked up by name, ringed until the route begins. */
  let sought = $state<string | null>(null);
  const hasRoute = $derived(!!value && (value.route.length > 0 || value.path.length > 0));
  /** What the phone shows a ring around: where the route ends, or the station looked up. */
  const ringed = $derived(free ? null : hasRoute ? (end === value?.turn ? null : end) : sought);
  $effect(() => {
    if (hasRoute) sought = null;
  });
  /** Something of this dive is on the map. */
  const drawn = $derived(hasRoute || !!value?.pins.length);
  const canTurnHere = $derived.by(() => {
    if (!value) return false;
    if (free) return value.path.length > 0 && value.turn_at !== value.path.length - 1;
    return value.route.length > 0 && value.turn !== end;
  });
  const points = $derived(value?.path.length ?? 0);

  /** Hand on a change as one undo step; typing on in one note (`tag`) stays one step. */
  function step(next: DiveMapAnnotation, tag: string | null = null) {
    if (!value || same(next, JSON.stringify(value))) return;
    steps = record(ours ? steps : noSteps<DiveMapAnnotation>(), $state.snapshot(value), tag);
    give(next);
  }

  function addPoint(x: number, y: number) {
    if (!value) return;
    const point = { x: Math.round(x * 2) / 2, y: Math.round(y * 2) / 2 };
    step({ ...value, path: [...value.path, point] });
  }

  function undo() {
    const back = value && canUndo ? undoStep(steps, $state.snapshot(value)) : null;
    if (!back) return;
    steps = back.steps;
    give(back.value);
    if (!back.value.pins.some((p) => p.id === selectedPin)) selectedPin = null;
  }

  function redo() {
    const again = value && canRedo ? redoStep(steps, $state.snapshot(value)) : null;
    if (!again) return;
    steps = again.steps;
    give(again.value);
    if (!again.value.pins.some((p) => p.id === selectedPin)) selectedPin = null;
  }

  function turnHere() {
    if (!value) return;
    if (free) step({ ...value, turn_at: value.path.length ? value.path.length - 1 : null });
    else step({ ...value, turn: end });
  }

  function nearestPoint(x: number, y: number): number | null {
    if (!value?.path.length) return null;
    let best = 0;
    let bestDist = Infinity;
    value.path.forEach((p, i) => {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    return best;
  }

  function clear() {
    if (!value) return;
    step({ ...value, route: [], turn: null, path: [], turn_at: null });
  }
  const pin = $derived(
    value && selectedPin ? value.pins.find((p) => p.id === selectedPin) : undefined,
  );

  /** What was drawn on a map before another one was chosen, so changing your mind loses nothing. */
  const drawnOn: Record<string, DiveMapAnnotation> = {};

  function choose(id: string) {
    const target = maps.find((m) => m.id === id);
    if (value) drawnOn[value.map_id] = $state.snapshot(value);
    dismissedFor = target ? null : mapsKey;
    onChange(target ? (drawnOn[target.id] ?? emptyAnnotation(target)) : null);
    selectedPin = null;
    sought = null;
    shortening = false;
    expanded = !!target && (narrow || expanded);
  }

  function setTool(next: string) {
    tool = next as Tool;
    shortening = false;
    selectedPin = null;
  }

  /** The route ends where the tap was: at a station, or at the nearest point of a track. */
  function endAt(at: string | number | null) {
    if (value && at !== null) step(shortenRoute(value, at));
    shortening = false;
  }

  /** While a note is open over the full-screen map, the next tap only closes it. */
  function closesNote(): boolean {
    if (!pin || !expanded) return false;
    selectedPin = null;
    return true;
  }

  function onEdgeClick(edge: MapEdge) {
    if (closesNote()) return;
    if (!value || !map || tool !== 'route' || free || shortening) return;
    step(extendRouteAlong(map, value, edge));
  }

  function onNodeClick(id: string) {
    if (!value || !map || closesNote()) return;
    if (shortening && !free) {
      endAt(id);
      return;
    }
    if (free) {
      const node = findNode(map, id);
      if (node && tool === 'route') addPoint(node.x, node.y);
      return;
    }
    if (tool === 'turn') step({ ...value, turn: value.turn === id ? null : id });
    else if (tool === 'route') step(extendRoute(map, value, id));
  }

  // Stations and lines take a tap only for the tools that aim at them; for a note pin or a
  // turn on a free track the tap lands on the canvas, where it was made.
  const nodeTarget = $derived(
    (tool === 'route' && !(free && shortening)) || (!free && tool === 'turn'),
  );
  const edgeTarget = $derived(tool === 'route' && !free);

  function onCanvasClick(x: number, y: number) {
    if (!value || closesNote()) return;
    if (tool === 'pin') {
      const added = addPin(value, Math.round(x * 2) / 2, Math.round(y * 2) / 2);
      step(added.annotation);
      selectedPin = added.id;
      // At once: a phone opens its keyboard only while the tap is being handled.
      flushSync();
      noteField?.focus();
      return;
    }
    if (free && shortening) {
      endAt(nearestPoint(x, y));
      return;
    }
    if (free && tool === 'route') {
      addPoint(x, y);
      return;
    }
    if (free && tool === 'turn') {
      const at = nearestPoint(x, y);
      step({ ...value, turn_at: value.turn_at === at ? null : at });
      return;
    }
    selectedPin = null;
  }

  function onPinClick(p: DiveMapPin) {
    selectedPin = selectedPin === p.id ? null : p.id;
  }

  let noteField = $state<HTMLInputElement>();
  let pinFrom: DiveMapAnnotation | null = null;

  /** Follow a pin live; on release, one step from where it was. */
  function onPinMove(id: string, x: number, y: number, done: boolean) {
    if (!value) return;
    pinFrom ??= $state.snapshot(value);
    const next = movePin(value, id, Math.round(x * 2) / 2, Math.round(y * 2) / 2);
    if (!done) {
      onChange(next);
      return;
    }
    const kept = same(pinFrom, made) ? steps : noSteps<DiveMapAnnotation>();
    steps = record(kept, pinFrom);
    pinFrom = null;
    selectedPin = id;
    give(next);
  }

  /**
   * Where a crowded map opens: at the end of the route, else at the way in, so close that
   * neighbouring stations are a finger apart.
   */
  const opening = $derived.by(() => {
    if (!map || free || !map.edges.length || typeof window === 'undefined') return null;
    const lengths = map.edges.map((e) => edgeLength(map, e)).sort((a, b) => a - b);
    const metresPerPixel = lengths[Math.floor(lengths.length / 2)] / 36;
    const whole = mapBounds(map);
    const w = window.innerWidth * metresPerPixel;
    const h = window.innerHeight * 0.6 * metresPerPixel;
    if (whole.maxX - whole.minX <= w && whole.maxY - whole.minY <= h) return null;
    const at = findNode(map, end ?? routeStart(map) ?? '');
    if (!at) return null;
    // The stations around it share the middle, so the way on is in view and not half the screen
    // of nothing.
    const near = map.nodes
      .map((n) => ({ n, d: Math.hypot(n.x - at.x, n.y - at.y) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 8)
      .filter(({ n }) => Math.abs(n.x - at.x) < w * 0.8 && Math.abs(n.y - at.y) < h * 0.8);
    const xs = near.map(({ n }) => n.x);
    const ys = near.map(({ n }) => n.y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const y = (Math.min(...ys) + Math.max(...ys)) / 2;
    return { minX: x - w / 2, minY: y - h / 2, maxX: x + w / 2, maxY: y + h / 2 };
  });

  const frameTools: FrameTool[] = [
    { value: 'route', label: 'Route', icon: FRAME_ICONS.route },
    { value: 'turn', label: 'Turn', icon: FRAME_ICONS.turn },
    { value: 'pin', label: 'Note', icon: FRAME_ICONS.pin },
  ];

  function deletePin() {
    if (!value || !pin) return;
    step(removePin(value, pin.id));
    selectedPin = null;
  }

  /** Keys of both editors; a phone's closed preview takes none. */
  function onEditorKey(e: KeyboardEvent) {
    if (!value || !map || (narrow && !expanded) || behindDialog(document)) return;
    const command = editorCommand(e);
    if (!command) return;
    // Closed, the dive form saves on this key itself.
    if (command.type === 'save' && expanded) {
      if (!saving && (!onSave || unsaved)) void finish();
    } else if (command.type === 'undo' && canUndo) undo();
    else if (command.type === 'redo' && canRedo) redo();
    else if (command.type === 'delete' && pin) deletePin();
    else if (command.type === 'escape' && shortening) shortening = false;
    else if (command.type === 'escape' && pin) selectedPin = null;
    else return;
    e.preventDefault();
  }

  async function finish() {
    if (!onSave) expanded = false;
    else if (!(await onSave())) {
      await tick();
      if (failure) return;
      expanded = false;
      // The page is back where it was; the field that is wrong may be elsewhere.
      await tick();
      const wrong = document.querySelector<HTMLElement>('[aria-invalid="true"]');
      wrong?.scrollIntoView?.({ block: 'center' });
      wrong?.focus();
    }
  }
</script>

{#snippet editorMap(fill: boolean)}
  {#if value && map}
    <SiteMapView
      {map}
      editable
      {fill}
      steady={fill}
      opening={fill ? untrack(() => opening) : null}
      {route}
      legs={value.route}
      path={value.path}
      pathTurn={value.turn_at}
      turn={value.turn}
      pins={value.pins}
      selection={selectedPin ? { pin: selectedPin } : { node: (fill && ringed) || undefined }}
      bind:this={view}
      onEdgeClick={edgeTarget ? onEdgeClick : undefined}
      onNodeClick={nodeTarget ? onNodeClick : undefined}
      {onCanvasClick}
      {onPinClick}
      {onPinMove}
    />
  {/if}
{/snippet}

{#snippet tools()}
  <Toolbar
    class="tools"
    label="Annotation tool"
    items={toolItems}
    value={tool}
    onchange={setTool}
    itemClass={(_t, selected) => `dl-btn dl-btn-sm ${selected ? 'dl-btn-solid' : 'dl-btn-ghost'}`}
  />
{/snippet}

{#snippet routeActions()}
  <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" disabled={!canUndo} onclick={undo}>
    Undo
  </button>
  <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" disabled={!canRedo} onclick={redo}>
    Redo
  </button>
  {#if tool === 'route'}
    <button
      type="button"
      class="dl-btn dl-btn-sm {shortening ? 'dl-btn-solid' : 'dl-btn-ghost'}"
      aria-pressed={shortening}
      disabled={!hasRoute}
      onclick={() => (shortening = !shortening)}
    >
      Shorten
    </button>
    <button
      type="button"
      class="dl-btn dl-btn-ghost dl-btn-sm"
      disabled={!canTurnHere}
      onclick={turnHere}
    >
      Turned here
    </button>
    <button
      type="button"
      class="dl-btn dl-btn-ghost dl-btn-sm"
      disabled={!hasRoute}
      onclick={clear}
    >
      Clear route
    </button>
  {/if}
{/snippet}

{#snippet hint()}
  {#if value && map}
    <p class="hint">
      {#if shortening}
        {Tap} the {free ? 'point' : 'station'} where the route should end.
      {:else if tool === 'route' && free}
        {#if points}
          Track of {points}
          {points === 1 ? 'point' : 'points'}, {Math.round(pathLength(value.path))} m. {Tap} where you
          swam next, or an object to swim to it; {tap} your exit to close the loop.
        {:else}
          {Tap} along the way you swam, from the entry; every {tap} adds a point. Objects can be {tapped}
          too.
        {/if}
      {:else if tool === 'route'}
        {#if value.route.length}
          Route ends at <strong>{endLabel}</strong>. {Tap} the next station you reached; to come back
          the same way, {tap} where you got out. {annotationSummary(map, value)}
        {:else}
          {Tap} the first station you reached from the entrance; the line in between fills in. Keep
          {tapping} in the order you swam, and {tap} a line to add just that leg.
        {/if}
      {:else if tool === 'turn'}
        {free
          ? `${Tap} the point of the track where you turned the dive.`
          : `${Tap} the station where you turned the dive.`}
      {:else}
        {Tap} the map to drop a note, then write it below.
      {/if}
    </p>
  {/if}
{/snippet}

{#snippet pinRow()}
  {#if value && pin}
    <div class="pin-row">
      <label class="grow">
        Note {value.pins.findIndex((p) => p.id === pin.id) + 1}
        <input
          type="text"
          value={pin.note}
          maxlength="200"
          placeholder="e.g. silt-out drill here, found the jump"
          bind:this={noteField}
          oninput={(e) =>
            step(updatePin(value!, pin.id, { note: e.currentTarget.value }), `note:${pin.id}`)}
          onkeydown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            e.currentTarget.blur();
          }}
        />
      </label>
      <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm danger" onclick={deletePin}>
        Delete note
      </button>
    </div>
  {/if}
{/snippet}

<svelte:window onkeydown={onEditorKey} />

<div class="route-editor">
  <div class="pick">
    <label>
      Map
      <select value={value?.map_id ?? ''} onchange={(e) => choose(e.currentTarget.value)}>
        <option value="">— none —</option>
        {#each maps as m (m.id)}
          <option value={m.id}>{m.title || defaultTitle(m.kind)}</option>
        {/each}
      </select>
    </label>
    {#if value && map}
      {#if !narrow}
        {@render tools()}
        <div class="tools">{@render routeActions()}</div>
      {/if}
      <button
        type="button"
        class="dl-btn dl-btn-sm expand {narrow ? 'dl-btn-solid' : 'dl-btn-ghost'}"
        aria-haspopup="dialog"
        onclick={() => (expanded = true)}
      >
        <Icon name="expand" />
        {!narrow ? 'Expand' : drawn ? 'Edit on the map' : 'Draw on the map'}
      </button>
      {#if drawn}
        <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" onclick={() => choose('')}>
          Remove route
        </button>
      {/if}
    {/if}
  </div>

  {#if value && map}
    {#if !expanded}
      {#if narrow}
        <SiteMapView
          {map}
          title="Route on {map.title || defaultTitle(map.kind)}"
          {route}
          legs={value.route}
          path={value.path}
          pathTurn={value.turn_at}
          turn={value.turn}
          pins={value.pins}
        />
        <p class="hint">
          {hasRoute ? `${annotationSummary(map, value) || 'Route drawn'}.` : 'No route drawn yet.'}
          {drawn ? '' : 'Tap "Draw on the map" to draw the way you swam.'}
        </p>
      {:else}
        {@render editorMap(false)}
        {@render hint()}
        {@render pinRow()}
      {/if}
    {/if}
    <label>
      What happened
      <input
        type="text"
        value={value.note}
        maxlength="500"
        placeholder="e.g. turned on thirds at the T, 42 m"
        oninput={(e) => step({ ...value!, note: e.currentTarget.value }, 'note')}
      />
    </label>
  {/if}
</div>

{#snippet frameHint()}
  {#if value && map}
    {#if shortening}
      Tap the {free ? 'point' : 'station'} where the route should end.
    {:else if pin}
      Write the note. Drag the pin to move it; tap the map when you are done.
    {:else if tool === 'pin'}
      Tap the map where the note belongs, or tap a pin to change it.
    {:else if tool === 'turn'}
      Tap the {free ? 'point of the track' : 'station'} where you turned.
    {:else if free}
      {points
        ? `${points} ${points === 1 ? 'point' : 'points'}, ${Math.round(pathLength(value.path))} m. ${value.turn_at === points - 1 ? 'You turned here. ' : ''}Tap where you swam next.`
        : 'Tap along the way you swam, starting at the entry.'}
    {:else if value.route.length && value.turn === end}
      You turned here. To swim back, tap where you got out; to go on, tap the next station.
    {:else if value.route.length}
      Ends at {endName}. Tap the next station you reached; to swim back, tap where you got out.
    {:else}
      Tap the first station you reached. The line from the entrance fills in.
    {/if}
  {/if}
{/snippet}

{#snippet frameStrip()}
  {#if value && pin}
    <label class="note">
      <span>Note {value.pins.findIndex((p) => p.id === pin.id) + 1}</span>
      <input
        bind:this={noteField}
        type="text"
        value={pin.note}
        maxlength="200"
        autocomplete="off"
        enterkeyhint="done"
        oninput={(e) =>
          step(updatePin(value!, pin.id, { note: e.currentTarget.value }), `note:${pin.id}`)}
        onkeydown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
    <button type="button" class="chip" aria-label="Delete note" onclick={deletePin}>
      Delete
    </button>
  {:else if tool === 'route' && map && !free && !hasRoute && map.nodes.length > FIND_FROM}
    <FindStation
      nodes={map.nodes}
      onfind={(n) => {
        sought = n.id;
        view?.focusOn(n, spanAround(map.nodes, n));
      }}
    />
  {:else if tool === 'route'}
    <button type="button" class="chip" disabled={!canTurnHere} onclick={turnHere}>
      Turned here
    </button>
    <button
      type="button"
      class={['chip', { on: shortening }]}
      aria-pressed={shortening}
      disabled={!hasRoute}
      onclick={() => (shortening = !shortening)}
    >
      Shorten
    </button>
    <button type="button" class="chip" disabled={!hasRoute} onclick={clear}>Clear</button>
  {:else if tool === 'turn'}
    <button
      type="button"
      class="chip"
      disabled={free ? value?.turn_at === null : value?.turn === null}
      onclick={() => value && step({ ...value, turn: null, turn_at: null })}
    >
      No turn
    </button>
  {/if}
{/snippet}

<EditorFrame
  open={expanded}
  label="Route on the map"
  status={saving
    ? 'Saving…'
    : unsaved
      ? 'Not saved yet'
      : drawn
        ? 'Dive saved'
        : 'Nothing drawn yet'}
  message={failure}
  {signIn}
  tools={frameTools}
  {tool}
  ontool={setTool}
  {canUndo}
  {canRedo}
  onundo={undo}
  onredo={redo}
  closeLabel="Close the drawing"
  onclose={() => (expanded = false)}
  saveLabel={saving ? 'Saving…' : onSave ? 'Save' : 'Done'}
  canSave={!saving && (!onSave || unsaved)}
  onsave={finish}
  hint={frameHint}
  strip={frameStrip}
>
  <div class="stage">{@render editorMap(true)}</div>
</EditorFrame>

<style>
  .route-editor {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .pick {
    display: flex;
    gap: 12px;
    align-items: flex-end;
    flex-wrap: wrap;
  }
  .pick label {
    min-width: 220px;
  }
  .tools {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }
  .hint {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
    margin: 0;
  }
  .pin-row {
    display: flex;
    gap: 8px;
    align-items: flex-end;
  }
  .grow {
    flex: 1;
  }
  .danger:hover {
    border-color: var(--dl-color-error);
    color: var(--dl-color-error);
  }
  .stage {
    height: 100%;
  }
  .note {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
  .note input {
    width: 100%;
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
  .chip.on {
    border-color: var(--dl-color-accent2);
    background: var(--dl-color-surface);
  }
  .chip:disabled {
    opacity: 0.45;
  }
  @media (pointer: coarse) {
    .route-editor :global(.dl-btn) {
      min-height: 44px;
    }
  }
</style>
