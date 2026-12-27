<script lang="ts">
  import type { Snippet } from 'svelte';

  export type OwnerAction = { label: string; href: string; external?: boolean };

  let {
    edit,
    actions = [],
    note = null,
    compact = false,
    newDiveHref = null,
    children,
  }: {
    /** The primary link: the editor page of the thing shown. */
    edit: OwnerAction;
    /** Secondary links, e.g. the maps editor of a site. */
    actions?: OwnerAction[];
    /** A short muted remark, e.g. "no route on the map yet". */
    note?: string | null;
    /** Inline links without the dashed box, for a nav row; a note stays muted italic text. */
    compact?: boolean;
    /** "+ New dive", prefilled for the page shown: `urls.admin.newDive({ site })`. */
    newDiveHref?: string | null;
    children?: Snippet;
  } = $props();
</script>

<div class={['owner-bar', { compact }]} role="group" aria-label="Owner actions">
  <a
    class={compact ? 'owner-link' : 'dl-btn dl-btn-ghost dl-btn-sm'}
    href={edit.href}
    target={edit.external ? '_blank' : undefined}
    rel={edit.external ? 'noopener' : undefined}
  >
    <svg class="icon" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2 10 L2.5 7.5 L8 2 L10 4 L4.5 9.5 Z M7 3 L9 5" />
    </svg>{edit.label}
  </a>
  {#each actions as action (action.href)}
    <a
      class={compact ? 'owner-link' : 'dl-btn dl-btn-ghost dl-btn-sm'}
      href={action.href}
      target={action.external ? '_blank' : undefined}
      rel={action.external ? 'noopener' : undefined}
    >
      {action.label}
    </a>
  {/each}
  {#if newDiveHref}
    <a class={compact ? 'owner-link' : 'dl-btn dl-btn-ghost dl-btn-sm'} href={newDiveHref}>
      + New dive
    </a>
  {/if}
  {#if note}<span class="note">{note}</span>{/if}
  {#if children}{@render children()}{/if}
</div>

<style>
  .owner-bar {
    display: flex;
    gap: 10px;
    align-items: center;
    flex-wrap: wrap;
    margin: 16px 0 0;
    padding: 10px 12px;
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
  }
  .note {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .owner-bar.compact {
    gap: 4px 12px;
    margin: 0;
    padding: 0;
    border: none;
    border-radius: 0;
  }
  .icon {
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-right: 6px;
    vertical-align: -1px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linejoin: round;
  }
  .owner-link {
    display: inline-flex;
    align-items: center;
    min-height: var(--dl-tap-min, 44px);
    color: var(--dl-color-link);
    text-decoration: none;
    white-space: nowrap;
  }
  .owner-link:hover {
    color: var(--dl-color-link-hover);
    text-decoration: underline;
  }
  .compact .note {
    font-size: var(--dl-text-label);
    font-style: italic;
    white-space: nowrap;
  }
</style>
