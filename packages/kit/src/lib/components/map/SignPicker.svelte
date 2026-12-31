<script lang="ts" generics="Of extends 'objects' | 'marks'">
  import MapGlyph from '#lib/components/dive/MapGlyph.svelte';
  import MapSign from '#lib/components/dive/MapSign.svelte';
  import { MARK_GROUPS, MARK_KINDS, type MarkKind } from '#lib/core/dive/marks.js';
  import {
    findChoices,
    inGroups,
    OBJECT_GROUPS,
    OBJECT_KINDS,
    readRecent,
    rememberRecent,
    TEXT_GROUP,
    type ObjectKind,
    type SignChoice,
  } from '#lib/core/dive/objects.js';
  import { MARK_SIGNS } from '#lib/core/dive/signs.js';

  type Kind = Of extends 'objects' ? ObjectKind : MarkKind;

  /**
   * Choose what an object or a mark is from pictures with names: the last used first, then the
   * groups, and a field that finds by name in English and Dutch.
   */
  let {
    of,
    value = null,
    onpick,
    findFirst = false,
  }: {
    of: Of;
    value?: Kind | null;
    onpick: (kind: Kind) => void;
    /** Start in the "Find" field; for a Mac, as it brings up the keyboard of a phone. */
    findFirst?: boolean;
  } = $props();

  const uid = $props.id();
  const choices = $derived<readonly SignChoice[]>(of === 'objects' ? OBJECT_KINDS : MARK_KINDS);
  let recent = $state.raw<string[]>([]);
  $effect(() => {
    recent = readRecent(of);
  });

  let text = $state('');
  let field = $state<HTMLInputElement>();
  let list = $state<HTMLDivElement>();
  const finding = $derived(text.trim() !== '');
  const found = $derived(findChoices(choices, text));
  const sections = $derived.by(() => {
    if (finding) return found.length ? [{ group: 'Found', choices: found }] : [];
    const signed = choices.filter((c) => c.group !== TEXT_GROUP);
    const last = recent
      .map((kind) => signed.find((c) => c.kind === kind))
      .filter((c): c is SignChoice => !!c);
    const groups = inGroups(signed, of === 'objects' ? OBJECT_GROUPS : MARK_GROUPS);
    return last.length ? [{ group: 'Last used', choices: last }, ...groups] : groups;
  });
  const keyOf = (group: string, kind: string) => `${group}|${kind}`;
  /** The picture the Tab key goes to: the one the arrows were on, the chosen one, or the first. */
  let reached = $state('');
  const stop = $derived.by(() => {
    const keys = sections.flatMap((s) => s.choices.map((c) => keyOf(s.group, c.kind)));
    if (keys.includes(reached)) return reached;
    return keys.find((key) => key.endsWith(`|${value}`)) ?? keys[0];
  });

  $effect(() => {
    if (findFirst) field?.focus();
  });

  function pick(choice: SignChoice, group: string) {
    const stored = rememberRecent(of, choice.kind);
    // The pictures stay under the finger while the last used are chosen from.
    if (group !== 'Last used') recent = stored;
    if (finding) {
      text = '';
      field?.blur();
    }
    onpick(choice.kind as Kind);
  }

  /** The picture above or below, by where they are on the screen. */
  function nextRow(all: HTMLElement[], from: HTMLElement, way: 1 | -1): HTMLElement | undefined {
    const here = from.getBoundingClientRect();
    const beyond = all
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => (box.top - here.top) * way > here.height / 2);
    const row = Math.min(...beyond.map(({ box }) => Math.abs(box.top - here.top)));
    return beyond
      .filter(({ box }) => Math.abs(box.top - here.top) < row + 1)
      .sort((a, b) => Math.abs(a.box.left - here.left) - Math.abs(b.box.left - here.left))[0]?.el;
  }

  function onkeydown(e: KeyboardEvent) {
    const all = [...(list?.querySelectorAll<HTMLElement>('button') ?? [])];
    const from = (e.target as HTMLElement).closest('button');
    if (!from) return;
    const at = all.indexOf(from);
    let to: HTMLElement | undefined;
    if (e.key === 'ArrowRight') to = all[at + 1];
    else if (e.key === 'ArrowLeft') to = all[at - 1];
    else if (e.key === 'ArrowDown') to = nextRow(all, from, 1);
    else if (e.key === 'ArrowUp') to = nextRow(all, from, -1) ?? field;
    else if (e.key === 'Home') to = all[0];
    else if (e.key === 'End') to = all.at(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
    to?.focus();
  }

  function onfindkey(e: KeyboardEvent) {
    // The keys of the editor around it are not for a field that is typed in.
    if (e.key === 'Enter' && finding && found[0]) {
      e.preventDefault();
      pick(found[0], 'Found');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      list?.querySelector<HTMLElement>('button')?.focus();
    } else if (e.key === 'Escape' && text) {
      e.preventDefault();
      text = '';
    } else return;
    e.stopPropagation();
  }
</script>

<div class="picker" role="group" aria-label={of === 'objects' ? 'Kind of object' : 'Kind of mark'}>
  <label class="find">
    <span class="dl-visually-hidden">Find</span>
    <svg viewBox="0 0 24 24" class="glass" aria-hidden="true">
      <path d="M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20" />
    </svg>
    <input
      bind:this={field}
      bind:value={text}
      type="search"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      enterkeyhint="search"
      placeholder={of === 'objects' ? 'Find, also in Dutch' : 'Find a mark'}
      onkeydown={onfindkey}
    />
  </label>
  <p class="dl-visually-hidden" role="status">
    {#if finding}{found.length === 1 ? '1 found' : `${found.length} found`}{/if}
  </p>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="list" bind:this={list} {onkeydown}>
    {#each sections as section, s (section.group)}
      <section aria-labelledby="{uid}-{s}">
        <h4 id="{uid}-{s}">{section.group}</h4>
        <div class="signs">
          {#each section.choices as choice (choice.kind)}
            {const key = $derived(keyOf(section.group, choice.kind))}
            <button
              type="button"
              class={{ chosen: choice.kind === value }}
              aria-pressed={choice.kind === value}
              tabindex={key === stop ? 0 : -1}
              onfocus={() => (reached = key)}
              onclick={() => pick(choice, section.group)}
            >
              <svg
                viewBox={of === 'objects' ? '-16 -16 32 32' : '-12 -12 24 24'}
                aria-hidden="true"
              >
                {#if of === 'objects'}
                  <MapGlyph type="object" objectKind={choice.kind} />
                {:else}
                  <MapSign parts={MARK_SIGNS[choice.kind as MarkKind]} />
                {/if}
              </svg>
              <span>{choice.label}</span>
            </button>
          {/each}
        </div>
      </section>
    {:else}
      <p class="none">
        Nothing called "{text.trim()}".{of === 'objects'
          ? ' Choose "Other object" and give it that name.'
          : ' Choose "Note" and write it down.'}
      </p>
    {/each}
  </div>
</div>

<style>
  .picker {
    display: grid;
    gap: var(--dl-space-2);
    min-width: 0;
  }
  :global(:is(html, #map-frame)) .find {
    position: relative;
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: var(--dl-space-2);
    margin: 0;
  }
  .glass {
    position: absolute;
    left: 12px;
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    color: var(--dl-color-text-muted);
  }
  :global(:is(html, #map-frame)) .find input {
    flex: 1;
    width: 100%;
    min-width: 0;
    min-height: var(--dl-tap-min);
    padding: 0 10px 0 38px;
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    color: var(--dl-color-text);
    font: inherit;
    font-size: 16px;
  }
  .list {
    max-height: min(320px, 45vh);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 2px 0;
  }
  @media (min-width: 600px) {
    .signs {
      grid-template-columns: repeat(auto-fill, minmax(60px, 1fr));
    }
  }
  h4 {
    margin: var(--dl-space-2) 0 var(--dl-space-1);
    font: inherit;
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
  section:first-child h4 {
    margin-top: 0;
  }
  .signs {
    display: grid;
    /* Six beside each other on a phone. */
    grid-template-columns: repeat(auto-fill, minmax(55px, 1fr));
    align-items: start;
    gap: 2px;
  }
  .signs button {
    --map-bg: var(--dl-color-bg-elevated);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    min-width: 0;
    min-height: 56px;
    padding: 7px 0 5px;
    border: 0;
    border-radius: var(--dl-radius);
    background: none;
    color: var(--dl-color-text);
    font: inherit;
    font-size: 11px;
    letter-spacing: -0.01em;
    line-height: 1.15;
    text-align: center;
    cursor: pointer;
    touch-action: manipulation;
  }
  .signs button:hover {
    box-shadow: inset 0 0 0 1px var(--dl-color-border-control);
  }
  .signs button.chosen {
    --map-bg: var(--dl-color-surface);
    box-shadow: inset 0 0 0 2px var(--dl-color-accent2);
    background: var(--dl-color-surface);
  }
  .signs button:focus-visible,
  input:focus-visible {
    outline: var(--dl-focus-ring);
    outline-offset: var(--dl-focus-offset);
  }
  .signs svg {
    flex: none;
    width: 28px;
    height: 28px;
    overflow: visible;
  }
  .signs span {
    max-width: 100%;
    overflow-wrap: break-word;
    hyphens: auto;
  }
  .none {
    margin: 0;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
</style>
