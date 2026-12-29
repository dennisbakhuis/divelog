<script lang="ts" module>
  /** Phones, upright and on their side: the editors fill the screen there. */
  export const PHONE_QUERY = '(max-width: 700px), (pointer: coarse) and (max-height: 500px)';

  export interface FrameTool {
    value: string;
    label: string;
    icon: string;
  }

  /** 24 × 24 outlines, one per tool or action; both editors use the same ones. */
  export const FRAME_ICONS = {
    select: 'M6 3l12 9-5.5 1.2L9.5 19z',
    point: 'M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10M12 2v3M12 19v3M2 12h3M19 12h3',
    line: 'M4 18l5-9 6 5 5-9',
    connect: 'M5 20a2 2 0 1 0 0-4a2 2 0 1 0 0 4M19 8a2 2 0 1 0 0-4a2 2 0 1 0 0 4M6.5 16.5l11-9',
    area: 'M5 8l8-4 7 7-4 9H6z',
    object: 'M12 5a2 2 0 1 0 0-4a2 2 0 1 0 0 4M12 5v17M5 13c0 5 3 9 7 9s7-4 7-9M8 9h8',
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
    redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
    close: 'M6 6l12 12M18 6L6 18',
    route:
      'M5 19a2 2 0 1 0 0-4a2 2 0 1 0 0 4M19 9a2 2 0 1 0 0-4a2 2 0 1 0 0 4M7 17h8a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h8',
    turn: 'M7 21V9a5 5 0 0 1 10 0v7M13 12l4 4 4-4',
    pin: 'M12 22s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12zM12 12a2 2 0 1 0 0-4a2 2 0 1 0 0 4',
    delete: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  } as const;
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { untrack } from 'svelte';
  import { inField } from '#lib/core/ui/editor-keys.js';

  let {
    open,
    label,
    status,
    message = '',
    signIn = '',
    tools,
    tool,
    ontool,
    canUndo,
    canRedo,
    onundo,
    onredo,
    closeLabel,
    onclose,
    saveLabel,
    canSave,
    onsave,
    sheetOpen = $bindable(false),
    sheetLabel = 'Details',
    children,
    hint,
    strip,
    sheet,
  }: {
    open: boolean;
    label: string;
    /** Whether the work is saved, in a word or two. */
    status: string;
    /** Something that went wrong, said over the drawing. */
    message?: string;
    /** Where to sign in again; opens beside the drawing, so the work stays. */
    signIn?: string;
    tools: FrameTool[];
    tool: string;
    ontool: (value: string) => void;
    canUndo: boolean;
    canRedo: boolean;
    onundo: () => void;
    onredo: () => void;
    closeLabel: string;
    onclose: () => void;
    saveLabel: string;
    canSave: boolean;
    onsave: () => void;
    sheetOpen?: boolean;
    sheetLabel?: string;
    /** The drawing. */
    children: Snippet;
    /** The next step, in one line. */
    hint: Snippet;
    /** The fields of what is selected. */
    strip: Snippet;
    sheet?: Snippet;
  } = $props();

  /** The message that was put away; the next one shows again, also with the same words. */
  let read = $state('');
  $effect(() => {
    if (!message) read = '';
  });

  let dialog = $state<HTMLDialogElement>();
  let drawing = $state<HTMLDivElement>();
  /** What the keyboard and the address bar leave of the screen. */
  let height = $state(0);
  let top = $state(0);
  let keyboard = $state(false);
  /** The keyboard on a phone on its side leaves two or three rows: the field comes first. */
  const tight = $derived(keyboard && height < 240);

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
        drawing?.focus({ preventScroll: true });
      } else {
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
    const view = window.visualViewport;
    if (!view) return;
    const sync = () => {
      // Below nothing when Safari's own bars meet the keyboard.
      height = Math.max(view.height, 1);
      top = view.offsetTop;
      const field = document.activeElement?.matches('input, textarea, select') ?? false;
      // Not innerHeight: Safari on an iPhone shrinks that together with the keyboard.
      keyboard = field && view.height < document.documentElement.clientHeight - 100;
    };
    sync();
    view.addEventListener('resize', sync);
    view.addEventListener('scroll', sync);
    return () => {
      view.removeEventListener('resize', sync);
      view.removeEventListener('scroll', sync);
    };
  });
</script>

{#snippet icon(path: string)}
  <svg
    viewBox="0 0 24 24"
    width="22"
    height="22"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
{/snippet}

<dialog
  bind:this={dialog}
  class={['map-frame', { keyboard, tight, 'only-field': tight && height < 92 }]}
  aria-label={label}
  style:height={height ? `${height}px` : undefined}
  style:top={height ? `${top}px` : undefined}
  oncancel={(e) => {
    e.preventDefault();
    // Escape in a field leaves the field first.
    const field = document.activeElement;
    if (field instanceof HTMLElement && dialog?.contains(field) && inField(field)) field.blur();
    else if (sheetOpen) sheetOpen = false;
    else onclose();
  }}
  onclose={() => {
    // A second Escape closes a dialog whatever `oncancel` says: open it again, then ask.
    if (!open) return;
    dialog?.showModal?.();
    onclose();
  }}
>
  {#if open}
    <header class="bar">
      <button type="button" class="key" aria-label={closeLabel} onclick={onclose}>
        {@render icon(FRAME_ICONS.close)}
      </button>
      <p class="status" role="status">{status}</p>
      <button type="button" class="key" aria-label="Undo" disabled={!canUndo} onclick={onundo}>
        {@render icon(FRAME_ICONS.undo)}
      </button>
      <button type="button" class="key" aria-label="Redo" disabled={!canRedo} onclick={onredo}>
        {@render icon(FRAME_ICONS.redo)}
      </button>
      <button type="button" class="save" disabled={!canSave} onclick={onsave}>{saveLabel}</button>
    </header>
    <div class="drawing" bind:this={drawing} tabindex="-1">
      {@render children()}
      {#if message && message !== read}
        <div class="message">
          <p role="alert">
            {message}{#if signIn}<a href={signIn} target="_blank" rel="noopener">Sign in</a>{/if}
          </p>
          <button
            type="button"
            class="key"
            aria-label="Hide the message"
            onclick={() => (read = message)}
          >
            {@render icon(FRAME_ICONS.close)}
          </button>
        </div>
      {/if}
    </div>
    <p class="hint" aria-live="polite">{@render hint()}</p>
    <div class="strip">{@render strip()}</div>
    <div class="tools" role="toolbar" aria-label="Tools">
      {#each tools as item (item.value)}
        <button
          type="button"
          class="tool"
          aria-pressed={tool === item.value}
          onclick={() => ontool(item.value)}
        >
          {@render icon(item.icon)}
          <span>{item.label}</span>
        </button>
      {/each}
      {#if sheet}
        <button
          type="button"
          class="tool"
          aria-expanded={sheetOpen}
          onclick={() => (sheetOpen = !sheetOpen)}
        >
          {@render icon(FRAME_ICONS.more)}
          <span>More</span>
        </button>
      {/if}
    </div>
    {#if sheet && sheetOpen}
      <section class="sheet" aria-label={sheetLabel}>
        <header>
          <h2>{sheetLabel}</h2>
          <button
            type="button"
            class="key"
            aria-label="Close {sheetLabel.toLowerCase()}"
            onclick={() => (sheetOpen = false)}
          >
            {@render icon(FRAME_ICONS.close)}
          </button>
        </header>
        <div class="sheet-body">{@render sheet()}</div>
      </section>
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
      'bar' auto
      'drawing' minmax(0, 1fr)
      'hint' auto
      'strip' auto
      'tools' auto / minmax(0, 1fr);
  }
  .bar {
    grid-area: bar;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    touch-action: none;
  }
  .status {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--dl-text-label);
  }
  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
    touch-action: manipulation;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .key {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: var(--dl-radius);
    background: none;
  }
  .save {
    flex: none;
    min-height: 44px;
    padding: 0 16px;
    border: 0;
    border-radius: var(--dl-radius);
    background: var(--dl-color-button-bg);
    color: var(--dl-color-button-text);
    font-weight: 600;
  }
  .drawing {
    grid-area: drawing;
    position: relative;
    min-height: 0;
    outline: none;
  }
  .message {
    position: absolute;
    inset: 8px 8px auto;
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    padding: 2px 2px 2px 12px;
    border-radius: var(--dl-radius);
    background: var(--dl-color-error);
    color: var(--dl-color-bg);
  }
  .message p {
    margin: 0;
    padding: 9px 0;
  }
  .message a {
    display: flex;
    align-items: center;
    min-height: 44px;
    color: inherit;
    font-weight: 600;
  }
  .hint {
    grid-area: hint;
    display: flex;
    align-items: center;
    min-height: 40px;
    margin: 0;
    padding: 2px 12px;
    font-size: var(--dl-text-label);
    line-height: 1.3;
  }
  .strip {
    grid-area: strip;
    display: flex;
    align-items: flex-end;
    gap: 8px;
    min-height: 72px;
    padding: 0 12px 6px;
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
    gap: 2px;
    min-width: 0;
    min-height: 54px;
    padding: 4px 0;
    border: 0;
    border-top: 3px solid transparent;
    background: none;
    font-size: 12px;
  }
  .tool[aria-pressed='true'] {
    border-top-color: var(--dl-color-accent2);
    background: var(--dl-color-surface);
    font-weight: 600;
  }
  .sheet {
    position: absolute;
    inset: auto 0 0;
    max-height: 80%;
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--dl-color-border-strong);
    background: var(--dl-color-bg-elevated);
    box-shadow: var(--dl-shadow-md);
  }
  .sheet header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 8px 4px 16px;
  }
  .sheet h2 {
    margin: 0;
    font-size: var(--dl-text-body);
  }
  .sheet-body {
    min-height: 0;
    padding: 0 16px calc(16px + env(safe-area-inset-bottom));
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* The keyboard takes half the screen: the drawing and the field in use keep the rest. */
  .keyboard .tools,
  .keyboard .hint {
    display: none;
  }
  /* They would cover a third of the drawing that is left; they are back with the keyboard gone. */
  .keyboard :global(.view-controls),
  .tight .drawing,
  .only-field .bar {
    display: none;
  }
  @media (max-height: 500px) {
    .map-frame[open] {
      grid-template:
        'bar tools' auto
        'drawing tools' minmax(0, 1fr)
        'strip tools' auto / minmax(0, 1fr) 76px;
    }
    .bar {
      padding-block: 0;
    }
    /* Beside the state in the top bar, so the drawing keeps the height. */
    .hint {
      position: absolute;
      top: env(safe-area-inset-top);
      left: calc(env(safe-area-inset-left) + 170px);
      right: calc(env(safe-area-inset-right) + 270px);
      height: 44px;
    }
    .status {
      flex: none;
      width: 110px;
    }
    .bar :global(.key[aria-label='Undo']) {
      margin-left: auto;
    }
    .strip {
      min-height: 52px;
      align-items: center;
      padding-block: 4px;
    }
    .strip :global(.number),
    .strip :global(.name),
    .strip :global(.note) {
      flex-direction: row;
      align-items: center;
      gap: 6px;
    }
    .tools {
      flex-direction: column;
      /* The line at the bottom of the phone is in the middle, so the tools can pass beside it. */
      margin-bottom: calc(-1 * env(safe-area-inset-bottom));
      overflow-y: auto;
      border-top: 0;
      border-left: 1px solid var(--dl-color-border-strong);
    }
    .tool {
      flex: 1 0 auto;
      min-height: 44px;
      padding: 0;
      border-top: 0;
      border-left: 3px solid transparent;
    }
    .tool[aria-pressed='true'] {
      border-left-color: var(--dl-color-accent2);
    }
    .map-frame.tight[open] {
      grid-template:
        'bar' auto
        'strip' minmax(0, 1fr) / minmax(0, 1fr);
    }
    /* 41 px on an iPhone 15 Pro: all of it for what is being typed. */
    .map-frame.only-field[open] {
      grid-template: 'strip' minmax(0, 1fr) / minmax(0, 1fr);
      padding-block: 0;
    }
    .only-field .strip {
      min-height: 0;
      padding-block: 0;
      align-items: stretch;
    }
    .only-field .strip :global(:is(button:not(.find button), label:not(:focus-within))) {
      display: none;
    }
    /* No room for a list above the field: the best match stands beside it. */
    .only-field .strip :global(.find) {
      flex-direction: row-reverse;
      gap: 8px;
    }
    .only-field .strip :global(.find ul) {
      position: static;
      flex: 0 1 45%;
    }
    .only-field .strip :global(.find li) {
      height: 100%;
    }
    .only-field .strip :global(.find li:not(:first-child)) {
      display: none;
    }
    .only-field .strip :global(.find li button) {
      min-height: 0;
      height: 100%;
    }
    .only-field .strip :global(input) {
      min-height: 0;
      height: 100%;
    }
  }
</style>
