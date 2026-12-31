<script lang="ts">
  import { untrack } from 'svelte';
  import MapGlyph from '#lib/components/dive/MapGlyph.svelte';
  import {
    AREA_KINDS,
    LINE_KINDS,
    MAP_KINDS,
    NODE_TYPES,
    defaultTitle,
    edgeStylesFor,
    isObjectNode,
    nodeTypesFor,
    type AreaKind,
    type LineKind,
    type MapKind,
    type MapNode,
    type NodeType,
  } from '#lib/core/dive/sitemap.js';
  import { knownKind, objectLabel, readRecent } from '#lib/core/dive/objects.js';
  import { digitsWithReturn } from '../digits.js';
  import NumberField, { parseNumber } from '../NumberField.svelte';
  import Chips from '../frame/Chips.svelte';
  import Segments from '../frame/Segments.svelte';
  import SelectField from '../frame/SelectField.svelte';
  import TextField from '../frame/TextField.svelte';
  import { kindChips, TEXT_KIND, type EditorState, type Numbers } from './state.svelte.js';
  import { pointWord } from './hints.js';
  import { openNumbers } from './tools/select.js';
  import { bearingText, MAP_OF } from './words.js';

  /** The row of fields or choices: only what fits the tool and what is selected. */
  let {
    state: ed,
    onfind,
  }: {
    state: EditorState;
    /** Open the picker with the keys in its field, within this tap. */
    onfind: () => void;
  } = $props();

  const SIGNS = 6;
  const USUAL = ['boat', 'tree', 'barrel', 'wipkip', 'platform', 'buoy'];
  const STYLE_WORDS: Record<string, string> = {
    line: 'Line',
    jump: 'Jump',
    unsurveyed: 'Guessed',
    route: 'Swim route',
  };
  const SHOT = [
    { key: 'distance', field: 'distance', label: 'Distance' },
    { key: 'azimuth', field: 'bearing', label: 'Bearing' },
    { key: 'depth', field: 'shot', label: 'Depth' },
  ] as const;

  const recent = $derived.by(() => {
    void ed.objectKind;
    const kept = readRecent('objects').filter((k) => k !== TEXT_KIND);
    return [...new Set([...kept, ...USUAL])].slice(0, SIGNS);
  });

  function typesFor(node: MapNode) {
    const list = nodeTypesFor(ed.map.kind).filter((t) => t.type !== 'object');
    if (list.some((t) => t.type === node.type)) return list;
    const extra = NODE_TYPES.find((t) => t.type === node.type);
    return extra ? [...list, extra] : list;
  }

  /** In the order they had when the tool was taken: a chosen kind stays under the finger. */
  const chips = $derived.by(() => {
    const tool = ed.tool === 'line' ? 'line' : 'area';
    return kindChips(
      tool,
      untrack(() => (tool === 'line' ? ed.kindOfLine : ed.areaKind)),
    );
  });

  const options = (list: readonly { kind: string; label: string }[]) =>
    list.map((k) => ({ value: k.kind, label: k.label }));

  /** By the word of its chip. */
  const LINES = options(LINE_KINDS).map((k) =>
    k.value === 'line' ? { ...k, label: 'Rope / line' } : k,
  );

  function setShot(key: Exclude<keyof Numbers, 'added'>, value: string) {
    if (ed.numbers) ed.numbers = { ...ed.numbers, [key]: value };
  }

  function add() {
    if (ed.shot()) ed.env.focus('distance');
  }

  function onShotKey(e: KeyboardEvent, key: (typeof SHOT)[number]['key']) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (key === 'distance') ed.env.focus('bearing');
    else if (key === 'azimuth') ed.env.focus('shot');
    else add();
  }

  function pickShape(kind: string) {
    if (ed.tool === 'line') {
      ed.setKindOfLine(kind as LineKind);
    } else ed.areaKind = kind as AreaKind;
  }

  const node = $derived(ed.node);
  const object = $derived(node && isObjectNode(node) ? node : null);
  const drawing = $derived(ed.tool === 'line' || ed.tool === 'area');
  const started = $derived(ed.map.nodes.some((n) => !isObjectNode(n)));
  const entrance = $derived(nodeTypesFor(ed.map.kind)[0]);
</script>

{#snippet depth(of: string, value: number | null, placeholder: string = '')}
  <div class="slot" data-field="depth">
    <NumberField
      framed
      label="Depth, m"
      {of}
      {value}
      {placeholder}
      oninput={(v) => ed.setDepth(v)}
    />
  </div>
{/snippet}

{#snippet name(of: string, value: string)}
  <div class="slot grow" data-field="name">
    <TextField
      label="Name"
      {value}
      {of}
      placeholder="optional"
      oninput={(v) => ed.setName(v.slice(0, 80))}
    />
  </div>
{/snippet}

{#snippet kind(node: MapNode)}
  <SelectField
    label="Kind"
    value={node.type}
    options={typesFor(node).map((t) => ({
      value: t.type,
      label: ed.water ? pointWord(t.type) : t.label,
    }))}
    onchange={(v) => ed.patchNode({ type: v as NodeType })}
  />
{/snippet}

{#snippet widths(node: MapNode)}
  {#if !ed.water}
    <div class="widths">
      <NumberField
        framed
        label="Left, m"
        of={node.id}
        value={node.left}
        oninput={(left) => ed.patchNode({ left }, 'left')}
      />
      <NumberField
        framed
        label="Right, m"
        of={node.id}
        value={node.right}
        oninput={(right) => ed.patchNode({ right }, 'right')}
      />
    </div>
  {/if}
{/snippet}

{#snippet numbersKey()}
  <button type="button" class="dl-chip" onclick={() => openNumbers(ed)}>By numbers</button>
{/snippet}

{#snippet empty(label: string, grow: boolean)}
  <label class={['dl-field off', { grow }]}>
    <span>{label}</span>
    <input type="text" disabled />
  </label>
{/snippet}

{#if ed.picture}
  <label class="dl-field fade">
    <span>Fade</span>
    <input
      type="range"
      min="0"
      max="1"
      step="0.05"
      value={ed.map.underlay?.opacity ?? 0.5}
      oninput={(e) => ed.fade(Number(e.currentTarget.value))}
    />
  </label>
  <div class="slot grow" data-field="metres">
    <NumberField
      framed
      label="Metres between the spots"
      of="metres"
      value={parseNumber(ed.picture.metres) ?? null}
      oninput={(v) => (ed.picture = { ...ed.picture!, metres: v === null ? '' : String(v) })}
      onenter={() => ed.finishPicture()}
      returns={ed.env.coarse()}
    />
  </div>
{:else if ed.ruler}
  <button type="button" class="dl-chip" onclick={() => (ed.ruler = false)}>End the ruler</button>
{:else if ed.numbers}
  {#each SHOT as shot (shot.key)}
    <label class="dl-field shot" data-field={shot.field}>
      <span>{shot.label}</span>
      <input
        {...digitsWithReturn(ed.env.coarse())}
        autocomplete="off"
        enterkeyhint={shot.key === 'depth' ? 'done' : 'next'}
        value={ed.numbers[shot.key]}
        onfocus={(e) => e.currentTarget.select()}
        oninput={(e) => setShot(shot.key, e.currentTarget.value)}
        onkeydown={(e) => onShotKey(e, shot.key)}
      />
    </label>
  {/each}
  <button type="button" class="dl-chip dl-main" onclick={add}>Add</button>
{:else if ed.several}
  <button type="button" class="dl-chip" onclick={() => ed.selectAll()}>Select all</button>
  <button type="button" class="dl-chip" onclick={() => (ed.selection = [])}>None</button>
  <button type="button" class="dl-chip dl-main" onclick={() => ed.clearSelection()}>Done</button>
{:else if drawing}
  {const list = $derived(ed.tool === 'line' ? LINE_KINDS : AREA_KINDS)}
  {const chosen = $derived(ed.tool === 'line' ? ed.kindOfLine : ed.areaKind)}
  {#if !ed.draft.length && !ed.going}
    <Chips
      label={ed.tool === 'line' ? 'Kind of line' : 'Kind of area'}
      items={chips}
      value={chosen}
      onpick={pickShape}
    />
    <button
      type="button"
      class="dl-chip"
      aria-pressed={ed.byHand}
      onclick={() => (ed.byHand = !ed.byHand)}
    >
      By hand
    </button>
  {:else}
    <div class="kinds">
      <SelectField
        label="Kind"
        value={chosen}
        options={ed.tool === 'line' ? LINES : options(list)}
        onchange={pickShape}
      />
    </div>
    {#if ed.tool === 'line' && !ed.going}
      <button
        type="button"
        class="dl-chip"
        aria-pressed={ed.lineClosed}
        onclick={() => (ed.lineClosed = !ed.lineClosed)}
      >
        Close the shape
      </button>
    {/if}
  {/if}
{:else if object}
  <button
    type="button"
    class="sign-key"
    aria-label="Kind: {objectLabel(object.object_kind)}"
    onclick={() => (ed.panel = 'picker')}
  >
    <svg viewBox="-16 -16 32 32" aria-hidden="true">
      <MapGlyph type="object" objectKind={knownKind(object.object_kind)} />
    </svg>
    <span>Kind</span>
  </button>
  {@render name(object.id, object.label)}
  {@render depth(object.id, object.depth)}
{:else if ed.tool === 'object'}
  <div class="signs" role="radiogroup" aria-label="Object">
    {#each recent as choice (choice)}
      <button
        type="button"
        role="radio"
        aria-checked={ed.objectKind === choice}
        onclick={() => (ed.objectKind = knownKind(choice))}
      >
        <svg viewBox="-16 -16 32 32" aria-hidden="true">
          <MapGlyph type="object" objectKind={knownKind(choice)} />
        </svg>
        <span class="word">{objectLabel(choice).split(' / ')[0]}</span>
      </button>
    {/each}
  </div>
  <button type="button" class="dl-chip seek" onclick={() => onfind()}>Find</button>
  <button type="button" class="dl-chip" onclick={() => (ed.panel = 'picker')}>All objects</button>
{:else if node}
  <div class={['station', { cave: !ed.water, drawing: ed.tool === 'station' }]}>
    {@render depth(node.id, node.depth, ed.depthGuess)}
    {@render name(node.id, node.label)}
    <div class="more">
      {@render kind(node)}
      {@render widths(node)}
    </div>
    {#if !ed.water && ed.tool === 'station'}{@render numbersKey()}{/if}
  </div>
{:else if ed.tool === 'station'}
  {#if !started}
    <SelectField
      label="Kind"
      value={entrance.type}
      options={[{ value: entrance.type, label: entrance.label }]}
      onchange={() => {}}
    />
  {/if}
  {@render empty('Depth, m', false)}
  {#if ed.water}
    {@render empty('Name', true)}
  {:else}
    {#if started}{@render empty('Name', true)}{/if}
    {@render numbersKey()}
  {/if}
{:else if ed.edge}
  {const edge = $derived(ed.edge)}
  <div class="slot" data-field="length">
    <NumberField
      framed
      label="Length, m"
      of="{edge.from}|{edge.to}"
      value={edge.distance}
      placeholder="drawn"
      oninput={(distance) => ed.patchEdge({ distance }, 'distance')}
    />
  </div>
  <div class="slot">
    <NumberField
      framed
      label="Bearing, °"
      of="{edge.from}|{edge.to}"
      value={edge.azimuth}
      placeholder={bearingText(ed.map, edge)}
      oninput={(azimuth) => ed.patchEdge({ azimuth }, 'azimuth')}
    />
  </div>
  <Segments
    label="Line"
    items={edgeStylesFor(ed.map.kind).map((s) => ({ value: s.style, label: STYLE_WORDS[s.style] }))}
    value={edge.style}
    onchange={(style) => ed.patchEdge({ style: style as typeof edge.style })}
  />
{:else if ed.line}
  {const line = $derived(ed.line)}
  {@render depth(line.id, line.depth)}
  {@render name(line.id, line.label)}
  <div class="kinds">
    <SelectField
      label="Kind"
      value={line.kind}
      options={LINES}
      onchange={(v) => ed.patchLine({ kind: v as LineKind })}
    />
  </div>
{:else if ed.area}
  {const area = $derived(ed.area)}
  {@render name(area.id, area.label)}
  {@render depth(area.id, area.depth)}
  <SelectField
    label="Kind"
    value={area.kind}
    options={options(AREA_KINDS)}
    onchange={(v) => ed.patchArea({ kind: v as AreaKind })}
  />
{:else}
  <div class="slot grow" data-field="title">
    <TextField
      label="Title"
      value={ed.map.title}
      of="map"
      placeholder={defaultTitle(ed.map.kind)}
      oninput={(v) => ed.commit({ ...ed.map, title: v.slice(0, 120) }, 'title')}
    />
  </div>
  <SelectField
    label="Map of"
    value={ed.map.kind}
    options={MAP_KINDS.map((k) => ({ value: k.kind, label: MAP_OF[k.kind] }))}
    onchange={(v) => ed.commit({ ...ed.map, kind: v as MapKind })}
  />
{/if}

<style>
  .slot,
  .station,
  .more,
  .widths {
    display: contents;
  }
  .slot.grow > :global(*) {
    flex: 1 1 0;
    min-width: 0;
  }
  /* A phone has room for all of a chosen station while no line is laid and no name is typed. */
  :global(.map-frame:not(.wide)) .cave.drawing .more,
  :global(.map-frame:not(.wide)) .cave:has(.grow :global(:focus)) .more {
    display: none;
  }
  /* All five in one row: the units go, so that every word and number can be read. */
  :global(.map-frame:not(.wide)) .cave:not(.drawing) {
    --dl-field-width: 56px;
    & :global(.dl-field) {
      /* The frame sets its own by id. */
      padding-inline: 6px 4px !important;
    }
    & :global(.dl-field:focus-within) {
      padding-inline: 5px 3px !important;
    }
    & :global(.unit) {
      font-size: 0;
      line-height: 0;
    }
    & .more > :global(.choose) {
      --dl-field-width: 108px;
    }
    & .widths {
      --dl-field-width: 50px;
    }
  }
  .shot {
    flex: 1 1 0;
    min-width: 0;
  }
  .off {
    flex: 0 0 96px;
    opacity: 0.45;
  }
  .off.grow {
    flex: 1 1 0;
  }
  .fade {
    flex: 0 0 120px;
  }
  .sign-key,
  .signs button {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    width: 52px;
    height: 48px;
    padding: 3px 0 2px;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: none;
    font-size: 11px !important;
    line-height: 1;
    overflow: hidden;
    white-space: nowrap;
  }
  .sign-key svg,
  .signs svg {
    width: 28px;
    height: 28px;
    overflow: visible;
    color: var(--dl-color-text);
  }
  .signs {
    display: flex;
    flex: 0 1 auto;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
    /* The last sign fades where there are more to scroll to. */
    mask-image: linear-gradient(90deg, #000 calc(100% - 24px), transparent);
    padding-right: 12px;
  }
  .signs .word {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    max-width: 100%;
    overflow: hidden;
    white-space: normal;
    text-align: center;
    overflow-wrap: anywhere;
    hyphens: auto;
  }
  .signs button {
    justify-content: flex-start;
    width: 56px;
    height: 50px;
    padding: 0;
    border-color: transparent;
  }
  .signs svg {
    flex: none;
    height: 24px;
  }
  /* "Depth contour" is read in full. */
  .kinds {
    --dl-field-width: 140px;
    display: contents;
  }
  :global(.map-frame.wide) .kinds {
    --dl-field-width: 160px;
  }
  .seek {
    padding: 0 10px;
  }
  .signs button[aria-checked='true'] {
    border: 2px solid var(--dl-color-accent2);
    background: var(--dl-color-surface);
  }
</style>
