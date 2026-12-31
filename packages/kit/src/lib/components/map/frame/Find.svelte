<script lang="ts">
  import { tick } from 'svelte';
  import { findItems } from '#lib/core/ui/find.js';
  import Icon from './Icon.svelte';
  import { FRAME_ICONS } from './icons.js';
  import Panel from './Panel.svelte';
  import type { FindItem, FrameFind } from './types.js';
  import './frame.css';

  let {
    find,
    open = $bindable(false),
    field = false,
    onleave,
  }: {
    find: FrameFind;
    /** The results show; without `field` the bar holds nothing but Find. */
    open?: boolean;
    /** Always a field in the bar, on a wide screen; otherwise an icon that becomes one. */
    field?: boolean;
    /** Find is done with the keys: the drawing takes them again. */
    onleave: () => void;
  } = $props();

  const uid = $props.id();
  let query = $state('');
  let active = $state(0);
  let input = $state<HTMLInputElement>();
  let root = $state<HTMLDivElement>();

  const found = $derived(open ? findItems(find.items, query) : []);

  $effect(() => {
    if (!open) query = '';
    active = 0;
  });

  /** Open and type in it, within the tap, so a phone shows its keyboard. */
  export async function start() {
    open = true;
    if (!input) await tick();
    input?.focus({ preventScroll: true });
    input?.select();
  }

  export function stop() {
    open = false;
    query = '';
    input?.blur();
    onleave();
  }

  function pick(item: FindItem, enter: boolean) {
    stop();
    find.onpick(item, { enter });
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const item = found[active] ?? found[0];
      if (item) pick(item, true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!found.length) return;
      active = (active + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length;
      root?.querySelector(`#${uid}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
    }
  }
</script>

<div
  bind:this={root}
  class={['find', { open, field }]}
  onfocusout={(e) => {
    const to = e.relatedTarget;
    if (field && to instanceof Node && !root?.contains(to)) open = false;
  }}
>
  {#if field || open}
    <label class="box">
      <Icon path={FRAME_ICONS.find} />
      <input
        bind:this={input}
        type="search"
        role="combobox"
        aria-label="Find"
        aria-expanded={open}
        aria-controls="{uid}-list"
        aria-activedescendant={found.length ? `${uid}-${active}` : undefined}
        autocomplete="off"
        autocorrect="off"
        spellcheck="false"
        enterkeyhint="search"
        placeholder="Find"
        bind:value={query}
        oninput={() => {
          open = true;
          active = 0;
        }}
        onfocus={() => (open = true)}
        {onkeydown}
      />
      {#if field}<kbd>⌘F</kbd>{/if}
    </label>
    {#if query && found[0]}
      <button type="button" class="dl-chip best" onclick={() => pick(found[0], false)}>
        {found[0].name}
      </button>
    {/if}
    {#if !field}
      <button type="button" class="dl-key" aria-label="Close find" onclick={stop}>
        <Icon path={FRAME_ICONS.close} />
      </button>
    {/if}
    {#if open}
      <Panel title="Find" restore={false} onclose={stop}>
        <ul id="{uid}-list" role="listbox" aria-label="Results">
          {#each found as item, i (item.id)}
            <li
              id="{uid}-{i}"
              role="option"
              aria-selected={i === active}
              onpointerdown={(e) => e.preventDefault()}
              onclick={() => pick(item, false)}
              onkeydown={(e) => e.key === 'Enter' && pick(item, true)}
            >
              <svg viewBox="-16 -16 32 32" aria-hidden="true">{@render item.sign?.()}</svg>
              <span class="name">{item.name}</span>
              <span class="about">{item.about}</span>
            </li>
          {/each}
        </ul>
        {#if !found.length}<p role="status">Nothing by that name.</p>{/if}
      </Panel>
    {/if}
  {:else}
    <button type="button" class="dl-key" aria-label="Find" onclick={start}>
      <Icon path={FRAME_ICONS.find} />
    </button>
  {/if}
</div>

<style>
  .find {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
  }
  .find.open:not(.field) {
    flex: 1;
    min-width: 0;
  }
  :global(:is(.map-frame, #map-frame)) .box {
    flex-direction: row;
    color: var(--dl-color-text-muted);
  }
  :global(:is(.map-frame, #map-frame)) .box input {
    width: 100%;
    min-height: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    font-size: 16px;
  }
  .box {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    min-width: 0;
    height: 44px;
    margin: 0;
    padding: 0 10px;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    background: var(--dl-color-bg);
    color: var(--dl-color-text-muted);
  }
  .box:focus-within {
    border: 2px solid var(--dl-color-accent2);
    padding: 0 9px;
  }
  .box :global(svg) {
    flex: none;
    width: 18px;
    height: 18px;
  }
  .field .box {
    flex: none;
    width: 300px;
    margin: 0 8px 0 4px;
  }
  .box input {
    width: 100%;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    color: var(--dl-color-text);
    font: inherit;
    font-size: 16px;
  }
  .box input::-webkit-search-cancel-button {
    display: none;
  }
  .box input::placeholder {
    color: var(--dl-color-text-muted);
  }
  kbd {
    padding: 1px 4px;
    border: 1px solid var(--dl-color-border-control);
    border-radius: var(--dl-radius);
    font: 500 11px var(--dl-font-body);
  }
  @media (pointer: fine) {
    .field .box {
      height: 36px;
    }
  }
  @media (pointer: coarse) {
    kbd {
      display: none;
    }
  }
  .best {
    display: none;
  }
  :global(.map-frame.only-field) .best {
    display: inline-flex;
    max-width: 45%;
    height: 44px;
    overflow: hidden;
  }
  ul {
    margin: 0 -16px;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 4px 16px;
    cursor: pointer;
    font-size: var(--dl-text-small);
  }
  li[aria-selected='true'] {
    background: var(--dl-color-surface);
  }
  li svg {
    flex: none;
    width: 26px;
    height: 26px;
    overflow: visible;
  }
  .name {
    flex: 1;
    min-width: 0;
  }
  .about {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
  }
  p {
    margin: 8px 0;
  }
</style>
