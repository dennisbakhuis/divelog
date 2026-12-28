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
  let {
    label,
    value,
    of,
    oninput,
    onenter,
    element = $bindable(),
    placeholder = '',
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
  } = $props();

  let text = $state('');
  let shown = '';
  $effect.pre(() => {
    const key = of;
    if (key !== shown || (parseNumber(text) ?? null) !== value) text = value?.toString() ?? '';
    shown = key;
  });
</script>

<label class="number">
  <span>{label}</span>
  <input
    bind:this={element}
    type="text"
    inputmode="decimal"
    autocomplete="off"
    enterkeyhint="done"
    {placeholder}
    value={text}
    oninput={(e) => {
      text = e.currentTarget.value;
      const next = parseNumber(text);
      if (next !== undefined && next !== value) oninput(next);
    }}
    onkeydown={(e) => {
      if (e.key !== 'Enter') return;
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
  input {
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
</style>
