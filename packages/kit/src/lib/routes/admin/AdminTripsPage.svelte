<script lang="ts">
  import Icon from '#lib/components/ui/Icon.svelte';
  import type { AdminDataFor } from '../admin';
  import { goto } from '$app/navigation';
  import { formatDate } from '#lib/core/dive/format.js';
  import { getDivelog } from '#lib/core/dive/context.js';

  const { urls } = getDivelog();

  let { data }: { data: AdminDataFor<'trips'> } = $props();
  let query = $state('');

  const rows = $derived(
    data.trips.filter((t) => !query || t.name.toLowerCase().includes(query.toLowerCase())),
  );
</script>

<div class="head">
  <h1>Trips <span class="count dl-num">{data.trips.length}</span></h1>
  <button
    type="button"
    class="dl-btn dl-btn-solid dl-btn-sm"
    onclick={() => goto(urls.admin.newTrip())}
  >
    + New trip
  </button>
</div>
<p class="muted">
  Derived trips are built automatically from runs of dives abroad. An override (marked “custom”)
  gives one a name, dates or a description; removing the override lets the derived trip show again.
</p>

<div class="toolbar">
  <input type="search" placeholder="Filter…" aria-label="Filter trips" bind:value={query} />
</div>

<div class="table-wrap">
  <table>
    <caption class="dl-visually-hidden">Trips</caption>
    <thead>
      <tr>
        <th scope="col">Name</th><th scope="col">Dates</th><th scope="col">Kind</th><th scope="col">
          <span class="dl-visually-hidden">Public page</span>
        </th>
      </tr>
    </thead>
    <tbody>
      {#each rows as t (t.slug)}
        <tr>
          <td><a href={urls.admin.trip(t.slug)}>{t.name}</a></td>
          <td class="dl-num">{formatDate(t.start_date)} – {formatDate(t.end_date)}</td>
          <td>
            {#if t.custom}<span class="badge">custom</span>{/if}
          </td>
          <td class="row-actions">
            <a
              class="dl-btn dl-btn-ghost dl-btn-sm"
              href={urls.trip(t.slug)}
              target="_blank"
              rel="noopener"
            >
              view<span class="dl-visually-hidden"> {t.name} (new tab)</span>
              <Icon name="external" />
            </a>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .table-wrap {
    position: relative;
    overflow-x: auto;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .count {
    font-size: var(--dl-text-body);
    color: var(--dl-color-text-faint);
    font-weight: 400;
  }
  .muted {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-label);
    max-width: 68ch;
  }
  .toolbar {
    margin: 16px 0 12px;
  }
  .toolbar input {
    max-width: 320px;
  }
  .row-actions {
    text-align: right;
  }
  .badge {
    font-size: var(--dl-text-label);
    font-style: italic;
    color: var(--dl-color-text-muted);
  }
</style>
