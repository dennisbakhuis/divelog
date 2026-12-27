<script lang="ts">
  import type { CommonsPullOut, RepoStatus } from '#lib/core/dive/types.js';
  import { noticeSiteId, shortRef } from '#lib/core/dive/sharing.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { pluralize } from '#lib/core/dive/format.js';
  import { adminApi, adminJson, AdminApiError } from '#lib/core/admin/client.js';
  import OriginBadge from './OriginBadge.svelte';
  import Popover from '#lib/components/ui/Popover.svelte';

  const { urls } = getDivelog();

  let {
    repo,
    showHeads = true,
    inline = false,
    onPulled,
  }: {
    repo: RepoStatus;
    /** Show the checked-out commits inline; off when the host shows them elsewhere. */
    showHeads?: boolean;
    /** Open the panels in the flow under their buttons (inside a menu) instead of floating. */
    inline?: boolean;
    /** After a commons pull: refresh the repo status and the page data. */
    onPulled?: () => void | Promise<void>;
  } = $props();

  let open = $state<'notices' | 'pull' | null>(null);
  let pulling = $state(false);
  let pulled = $state<CommonsPullOut | null>(null);
  let pullError = $state('');

  const logHead = $derived(shortRef(repo.head));
  const commonsHead = $derived(shortRef(repo.commons_head));
  const hasCommons = $derived(repo.commons_state !== null);
  const gitDisabled = $derived(repo.commons_state === 'disabled');

  async function pull() {
    pulling = true;
    pullError = '';
    pulled = null;
    open = 'pull';
    try {
      pulled = await adminJson<CommonsPullOut>(adminApi('commons', 'pull'), 'POST');
      await onPulled?.();
    } catch (err) {
      pullError = err instanceof AdminApiError ? err.message : 'The commons pull failed';
    } finally {
      pulling = false;
    }
  }
</script>

{#if showHeads}
  <span class="heads dl-num">
    <span class="dl-visually-hidden">Checked-out commits:</span>
    {#if logHead}<span class="head">log {logHead}</span>{/if}
    {#if commonsHead || hasCommons}
      <span class="head commons">
        commons {commonsHead ?? '—'}{repo.commons_state ? ` · ${repo.commons_state}` : ''}
      </span>
    {/if}
  </span>
{/if}

{#if repo.notices.length || hasCommons}
  <span class={['anchor', { inline }]}>
    {#if repo.notices.length}
      <Popover
        bind:open={() => open === 'notices', (v) => (open = v ? 'notices' : null)}
        id="dl-repo-notices"
        label="Repo notices"
        class="popover{inline ? ' popover--inline' : ''}"
      >
        {#snippet trigger(props)}
          <button {...props} class="badge" title="Notices from the last load">
            {pluralize(repo.notices.length, 'notice')}
          </button>
        {/snippet}
        {#snippet children({ close })}
          <ul>
            {#each repo.notices as notice, i (i)}
              {const siteId = $derived(noticeSiteId(notice))}
              <li>
                {notice}
                {#if siteId}<a href={urls.admin.site(siteId)} onclick={() => close()}>edit</a>{/if}
              </li>
            {/each}
          </ul>
        {/snippet}
      </Popover>
    {/if}
    {#if hasCommons}
      <button
        type="button"
        class="dl-btn dl-btn-ghost dl-btn-sm pull"
        disabled={gitDisabled || pulling}
        aria-describedby={gitDisabled ? 'dl-pull-why' : undefined}
        title={gitDisabled
          ? 'Git is disabled for the commons on the server (COMMONS_GIT_ENABLED)'
          : 'Fetch the latest commons and pin the log to it'}
        onclick={pull}
      >
        {pulling ? 'pulling…' : 'pull commons'}
      </button>
      {#if gitDisabled}<span class="dl-visually-hidden" id="dl-pull-why">
          Git is disabled for the commons on the server (COMMONS_GIT_ENABLED)
        </span>{/if}
      <Popover
        bind:open={() => open === 'pull', (v) => (open = v ? 'pull' : null)}
        label="Commons pull"
        class="popover{inline ? ' popover--inline' : ''}"
      >
        {#snippet children({ close })}
          {#if pulling}
            <p>Pulling the commons…</p>
          {:else if pullError}
            <p class="error" role="alert">{pullError}</p>
          {:else if pulled}
            <p class="dl-num">
              {#if pulled.previous_head === pulled.head}
                Commons already at {shortRef(pulled.head) ?? '—'}
              {:else}
                Commons {shortRef(pulled.previous_head) ?? '—'} → {shortRef(pulled.head) ?? '—'}
              {/if}
              {#if pulled.pinned}<span class="muted">· log pinned</span>{/if}
            </p>
            {#if pulled.stale.length}
              <p class="muted">Stale against the commons now:</p>
              <ul>
                {#each pulled.stale as stale (stale.site_id)}
                  <li>
                    <a href={urls.admin.site(stale.site_id)} onclick={() => close()}>
                      {stale.site_id}
                    </a>
                    <OriginBadge origin={stale.origin} />
                    <span class="dl-num">
                      r{stale.pinned_revision ?? '—'} → r{stale.current_revision}
                    </span>
                    {#if stale.new}<span class="new">new</span>{/if}
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="muted">No overlay or fork is stale.</p>
            {/if}
          {/if}
          <button type="button" class="dl-btn dl-btn-ghost dl-btn-sm" onclick={() => close()}>
            Close
          </button>
        {/snippet}
      </Popover>
    {/if}
  </span>
{/if}

<style>
  .heads {
    display: inline-flex;
    gap: 8px;
    font-size: var(--dl-text-label);
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums;
    color: var(--dl-color-text-muted);
    white-space: nowrap;
  }
  .anchor {
    position: relative;
    display: inline-flex;
    gap: 8px;
    align-items: center;
  }
  .badge {
    font-family: inherit;
    font-size: var(--dl-text-label);
    min-height: 32px;
    padding: 3px var(--dl-space-3);
    border-radius: var(--dl-radius-sm);
    border: 1px solid var(--dl-color-border-control);
    background: var(--dl-color-accent-soft);
    color: var(--dl-color-text);
    cursor: pointer;
    white-space: nowrap;
  }
  .pull {
    white-space: nowrap;
  }
  @media (pointer: coarse) {
    .badge {
      min-height: var(--dl-tap-min, 44px);
    }
  }
  .anchor :global(.popover) {
    position: absolute;
    right: 0;
    top: calc(100% + 8px);
    z-index: 20;
    width: min(420px, 90vw);
    max-width: none;
    max-height: 60vh;
    overflow: auto;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    background: var(--dl-color-bg-elevated);
    box-shadow: var(--dl-shadow-md);
    border: 1px solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius);
    font-size: var(--dl-text-label);
  }
  .anchor.inline {
    flex-wrap: wrap;
    align-self: stretch;
  }
  .anchor :global(.popover--inline) {
    position: static;
    flex-basis: 100%;
    width: auto;
    max-height: none;
    box-shadow: none;
  }
  .anchor p {
    margin: 0;
  }
  .anchor ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
    color: var(--dl-color-text-muted);
  }
  .anchor li {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .anchor a {
    font-size: var(--dl-text-label);
  }
  .muted {
    color: var(--dl-color-text-faint);
  }
  .new {
    font-size: var(--dl-text-label);
    font-style: italic;
    color: var(--dl-color-accent);
  }
  .error {
    color: var(--dl-color-error);
  }
  @media (pointer: coarse) {
    .badge {
      min-height: var(--dl-tap-min, 44px);
    }
  }
</style>
