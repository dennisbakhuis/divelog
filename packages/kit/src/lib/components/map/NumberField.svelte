<script lang="ts" module>
  /** A number as typed, with a comma or a point; null when empty, undefined when it is none (yet). */
  export function parseNumber(text: string): number | null | undefined {
    const plain = text.trim().replace(',', '.');
    if (!plain) return null;
    const value = Number(plain);
    return Number.isFinite(value) ? value : undefined;
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { digitsWithReturn } from './digits.js';
  import './frame/frame.css';

  let {
    label,
    value,
    of,
    oninput,
    onenter,
    element = $bindable(),
    placeholder = '',
    plain = false,
    lazy = false,
    required = false,
    positive = false,
    framed = false,
    returns = false,
  }: {
    label: string;
    value: number | null;
    /** What the number belongs to; another one starts with its own text. */
    of: string;
    /** Every number as it is typed, so nothing waits for the field to lose the keyboard. */
    oninput: (value: number | null) => void;
    onenter?: () => void;
    element?: HTMLInputElement;
    placeholder?: string;
    /** Takes the look of the form around it. */
    plain?: boolean;
    /** Hands on when the field is left, not while typing. */
    lazy?: boolean;
    /** Cannot be empty: an emptied field gets its number back when it is left. */
    required?: boolean;
    positive?: boolean;
    /** The look of the drawing frame: the label inside the field. */
    framed?: boolean;
    /** On a phone: the keyboard with a Return key, for a field that finishes something. */
    returns?: boolean;
  } = $props();

  const [word, unit] = $derived(label.split(', '));

  let text = $state('');
  let shown = '';
  $effect.pre(() => {
    const key = of;
    const now = value;
    untrack(() => {
      if (key !== shown || (read(text) ?? null) !== now) text = now?.toString() ?? '';
      shown = key;
    });
  });

  // Another thing was tapped while the keyboard stood open: what is typed next replaces its number.
  let held = untrack(() => of);
  $effect(() => {
    if (of === held) return;
    held = of;
    if (framed && element && document.activeElement === element) element.select();
  });

  function read(typed: string): number | null | undefined {
    const next = parseNumber(typed);
    return positive && typeof next === 'number' && next <= 0 ? undefined : next;
  }

  /** The first click takes the whole number, so typing replaces it; a second one sets the caret. */
  let entering = false;
  /** The whole window lost the focus, not this field: what was typed goes on where it was. */
  let away = false;

  function hand() {
    const next = read(text);
    if (next === undefined || next === value || (required && next === null)) return;
    oninput(next);
  }
</script>

<label class={{ number: !plain && !framed, 'dl-field framed': framed }}>
  <span>
    {word}{#if unit}<span class="unit">, {unit}</span>{/if}
  </span>
  <input
    bind:this={element}
    {...digitsWithReturn(returns)}
    autocomplete="off"
    enterkeyhint="done"
    {placeholder}
    value={text}
    data-live={lazy ? undefined : ''}
    aria-invalid={read(text) === undefined || undefined}
    oninput={(e) => {
      text = e.currentTarget.value;
      if (!lazy) hand();
    }}
    onchange={() => {
      if (lazy) hand();
    }}
    onblur={(e) => {
      away = document.activeElement === e.currentTarget;
      if (lazy) hand();
      if (required && !text.trim()) text = value?.toString() ?? '';
    }}
    onpointerdown={(e) => (entering = framed && document.activeElement !== e.currentTarget)}
    onfocus={(e) => {
      if (framed && !away) e.currentTarget.select();
      away = false;
    }}
    onmouseup={(e) => {
      if (entering) e.preventDefault();
      entering = false;
    }}
    onkeydown={(e) => {
      if (e.key !== 'Enter' || plain) return;
      e.preventDefault();
      if (onenter) onenter();
      else e.currentTarget.blur();
    }}
  />
</label>

<style>
  .number {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    /* On the label: the forms around it make every input as wide as its place. */
    flex: 0 0 96px;
    min-width: 0;
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
  .number input {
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
  .framed {
    flex: 0 0 var(--dl-field-width, 96px);
  }
  :global(.map-frame.wide) .framed {
    flex-basis: var(--dl-field-width, 110px);
  }
  label:not(.framed) input[aria-invalid='true'] {
    border-color: var(--dl-color-error);
  }
</style>
