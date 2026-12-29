<script lang="ts" module>
  export type FrameLayout = 'stacked' | 'side' | 'wide';

  /** The layout for a window of this size: chosen by size, not by device. */
  export function frameLayout(width: number, height: number): FrameLayout {
    if (height < 500 && width >= 600) return 'side';
    return width >= 900 && height >= 500 ? 'wide' : 'stacked';
  }

  export interface FrameTool {
    value: string;
    label: string;
    icon: string;
  }

  const LETTERS_KEY = 'divelog.editor.letters';
  /** The keyboard is up when a field is in use and this much of the window is gone. */
  const KEYBOARD = 120;
  /** The bar, the strip and the least of a drawing worth showing, on a phone on its side. */
  const SIDE_TYPING = 44 + 56 + 60;
  const PAN = { small: 40, large: 120 };

  const TOOL_LETTERS: Record<string, string[]> = {
    v: ['select'],
    a: ['station', 'point'],
    l: ['line'],
    r: ['route', 'area'],
    o: ['object'],
    n: ['mark'],
  };
</script>

<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import {
    behindDialog,
    editorCommand,
    inField,
    type EditorCommand,
  } from '#lib/core/ui/editor-keys.js';
  import Find from './Find.svelte';
  import Icon from './Icon.svelte';
  import { FRAME_ICONS } from './icons.js';
  import Keys from './Keys.svelte';
  import Message from './Message.svelte';
  import Panel from './Panel.svelte';
  import ViewKeys from './ViewKeys.svelte';
  import { moveChoice } from './choice-keys.js';
  import type { FrameAction, FrameFind, FrameMessage, FramePanel, FrameView } from './types.js';
  import './frame.css';

  let {
    open,
    label,
    status,
    viewHref,
    tools,
    tool,
    ontool,
    more = false,
    onmore,
    canUndo,
    canRedo,
    onundo,
    onredo,
    onclose,
    canSave,
    saveLabel = 'Save',
    onsave,
    find,
    actions = [],
    menu = null,
    onmenuclose,
    hint,
    strip,
    corner,
    message = null,
    panel = null,
    view,
    ruler = false,
    onruler,
    oncommand,
    children,
  }: {
    open: boolean;
    /** The name of the dialog, such as "Map editor". */
    label: string;
    /** Whether the work is saved, in words. */
    status: string;
    /** The public page, shown under the status. */
    viewHref?: string;
    tools: FrameTool[];
    tool: string;
    ontool: (value: string) => void;
    /** A last tool, "More", that opens a panel instead of being chosen. */
    more?: boolean;
    onmore?: () => void;
    canUndo: boolean;
    canRedo: boolean;
    onundo: () => void;
    onredo: () => void;
    onclose: () => void;
    canSave: boolean;
    saveLabel?: string;
    onsave: () => void;
    find?: FrameFind;
    actions?: FrameAction[];
    /** Where the right-click menu stands, in screen px; it shows the actions. */
    menu?: { x: number; y: number } | null;
    onmenuclose?: () => void;
    /** What is selected and the next step. */
    hint?: Snippet;
    /** The fields or choices of what is selected. */
    strip?: Snippet;
    /** Over the drawing, top left. */
    corner?: Snippet;
    message?: FrameMessage | null;
    panel?: FramePanel | null;
    view?: FrameView;
    ruler?: boolean;
    onruler?: () => void;
    /** A key the editor may take; true when it did. */
    oncommand?: (command: EditorCommand) => boolean;
    /** The drawing. */
    children: Snippet;
  } = $props();

  let dialog = $state<HTMLDialogElement>();
  let drawing = $state<HTMLDivElement>();
  let finder = $state<ReturnType<typeof Find>>();
  let menuList = $state<HTMLDivElement>();
  let width = $state(0);
  let windowHeight = $state(0);
  /** What the keyboard and the address bar leave of the screen. */
  let height = $state(0);
  let top = $state(0);
  let keyboard = $state(false);
  let messageHeight = $state(0);
  let finding = $state(false);
  let keys = $state(false);
  let letters = $state(true);

  const layout = $derived(frameLayout(width, windowHeight));
  const onlyField = $derived(keyboard && layout === 'side' && height < SIDE_TYPING);
  const stops = $derived(more ? [...tools.map((t) => t.value), 'more'] : tools.map((t) => t.value));
  const stop = $derived(stops.includes(tool) ? tool : stops[0]);

  /** Show the list of keys. */
  export function showKeys() {
    panel?.onclose();
    keys = true;
  }

  /** Open Find, with the keys in its field. */
  export function openFind() {
    if (!find) return;
    panel?.onclose();
    keys = false;
    finder?.start();
  }

  /** Give the keys back to the drawing. */
  export function focusDrawing() {
    const svg = drawing?.querySelector<SVGElement>('svg.sitemap[tabindex]');
    (svg ?? drawing)?.focus({ preventScroll: true });
  }

  $effect(() => {
    if (panel) keys = false;
  });

  $effect(() => {
    try {
      letters = localStorage.getItem(LETTERS_KEY) !== 'off';
    } catch {
      letters = true;
    }
  });

  function setLetters(on: boolean) {
    letters = on;
    try {
      localStorage.setItem(LETTERS_KEY, on ? 'on' : 'off');
    } catch {
      return;
    }
  }

  function measure() {
    const root = document.documentElement;
    width = window.innerWidth;
    // Not innerHeight: Safari on an iPhone shrinks that together with the keyboard.
    windowHeight = root.clientHeight || window.innerHeight;
  }

  $effect.pre(() => {
    if (open && typeof window !== 'undefined') untrack(measure);
  });

  $effect(() => {
    const el = dialog;
    const shown = open;
    if (!el) return;
    untrack(() => {
      if (shown === el.hasAttribute('open')) return;
      if (shown) {
        if (typeof el.showModal === 'function') el.showModal();
        else el.setAttribute('open', '');
        // The drawing first: a button in focus looks like a choice already made.
        focusDrawing();
      } else {
        finding = false;
        keys = false;
        if (typeof el.close === 'function') el.close();
        else el.removeAttribute('open');
        // The list that opened the drawing gets the focus back, and an iPhone opens no list that
        // has it already.
        const back = document.activeElement;
        if (back instanceof HTMLSelectElement && window.matchMedia?.('(pointer: coarse)').matches)
          back.blur();
      }
    });
  });

  // The keyboard makes Safari scroll the page behind to the field in use. A page that is held in
  // place cannot move, and is where it was when the drawing closes.
  $effect(() => {
    if (!open) return;
    const { style } = document.body;
    const before = { position: style.position, top: style.top, width: style.width };
    const at = window.scrollY;
    Object.assign(style, { position: 'fixed', top: `${-at}px`, width: '100%' });
    return () => {
      Object.assign(style, before);
      window.scrollTo({ top: at, behavior: 'instant' });
    };
  });

  $effect(() => {
    if (!open || typeof window === 'undefined') return;
    const visual = window.visualViewport;
    const sync = () => {
      measure();
      if (!visual) return;
      // Below nothing when Safari's own bars meet the keyboard.
      height = Math.max(visual.height, 1);
      top = visual.offsetTop;
      const field = document.activeElement?.matches('input, textarea, select') ?? false;
      keyboard = field && visual.height <= document.documentElement.clientHeight - KEYBOARD;
    };
    untrack(sync);
    window.addEventListener('resize', sync);
    visual?.addEventListener('resize', sync);
    visual?.addEventListener('scroll', sync);
    return () => {
      window.removeEventListener('resize', sync);
      visual?.removeEventListener('resize', sync);
      visual?.removeEventListener('scroll', sync);
    };
  });

  /** One level back; never closes the editor. */
  function escape() {
    const field = document.activeElement;
    if (menu) onmenuclose?.();
    else if (keys) keys = false;
    else if (finding) finder?.stop();
    else if (panel) panel.onclose();
    else if (field instanceof HTMLElement && dialog?.contains(field) && inField(field)) {
      field.blur();
      focusDrawing();
    } else if (!oncommand?.({ type: 'escape' }) && tool !== 'select' && stops.includes('select'))
      ontool('select');
  }

  function letter(command: EditorCommand & { type: 'letter' }): boolean {
    if (command.letter === 'm') {
      onruler?.();
      return !!onruler;
    }
    const value = TOOL_LETTERS[command.letter]?.find((v) => tools.some((t) => t.value === v));
    if (value) ontool(value);
    return !!value;
  }

  /** What the frame does with a key the editor did not take; true when it did something. */
  function own(command: EditorCommand): boolean {
    switch (command.type) {
      case 'undo':
        if (canUndo) onundo();
        return true;
      case 'redo':
        if (canRedo) onredo();
        return true;
      case 'save':
        if (canSave) onsave();
        return true;
      case 'find':
        openFind();
        return !!find;
      case 'help':
        showKeys();
        return true;
      case 'letter':
        return letter(command);
      case 'zoom-in':
        view?.zoomIn();
        return !!view;
      case 'zoom-out':
        view?.zoomOut();
        return !!view;
      case 'zoom-reset':
        view?.fit();
        return !!view;
      case 'digit':
        if (command.digit !== '0') return false;
        view?.fit();
        return !!view;
      case 'turn':
        view?.turnBy(15 * command.dir);
        return !!view;
      case 'nudge': {
        const step = command.large ? PAN.large : PAN.small;
        view?.panBy(command.dx * step, command.dy * step);
        return !!view;
      }
      default:
        return false;
    }
  }

  /** Whether nothing was typed in the field in focus, so it has nothing to undo. */
  let clean = true;
  /** The space bar is down and may still be a tap. */
  let space = false;

  function onkeydown(e: KeyboardEvent) {
    if (!open || behindDialog(document)) return;
    const command = editorCommand(e, { full: true, letters, clean });
    if (!command) return;
    if (command.type === 'escape') {
      // A dialog left to itself closes on Escape.
      e.preventDefault();
      escape();
    } else if (command.type === 'space') {
      space = !e.repeat;
    } else if (command.type === 'save' || command.type === 'find' || command.type === 'help') {
      if (own(command)) e.preventDefault();
    } else if (oncommand?.(command) || own(command)) e.preventDefault();
  }

  function onkeyup(e: KeyboardEvent) {
    if (e.key !== ' ' || !space) return;
    space = false;
    if (open) oncommand?.({ type: 'space' });
  }

  /** A tap on the drawing puts a sheet away, and places nothing. */
  const sheetOpen = $derived((!!panel || keys || finding) && width < 900);
  let tapped: { x: number; y: number } | null = null;

  function closeSheet() {
    if (keys) keys = false;
    else if (finding) finder?.stop();
    else panel?.onclose();
  }

  $effect(() => {
    if (menu && menuList) menuList.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  });

  $effect(() => {
    if (!menu) return;
    return () => {
      if (menuList?.contains(document.activeElement)) focusDrawing();
    };
  });
</script>

<svelte:window
  {onkeydown}
  {onkeyup}
  onpointerdowncapture={(e) => {
    space = false;
    if (menu && !menuList?.contains(e.target as Node)) onmenuclose?.();
  }}
/>

{#snippet actionKeys()}
  {#each actions as action (action.id)}
    {#if action.icon && !action.main}
      <button
        type="button"
        class="dl-key"
        aria-label={action.label}
        title={action.label}
        aria-pressed={action.on}
        disabled={action.off}
        onclick={action.onclick}
      >
        <Icon path={action.icon} />
      </button>
    {:else}
      <button
        type="button"
        class={['dl-chip', { 'dl-main': action.main }]}
        aria-pressed={action.on}
        disabled={action.off}
        onclick={action.onclick}
      >
        {action.label}
      </button>
    {/if}
  {/each}
{/snippet}

{#snippet said()}
  <div class="said" aria-live="polite">
    <p>{@render hint?.()}</p>
  </div>
{/snippet}

<dialog
  bind:this={dialog}
  class={[
    'map-frame',
    layout,
    {
      keyboard,
      finding,
      'only-field': onlyField,
      'panel-right': width >= 900,
      'with-view': view,
    },
  ]}
  aria-label={label}
  style:height={height ? `${height}px` : undefined}
  style:top={height ? `${top}px` : undefined}
  oninput={() => (clean = false)}
  onfocusin={() => (clean = true)}
  oncancel={(e) => {
    e.preventDefault();
    escape();
  }}
  onclose={() => {
    // A second Escape closes a dialog whatever `oncancel` says: open it again.
    if (!open) return;
    dialog?.showModal?.();
    escape();
  }}
>
  {#if open}
    <header class="bar">
      <button type="button" class="dl-key close" aria-label="Close" onclick={onclose}>
        <Icon path={FRAME_ICONS.close} />
      </button>
      <div class="state">
        <p role="status">{status}</p>
        {#if viewHref}<a href={viewHref}>View</a>{/if}
      </div>
      {#if layout === 'side'}{@render said()}{/if}
      <button type="button" class="dl-key" aria-label="Undo" disabled={!canUndo} onclick={onundo}>
        <Icon path={FRAME_ICONS.undo} />
      </button>
      <button type="button" class="dl-key" aria-label="Redo" disabled={!canRedo} onclick={onredo}>
        <Icon path={FRAME_ICONS.redo} />
      </button>
      {#if find}
        <Find
          bind:this={finder}
          {find}
          bind:open={finding}
          field={layout === 'wide'}
          onleave={focusDrawing}
        />
      {/if}
      <button type="button" class="save" disabled={!canSave} onclick={onsave}>{saveLabel}</button>
    </header>
    <div class="drawing" bind:this={drawing} tabindex="-1">
      <Message {message} bind:height={messageHeight} />
      {#if corner}
        <!-- On a phone the message is as wide as the drawing: the button stands under it. -->
        <div
          class="corner"
          style:top="{messageHeight && layout !== 'wide' ? messageHeight + 16 : 8}px"
        >
          {@render corner()}
        </div>
      {/if}
      <div
        class="paper"
        role="presentation"
        onpointerdowncapture={(e) => {
          if (!sheetOpen) return;
          e.stopPropagation();
          tapped = { x: e.clientX, y: e.clientY };
        }}
        onpointerupcapture={(e) => {
          if (!tapped) return;
          e.stopPropagation();
          if (Math.hypot(e.clientX - tapped.x, e.clientY - tapped.y) < 10) closeSheet();
          tapped = null;
        }}
      >
        {@render children()}
      </div>
      {#if view}
        <ViewKeys {view} turns={layout === 'wide'} {ruler} {onruler} />
      {/if}
    </div>
    {#if layout !== 'side'}
      <div class="hint">{@render said()}</div>
      <div class="actions">{@render actionKeys()}</div>
    {/if}
    <div class="strip">
      {@render strip?.()}
      {#if layout === 'side'}<div class="actions">{@render actionKeys()}</div>{/if}
    </div>
    <div
      class="tools"
      role="toolbar"
      aria-label="Tools"
      tabindex="-1"
      aria-orientation={layout === 'side' ? 'vertical' : 'horizontal'}
      onkeydown={moveChoice}
    >
      {#each tools as item (item.value)}
        <button
          type="button"
          class="tool"
          aria-pressed={tool === item.value}
          tabindex={stop === item.value ? 0 : -1}
          onclick={(e) => {
            ontool(item.value);
            if (e.detail) focusDrawing();
          }}
        >
          <Icon path={item.icon} />
          <span>{item.label}</span>
        </button>
      {/each}
      {#if more}
        <button
          type="button"
          class="tool"
          aria-haspopup="dialog"
          tabindex={stop === 'more' ? 0 : -1}
          onclick={() => onmore?.()}
        >
          <Icon path={FRAME_ICONS.more} />
          <span>More</span>
        </button>
      {/if}
    </div>
    {#if keys}
      <Panel title="Keys" onclose={() => (keys = false)}>
        <Keys overlay={tools.some((t) => t.value === 'route')} {letters} onletters={setLetters} />
      </Panel>
    {:else if panel}
      {#key panel.title}
        <Panel title={panel.title} head={panel.head} onclose={panel.onclose}>
          {@render panel.content()}
        </Panel>
      {/key}
    {/if}
    {#if menu && actions.length}
      <div
        bind:this={menuList}
        class="menu"
        role="menu"
        tabindex="-1"
        style:left="min({menu.x}px, 100vw - 208px)"
        style:top="min({menu.y}px, 100vh - {actions.length * 44 + 10}px)"
        onkeydown={moveChoice}
        oncontextmenu={(e) => e.preventDefault()}
      >
        {#each actions as action (action.id)}
          <button
            type="button"
            role={action.on === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={action.on}
            disabled={action.off}
            onclick={() => {
              onmenuclose?.();
              action.onclick();
            }}
          >
            {action.label}
          </button>
        {/each}
      </div>
    {/if}
  {/if}
</dialog>

<style>
  :global(:root:has(dialog.map-frame[open])) {
    overflow: hidden;
  }
  .map-frame {
    position: fixed;
    inset: 0;
    box-sizing: border-box;
    width: 100%;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    border: 0;
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
      env(safe-area-inset-left);
    background: var(--dl-color-bg-elevated);
    color: var(--dl-color-text);
    font-size: var(--dl-text-label);
    overflow: hidden;
    overscroll-behavior: none;
  }
  /* The strip Safari leaves between the frame and the keyboard shows no page. */
  .map-frame::backdrop {
    background: var(--dl-color-bg-elevated);
  }
  .map-frame :global(*) {
    box-sizing: border-box;
  }
  .map-frame[open] {
    display: grid;
    grid-template:
      'bar bar' 52px
      'drawing drawing' minmax(0, 1fr)
      'hint actions' 48px
      'strip strip' 60px
      'tools tools' 56px / minmax(0, 1fr) auto;
  }
  .bar {
    grid-area: bar;
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    padding: 0 6px 0 4px;
    border-bottom: 1px solid var(--dl-color-border-strong);
  }
  .map-frame:not(.finding) .bar {
    touch-action: none;
  }
  .state {
    display: flex;
    flex: 1;
    align-items: center;
    min-width: 0;
    padding-left: 2px;
    line-height: 1.25;
  }
  .state p {
    margin: 0;
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    font-weight: 600;
  }
  .state a {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    color: var(--dl-color-link);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .save {
    flex: none;
    height: 40px;
    margin-left: 4px;
    padding: 0 16px;
    border: 0;
    border-radius: var(--dl-radius);
    background: var(--dl-color-button-bg);
    color: var(--dl-color-button-text) !important;
    font-size: 15px !important;
    font-weight: 600;
  }
  @media (pointer: coarse) {
    .save {
      height: 44px;
    }
  }
  /* Find as a field of its own takes the bar. */
  .finding:not(.wide) .bar > :global(:not(.find)) {
    display: none;
  }
  .drawing {
    grid-area: drawing;
    position: relative;
    min-height: 0;
    overflow: hidden;
    outline: none;
  }
  .paper {
    width: 100%;
    height: 100%;
  }
  .corner {
    position: absolute;
    z-index: 1;
    left: 8px;
  }
  .with-view :global(.view-controls) {
    display: none;
  }
  .hint {
    grid-area: hint;
    display: flex;
    align-items: center;
    min-width: 0;
    padding-left: 12px;
  }
  .said {
    flex: 1;
    min-width: 0;
  }
  .said p {
    margin: 0;
    overflow: hidden;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    line-height: 1.3;
    text-wrap: pretty;
  }
  .actions {
    grid-area: actions;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    padding: 0 6px 0 4px;
  }
  .strip {
    grid-area: strip;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 0 12px 10px;
    overflow: hidden;
  }
  .tools {
    grid-area: tools;
    display: flex;
    border-top: 1px solid var(--dl-color-border-strong);
  }
  .tool {
    flex: 1 1 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-width: 0;
    min-height: 44px;
    padding: 0;
    border: 0;
    border-top: 3px solid transparent;
    background: none;
    font-size: 12px !important;
  }
  .tool[aria-pressed='true'] {
    border-top-color: var(--dl-color-accent2);
    background: var(--dl-color-surface);
    font-weight: 650;
  }
  .menu {
    position: fixed;
    z-index: 4;
    display: flex;
    flex-direction: column;
    width: 200px;
    padding: 4px 0;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
  }
  .menu button {
    min-height: 44px;
    padding: 0 14px;
    border: 0;
    background: none;
    font-size: 14px !important;
    text-align: left;
  }
  .menu button:hover:not(:disabled),
  .menu button:focus-visible {
    background: var(--dl-color-surface);
  }
  @media (pointer: fine) {
    .menu button {
      min-height: 32px;
    }
  }

  .map-frame.wide[open] {
    grid-template:
      'bar bar bar' 52px
      'drawing drawing drawing' minmax(0, 1fr)
      'tools hint actions' 42px
      'tools strip strip' 62px / auto minmax(0, 1fr) auto;
  }
  .wide .tools {
    border-right: 1px solid var(--dl-color-border-strong);
  }
  /* A width, not a flex basis: WebKit sizes the column of the grid by it. */
  .wide .tool {
    flex: none;
    width: 68px;
  }
  .wide .hint,
  .wide .actions {
    border-top: 1px solid var(--dl-color-border-strong);
  }
  .wide .hint {
    padding-left: 16px;
    font-size: 14px;
  }
  .wide .actions {
    padding-right: 16px;
  }
  .wide .strip {
    padding: 0 16px 10px;
  }
  @media (pointer: fine) {
    .wide .actions :global(.dl-chip) {
      height: 32px;
      font-size: 13px !important;
    }
    .wide .actions :global(.dl-key) {
      height: 36px;
    }
    .wide .strip :global(.dl-chip) {
      height: 40px;
    }
  }

  .map-frame.side[open] {
    grid-template:
      'bar tools' 44px
      'drawing tools' minmax(0, 1fr)
      'strip tools' 56px / minmax(0, 1fr) 76px;
  }
  .side .state {
    flex: 0 0 84px;
  }
  .side .bar .said {
    padding: 0 8px;
  }
  .side .strip {
    padding-block: 0;
  }
  .side .strip .actions {
    margin-left: auto;
    padding: 0;
  }
  .side .tools {
    flex-direction: column;
    /* The line at the bottom of the phone is in the middle, so the tools can pass beside it. */
    margin-bottom: calc(-1 * env(safe-area-inset-bottom));
    overflow-y: auto;
    border-top: 0;
    border-left: 1px solid var(--dl-color-border-strong);
  }
  .side .tool {
    flex: 1 0 auto;
    gap: 1px;
    border-top: 0;
    border-left: 3px solid transparent;
    font-size: 11px !important;
  }
  .side .tool :global(svg) {
    width: 19px;
    height: 19px;
  }
  .side .tool[aria-pressed='true'] {
    border-left-color: var(--dl-color-accent2);
  }

  /* The keyboard takes half the screen: the drawing and the field in use keep the rest. */
  .map-frame.keyboard[open] {
    grid-template:
      'bar' 52px
      'drawing' minmax(0, 1fr)
      'strip' 60px / minmax(0, 1fr);
  }
  .map-frame.side.keyboard[open] {
    grid-template:
      'bar' 44px
      'drawing' minmax(0, 1fr)
      'strip' 56px / minmax(0, 1fr);
  }
  .keyboard .tools,
  .keyboard .hint,
  .keyboard .actions,
  .keyboard :global(.view-keys),
  .keyboard :global(.view-controls) {
    display: none;
  }
  .keyboard .strip {
    padding-block: 6px;
    border-top: 1px solid var(--dl-color-border-strong);
  }
  .side.keyboard .strip {
    padding-block: 4px;
  }
  /* 41 px on an iPhone 15 Pro: all of it for what is being typed. */
  .map-frame.side.only-field[open] {
    grid-template: 'strip' minmax(0, 1fr) / minmax(0, 1fr);
    padding-block: 0;
  }
  .map-frame.side.only-field.finding[open] {
    grid-template: 'bar' minmax(0, 1fr) / minmax(0, 1fr);
  }
  .only-field .drawing,
  .only-field:not(.finding) .bar,
  .only-field.finding .strip,
  .only-field .strip > :global(:not(:focus-within)) {
    display: none;
  }
  .only-field .strip > :global(:focus-within) {
    flex: 1 1 auto;
  }
  .only-field .strip > :global(.overlay-strip) {
    align-items: stretch;
  }
  /* No room for a list: the best match stands beside the field. */
  .only-field :global(.panel) {
    display: none;
  }
  .side.only-field .strip {
    align-items: stretch;
    padding-block: 0;
    border-top: 0;
  }
  .only-field .bar {
    border-bottom: 0;
  }
</style>
