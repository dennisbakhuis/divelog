<script lang="ts">
  import { untrack } from 'svelte';
  import './frame.css';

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
    value: string;
    /** What the text belongs to; another one starts with its own. */
    of: string;
    /** Every text as it is typed, so nothing waits for the field to lose the keyboard. */
    oninput: (value: string) => void;
    onenter?: () => void;
    element?: HTMLInputElement;
    placeholder?: string;
  } = $props();

  let text = $state('');
  let shown = '';
  /** As it was when the typing began: from there on back, undo is the drawing's. */
  let before = $state('');
  $effect.pre(() => {
    const key = of;
    const now = value;
    untrack(() => {
      if (key !== shown || text.trim() !== now.trim()) text = now;
      shown = key;
    });
  });
</script>

<label class="dl-field text">
  <span>{label}</span>
  <input
    bind:this={element}
    type="text"
    autocomplete="off"
    enterkeyhint="done"
    {placeholder}
    value={text}
    data-live={text === before ? '' : undefined}
    onfocus={() => (before = text)}
    oninput={(e) => {
      text = e.currentTarget.value;
      oninput(text);
    }}
    onkeydown={(e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      e.currentTarget.blur();
      onenter?.();
    }}
  />
</label>

<style>
  .text {
    flex: 1 1 0;
  }
  :global(.map-frame.wide) .text {
    flex: 0 0 var(--dl-field-width, 220px);
  }
</style>
