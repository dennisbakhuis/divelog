<script lang="ts">
  import type { Snippet } from 'svelte';
  import MapSign from '#lib/components/dive/MapSign.svelte';
  import NumberField from '#lib/components/map/NumberField.svelte';
  import Chips from '#lib/components/map/frame/Chips.svelte';
  import Segments from '#lib/components/map/frame/Segments.svelte';
  import TextField from '#lib/components/map/frame/TextField.svelte';
  import '#lib/components/map/frame/frame.css';
  import { MARK_SIGNS } from '#lib/core/dive/signs.js';
  import { markLabel, markOffer, type MarkKind } from '#lib/core/dive/marks.js';
  import { updatePin, type DiveMapPin } from '#lib/core/dive/sitemap.js';
  import { kindAt, legsOnLine } from './handles.js';
  import type { OverlayState } from './state.svelte.js';
  import { clearRoute, endThere, startHere, straightInstead } from './tools/route.js';
  import { isFree, setStretchKind } from './tools/select.js';
  import { shorten } from '#lib/core/dive/overlay-edit.js';

  let {
    state: desk,
    animals = [],
    photos = [],
    canCopy = false,
    canAdd = false,
    oncopy,
    onadd,
    onallmarks,
    textField = $bindable(),
    depthField = $bindable(),
  }: {
    state: OverlayState;
    animals?: readonly { kind: string; label: string }[];
    photos?: { id: string; url: string; label: string }[];
    canCopy?: boolean;
    /** "Add to the map" can be stored. */
    canAdd?: boolean;
    oncopy: () => void;
    onadd: (part: string) => void;
    onallmarks: () => void;
    textField?: HTMLInputElement;
    depthField?: HTMLInputElement;
  } = $props();

  const chosen = $derived(desk.chosen);
  const pin = $derived(
    chosen?.type === 'pin' ? desk.overlay.pins.find((p) => p.id === chosen.id) : undefined,
  );
  const part = $derived(
    chosen && 'part' in chosen ? desk.parts.find((p) => p.id === chosen.part) : undefined,
  );
  const resume = $derived(desk.flags.resume);

  const change = (id: string, patch: Partial<DiveMapPin>, field: string) =>
    desk.commit(updatePin(desk.overlay, id, patch), `${field}:${id}`);

  /** The note says what it is, so it becomes that; the next mark is what comes after it. */
  function takeOffer(p: DiveMapPin, kind: MarkKind) {
    desk.markKind = kind.startsWith('scooter') ? 'scooter' : 'cylinder';
    change(p.id, { kind, note: '' }, 'kind');
  }

  const TILES = [
    ['note', 'Note', 'note'],
    ['scooter', 'Scooter', 'scooter_left'],
    ['cylinder', 'Cylinder', 'cylinder_left'],
    ['jump', 'Jump', 'jump'],
    ['cookie', 'Cookie', 'cookie'],
    ['stop', 'Stop', 'stop'],
    ['seen', 'Seen', 'seen'],
    ['photo', 'Photo', 'photo'],
  ] as const;
  const tiles = $derived(
    TILES.map(([value, label, sign]) => {
      const next =
        value === desk.markKind && (value === 'scooter' || value === 'cylinder')
          ? desk.nextMark
          : sign;
      return { value, label: next.endsWith('_picked_up') ? 'Picked up' : label, kind: next };
    }),
  );

  const SIGNS = $derived<Partial<Record<MarkKind, Snippet>>>({
    note,
    scooter_left: scooterLeft,
    scooter_picked_up: scooterUp,
    cylinder_left: cylinderLeft,
    cylinder_picked_up: cylinderUp,
    jump,
    cookie,
    stop,
    seen,
    photo: photoSign,
  });

  /** End or start the part at the selected point, or at the end that is being gone on from. */
  function cut(end: 'start' | 'end') {
    const at = chosen?.type === 'point' ? { part: chosen.part, point: chosen.index } : null;
    const turn = chosen?.type === 'turn' ? desk.overlay.turned : null;
    const going = resume && desk.parts.find((p) => p.id === resume.part);
    const within = chosen?.type === 'stretch' ? chosen : null;
    if (within) {
      desk.commit(shorten(desk.shownMap!, desk.overlay, within, end));
      return desk.select(null);
    }
    const spot =
      at ??
      turn ??
      (going
        ? { part: going.id, point: resume!.end === 'end' ? going.points.length - 1 : 0 }
        : null);
    if (!spot) return;
    const length = desk.parts.find((p) => p.id === spot.part)?.points.length ?? 0;
    const leg = Math.min(spot.point, length - 2);
    desk.commit(
      shorten(
        desk.shownMap!,
        desk.overlay,
        { part: spot.part, leg, at: spot.point > leg ? 1 : 0 },
        end,
      ),
    );
    desk.select(null);
    desk.set({ resume: null });
    if (desk.tool === 'route') desk.use('select');
  }

  /** The chosen piece lies beside the line of the cave: a new line for the map. */
  const offLine = $derived(
    canAdd &&
      desk.cave &&
      chosen?.type === 'stretch' &&
      !!part &&
      (isFree(desk, part) || !legsOnLine(desk.shownMap!, part)[chosen.leg]),
  );

  const atEnd = (end: 'start' | 'end') => !!resume && resume.end === end;
</script>

{#snippet button(label: string, onclick: () => void, off = false, pressed?: boolean)}
  <button type="button" class="dl-chip" disabled={off} aria-pressed={pressed} {onclick}>
    {label}
  </button>
{/snippet}

{#snippet note()}<MapSign parts={MARK_SIGNS.note} />{/snippet}
{#snippet scooterLeft()}<MapSign parts={MARK_SIGNS.scooter_left} />{/snippet}
{#snippet scooterUp()}<MapSign parts={MARK_SIGNS.scooter_picked_up} />{/snippet}
{#snippet cylinderLeft()}<MapSign parts={MARK_SIGNS.cylinder_left} />{/snippet}
{#snippet cylinderUp()}<MapSign parts={MARK_SIGNS.cylinder_picked_up} />{/snippet}
{#snippet jump()}<MapSign parts={MARK_SIGNS.jump} />{/snippet}
{#snippet cookie()}<MapSign parts={MARK_SIGNS.cookie} />{/snippet}
{#snippet stop()}<MapSign parts={MARK_SIGNS.stop} />{/snippet}
{#snippet seen()}<MapSign parts={MARK_SIGNS.seen} />{/snippet}
{#snippet photoSign()}<MapSign parts={MARK_SIGNS.photo} />{/snippet}

{#snippet noteFields(p: DiveMapPin)}
  {const number = $derived(desk.overlay.pins.indexOf(p) + 1)}
  <div class="words">
    <TextField
      label="{number}. Text"
      of={p.id}
      value={p.note}
      bind:element={textField}
      oninput={(note) => change(p.id, { note: note.slice(0, 200) }, 'note')}
    />
  </div>
  {const offer = $derived(markOffer(p))}
  {#if offer}
    {@render button(markLabel(offer), () => takeOffer(p, offer))}
  {:else}
    <NumberField
      label="Depth"
      framed
      of={p.id}
      value={p.depth ?? null}
      bind:element={depthField}
      oninput={(depth) => {
        if (depth === null || (depth >= 0 && depth <= 400))
          change(p.id, { depth: depth ?? undefined }, 'depth');
      }}
    />
  {/if}
{/snippet}

<div class="overlay-strip">
  {#if pin}
    <!-- First: what you type is never pushed off a phone by the choices. -->
    {@render noteFields(pin)}
    {#if pin.kind === 'seen'}
      {#each animals as animal (animal.kind)}
        {@render button(
          animal.label,
          () => change(pin.id, { ref: animal.kind }, 'ref'),
          false,
          pin.ref === animal.kind,
        )}
      {/each}
    {:else if pin.kind === 'photo'}
      {#each photos as photo (photo.id)}
        <button
          type="button"
          class="photo"
          aria-label={photo.label}
          aria-pressed={pin.ref === photo.id}
          onclick={() => change(pin.id, { ref: photo.id }, 'ref')}
        >
          <img src={photo.url} alt="" />
        </button>
      {/each}
    {/if}
  {:else if desk.tool === 'mark'}
    <Chips
      label="Kind of mark"
      value={desk.markKind}
      items={[
        ...tiles.map((t) => ({ value: t.value, label: t.label, sign: SIGNS[t.kind] })),
        { value: 'all', label: 'All', sign: allSign },
      ]}
      onpick={(value) => {
        if (value === 'all') return onallmarks();
        desk.markKind = value as typeof desk.markKind;
        desk.set({ said: null });
      }}
    />
  {:else if desk.tool === 'route'}
    {#if desk.flags.wentBack}{@render button('End here instead', () => endThere(desk))}{/if}
    {#if resume}
      {@render button('End here', () => cut('end'), atEnd('end'))}
      {@render button('Start here', () => cut('start'), atEnd('start'))}
    {:else}
      {#if desk.flags.begun}{@render button('Start here', () => startHere(desk))}{/if}
      {#if desk.flags.followed}
        {@render button('Straight instead', () => straightInstead(desk))}
      {/if}
    {/if}
    {#if desk.cave}
      {#if desk.flags.free}
        {@render button('Along the line', () => desk.set({ free: false, byHand: false }))}
      {:else}
        {@render button('Free line', () => desk.set({ free: true }))}
      {/if}
    {/if}
    {#if !desk.cave || desk.flags.free}
      {@render button(
        'By hand',
        () => desk.set({ byHand: !desk.flags.byHand }),
        false,
        desk.flags.byHand,
      )}
    {/if}
    {@render button(
      'New part',
      () => desk.set({ lifted: true, begun: null, resume: null }),
      !desk.parts.length,
      desk.flags.lifted,
    )}
    {#if desk.parts.length}{@render button('Clear', () => clearRoute(desk))}{/if}
  {:else if chosen?.type === 'stretch' && part}
    <Segments
      label="How you went"
      value={kindAt(part, chosen.from) ?? 'swum'}
      items={[
        { value: 'swum', label: 'Swum', picture: swum },
        { value: 'scooter', label: 'Scooter', picture: scooter },
        { value: 'surface', label: 'Surface', picture: surface },
      ]}
      onchange={(value) =>
        setStretchKind(desk, value === 'scooter' || value === 'surface' ? value : null)}
    />
    {#if offLine}{@render button('Add to the map', () => onadd(part.id))}{/if}
    {@render button('End here', () => cut('end'))}
    {@render button('Start here', () => cut('start'))}
  {:else if chosen?.type === 'point' || chosen?.type === 'turn'}
    {@render button('End here', () => cut('end'))}
    {@render button('Start here', () => cut('start'))}
  {:else}
    {@render button('Clear', () => clearRoute(desk), !desk.parts.length)}
    {#if canCopy}{@render button('Copy from a dive', oncopy)}{/if}
  {/if}
</div>

{#snippet swum()}<path stroke-width="4" d="M2 3H42" />{/snippet}
{#snippet scooter()}<path stroke-width="1.5" d="M2 1H42M2 5H42" />{/snippet}
{#snippet surface()}<path stroke-width="4" stroke-dasharray="1 8" d="M2 3H42" />{/snippet}
{#snippet allSign()}<path
    d="M-8 0h.01M0 0h.01M8 0h.01"
    stroke="currentColor"
    stroke-width="3"
    stroke-linecap="round"
  />{/snippet}

<style>
  .overlay-strip {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  /* The row scrolls, so the kinds keep their room beside the buttons. */
  .overlay-strip > :global(.segments) {
    flex: 1 0 168px;
  }
  .words {
    display: flex;
    flex: 1 0 150px;
    max-width: 420px;
  }
  .photo {
    flex: none;
    width: 48px;
    height: 48px;
    padding: 0;
    border: 2px solid transparent;
    border-radius: var(--dl-radius);
    background: none;
    overflow: hidden;
  }
  .photo[aria-pressed='true'] {
    border-color: var(--dl-color-accent2);
  }
  .photo img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
