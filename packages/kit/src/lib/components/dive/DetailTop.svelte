<script lang="ts">
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import OwnerBar, { type OwnerAction } from '#lib/components/shell/OwnerBar.svelte';
  import { backHref } from '#lib/core/dive/back.js';
  import { stateFrom } from './follow';

  let {
    back,
    label = 'Page navigation',
    owner = null,
    onBackTo,
    children,

    /** The link back to the list this page belongs to. */
    /** Accessible name of the navigation landmark; unique on the page. */
    /** Owner links, rendered inline after the back link; null for visitors. */
    /**
     * Told where the back link points: `back.href` or the filtered list the
     * visitor came from, to hand the same list on to the next page.
     */
    /** Whatever sits on the right, e.g. a prev / next pager. */
  }: {
    back: { href: string; label: string };
    label?: string;
    owner?: {
      edit: OwnerAction;
      actions?: OwnerAction[];
      note?: string | null;
    } | null;
    onBackTo?: (href: string) => void;
    children?: Snippet;
  } = $props();

  let navigatedFrom = $state<URL | null>(null);
  let referrer = $state<string | null>(null);
  let mounted = $state(false);

  afterNavigate(({ from, shallow, type }) => {
    if (shallow && type === 'goto') return;

    navigatedFrom = from?.url ?? null;
  });

  onMount(() => {
    referrer = document.referrer || null;
    mounted = true;
  });

  const href = $derived(
    mounted
      ? backHref(back.href, {
          stateFrom: stateFrom(page.state),
          navigatedFrom,
          referrer,
          origin: page.url.origin,
        })
      : back.href,
  );

  $effect(() => {
    onBackTo?.(href);
  });
</script>

<nav class="detail-top" aria-label={label}>
  <span class="left">
    <a class="back" {href}><span aria-hidden="true">←</span> {back.label}</a>
    {#if owner}
      <OwnerBar compact edit={owner.edit} actions={owner.actions ?? []} note={owner.note ?? null} />
    {/if}
  </span>
  {#if children}<span class="right">{@render children()}</span>{/if}
</nav>

<style>
  .detail-top {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 8px 16px;
    font-size: var(--dl-text-small);
    margin-bottom: 28px;
  }
  .left,
  .right {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px 20px;
    min-width: 0;
  }
  .right {
    justify-content: flex-end;
  }
  .back {
    text-decoration: none;
    color: var(--dl-color-text-muted);
  }
  .back:hover {
    color: var(--dl-color-link-hover);
  }
</style>
