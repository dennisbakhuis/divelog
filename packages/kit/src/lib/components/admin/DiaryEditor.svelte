<script lang="ts">
  import { tick } from 'svelte';
  import type { FieldControlProps } from '#lib/components/ui/Field.svelte';
  import {
    DIARY_PROMPTS,
    boldEdit,
    factsLine,
    lineEdit,
    momentLine,
    promptEdit,
    usedPrompts,
    wordCount,
    type DiveFacts,
    type TextEdit,
  } from '#lib/core/admin/diary.js';
  import { joinProvenance, splitProvenance } from '#lib/core/dive/format.js';
  import type { ProfileSample } from '#lib/core/dive/types.js';

  let {
    value = $bindable(),
    control,
    facts,
    profile = null,
    hidden = false,
  }: {
    /** The dive's text, with the line about its source as the last paragraph. */
    value: string;
    control: FieldControlProps;
    /** What the form knows about the dive, for "Dive facts". */
    facts: DiveFacts;
    /** The depth profile, which gives a moment its depth. */
    profile?: ProfileSample[] | null;
    hidden?: boolean;
  } = $props();

  let area = $state<HTMLTextAreaElement>();
  let minute = $state('');
  let asking = $state(false);
  let minuteField = $state<HTMLInputElement>();

  const parts = $derived(splitProvenance(value));
  const used = $derived(usedPrompts(parts.story));
  const words = $derived(wordCount(parts.story));
  const line = $derived(factsLine(facts));
  const minutes = $derived(minute.trim() === '' ? null : Number(minute.replace(',', '.')));
  const validMinute = $derived(minutes !== null && Number.isFinite(minutes) && minutes >= 0);

  function write(story: string) {
    value = joinProvenance(story, parts.provenance);
  }

  /** Change the text as if it was typed, so the browser's own undo takes the helper back too. */
  function apply(edit: TextEdit) {
    if (!area) return;
    area.focus();
    if (edit.insert || edit.from !== edit.to) {
      area.setSelectionRange(edit.from, edit.to);
      const typed =
        typeof document.execCommand === 'function' &&
        document.execCommand('insertText', false, edit.insert);
      if (!typed) area.setRangeText(edit.insert, edit.from, edit.to, 'end');
      write(area.value);
    }
    area.setSelectionRange(edit.cursor, edit.cursor);
  }

  function selection(): [number, number] {
    return area ? [area.selectionStart, area.selectionEnd] : [0, 0];
  }

  async function ask() {
    asking = !asking;
    if (!asking) return;
    await tick();
    minuteField?.focus();
  }

  function addMoment() {
    if (!area || minutes === null || !validMinute) return;
    apply(lineEdit(area.value, selection()[1], momentLine(minutes, profile)));
    minute = '';
    asking = false;
  }

  /** A tap on a helper keeps the cursor, and on a phone the keyboard, where they are. */
  function keepFocus(event: PointerEvent) {
    event.preventDefault();
  }
</script>

{#if !hidden}
  <div class="helpers">
    <div class="row" role="group" aria-label="Parts of the diary">
      {#each DIARY_PROMPTS as prompt (prompt.heading)}
        <button
          type="button"
          class={['chip', { used: used.has(prompt.heading) }]}
          title={prompt.hint}
          onpointerdown={keepFocus}
          onclick={() => apply(promptEdit(parts.story, prompt.heading))}
        >
          {used.has(prompt.heading) ? '' : '+ '}{prompt.heading}
        </button>
      {/each}
    </div>
    <div class="row" role="group" aria-label="Writing helpers">
      <button
        type="button"
        class="tool"
        onpointerdown={keepFocus}
        onclick={() => apply(boldEdit(parts.story, ...selection()))}
      >
        Bold
      </button>
      <button
        type="button"
        class="tool"
        onpointerdown={keepFocus}
        onclick={() => apply(lineEdit(parts.story, selection()[1], '- '))}
      >
        List item
      </button>
      <button
        type="button"
        class="tool"
        disabled={!line}
        onpointerdown={keepFocus}
        onclick={() => apply(lineEdit(parts.story, selection()[1], line))}
      >
        Dive facts
      </button>
      <button type="button" class="tool" aria-expanded={asking} onclick={ask}>Moment</button>
    </div>
    {#if asking}
      <div class="moment">
        <label for="{control.id}-minute">Minute of the dive</label>
        <input
          bind:this={minuteField}
          id="{control.id}-minute"
          class="dl-input"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          bind:value={minute}
          onkeydown={(event) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            addMoment();
          }}
        />
        <button type="button" class="tool" disabled={!validMinute} onclick={addMoment}>
          Add
        </button>
        <span class="muted">
          {profile?.length ? 'The depth comes from the profile.' : 'This dive has no profile.'}
        </span>
      </div>
    {/if}
  </div>
{/if}
<textarea
  {...control}
  {hidden}
  bind:this={area}
  class="diary"
  rows="12"
  placeholder="Write freely, or pick a part above to start with."
  value={parts.story}
  oninput={(event) => write(event.currentTarget.value)}></textarea>
<p class="muted foot">
  {words}
  {words === 1 ? 'word' : 'words'} · shown on the dive page{parts.provenance
    ? ` · ${parts.provenance}`
    : ''}
</p>

<style>
  .helpers {
    position: sticky;
    top: var(--dl-admin-bar-h, 0px);
    z-index: 1;
    display: grid;
    gap: 6px;
    padding: 6px 0;
    background: var(--dl-color-surface);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chip,
  .tool {
    min-height: 32px;
    padding: 0 12px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    background: none;
    color: var(--dl-color-text);
    font: inherit;
    font-size: var(--dl-text-label);
    white-space: nowrap;
    cursor: pointer;
  }
  .chip.used {
    border-color: var(--dl-color-accent2);
  }
  .tool:disabled {
    color: var(--dl-color-text-muted);
    cursor: default;
  }
  .moment {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .moment input {
    width: 6em;
  }
  .diary {
    width: 100%;
    min-height: 16em;
    field-sizing: content;
    line-height: 1.6;
  }
  .muted {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  .foot {
    margin: 4px 0 0;
  }
  @media (pointer: coarse), (max-width: 700px) {
    .row {
      flex-wrap: nowrap;
      overflow-x: auto;
    }
    .chip,
    .tool,
    .moment input {
      min-height: 44px;
    }
  }
</style>
