<script lang="ts">
  import type { Attachment } from '#lib/core/dive/types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';

  let { items, kind }: { items: Attachment[]; kind: 'photo' | 'scan' | 'map' } = $props();
  let open = $state<Attachment | null>(null);

  function src(a: Attachment, variant: string): string {
    return a.variants[variant] ?? a.url;
  }

  function nameOf(a: Attachment, index: number): string {
    return a.caption || a.original_name || `${index + 1} of ${items.length}`;
  }
</script>

<div class={['gallery', { single: items.length === 1, scans: kind === 'scan' }]}>
  {#each items as item, index (item.id)}
    {#if item.mime.startsWith('image/')}
      <button
        type="button"
        class="thumb"
        onclick={() => (open = item)}
        aria-label="Open {kind} {nameOf(item, index)}"
      >
        <img
          src={src(item, kind === 'scan' ? 'w800' : 'thumb')}
          alt={item.caption}
          loading="lazy"
          width={item.width ?? undefined}
          height={item.height ?? undefined}
        />
        {#if item.caption}<span class="caption">{item.caption}</span>{/if}
      </button>
    {:else}
      <a class="thumb file" href={item.url} target="_blank" rel="noopener">
        <span>{item.original_name || item.mime}</span>
        {#if item.caption}<span class="caption">{item.caption}</span>{/if}
      </a>
    {/if}
  {/each}
</div>

<Dialog
  bind:open={() => open !== null, (v) => !v && (open = null)}
  label={open?.caption || 'Image'}
  size="full"
  bare
  class="lightbox"
>
  {#if open}
    <figure>
      <img src={src(open, 'w1600')} alt={open.caption} />
      {#if open.caption}<figcaption>{open.caption}</figcaption>{/if}
    </figure>
  {/if}
</Dialog>

<style>
  .gallery {
    display: grid;
    gap: 10px;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  }
  .gallery.single,
  .gallery.scans {
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  }
  .thumb {
    position: relative;
    display: block;
    padding: 0;
    border: 1px solid var(--dl-color-border);
    border-radius: var(--dl-radius);
    overflow: hidden;
    background: var(--dl-color-surface);
    aspect-ratio: 4 / 3;
    cursor: zoom-in;
  }
  .scans .thumb {
    aspect-ratio: auto;
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .scans .thumb img {
    display: block;
    height: auto;
    object-fit: contain;
  }
  .file {
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-small);
    padding: 16px;
  }
  .caption {
    position: absolute;
    inset: auto 0 0;
    padding: 6px 10px;
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text);
    background: linear-gradient(
      transparent,
      color-mix(in srgb, var(--dl-c-abyss) 88%, transparent)
    );
    text-align: left;
  }
  .scans .caption {
    position: static;
    display: block;
    background: none;
  }
  :global(.dl-dialog.lightbox .dl-dialog-content) {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  figure {
    position: relative;
    margin: 0;
    max-width: min(1400px, 100%);
    max-height: 100%;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  figure img {
    max-height: 85vh;
    max-width: 100%;
    object-fit: contain;
    border-radius: var(--dl-radius);
  }
  figcaption {
    color: var(--dl-color-text-muted);
    text-align: center;
    font-size: var(--dl-text-small);
  }
</style>
