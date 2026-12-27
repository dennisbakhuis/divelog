<script lang="ts">
  import type { AdminDataFor } from '../admin';
  import { goto } from '$app/navigation';
  import type { PersonPrivate } from '#lib/core/dive/types.js';
  import { getDivelog } from '#lib/core/dive/context.js';

  const { urls } = getDivelog();

  let { data }: { data: AdminDataFor<'people'> } = $props();
  let query = $state('');

  const rows = $derived(
    data.people.filter((p) => {
      const q = query.toLowerCase();
      return (
        !q ||
        `${p.first_name} ${p.last_name ?? ''} ${p.alias ?? ''} ${p.aliases.join(' ')} ${p.email ?? ''}`
          .toLowerCase()
          .includes(q)
      );
    }),
  );

  function label(p: PersonPrivate): string {
    return p.last_name ? `${p.first_name} ${p.last_name}` : p.first_name;
  }
</script>

<div class="head">
  <h1>People <span class="count dl-num">{data.people.length}</span></h1>
  <button
    type="button"
    class="dl-btn dl-btn-solid dl-btn-sm"
    onclick={() => goto(urls.admin.newPerson())}
  >
    + New person
  </button>
</div>
<p class="muted">
  The public site shows the alias when there is one, otherwise the first name. Surname, e-mail and
  notes are only ever shown to you.
</p>

<div class="toolbar">
  <input type="search" placeholder="Filter…" aria-label="Filter people" bind:value={query} />
</div>

<div class="table-wrap">
  <table>
    <caption class="dl-visually-hidden">People</caption>
    <thead>
      <tr>
        <th scope="col"><span class="dl-visually-hidden">Avatar</span></th><th scope="col">
          Name
        </th><th scope="col">Public</th><th scope="col">Dives</th><th scope="col">
          <span class="dl-visually-hidden">Public page</span>
        </th>
      </tr>
    </thead>
    <tbody>
      {#each rows as p (p.id)}
        <tr>
          <td>
            <span class="avatar small">
              {#if p.avatar_url}<img src={p.avatar_url} alt="" />{:else}{p.first_name[0]}{/if}
            </span>
          </td>
          <td>
            <a href={urls.admin.person(p.id)}>{label(p)}</a>
            <span class="muted dl-num">{p.id}</span>
          </td>
          <td>{p.display === 'hidden' ? '— hidden —' : p.name}</td>
          <td class="dl-num">{p.dives}</td>
          <td class="row-actions">
            <a
              class="dl-btn dl-btn-ghost dl-btn-sm"
              href={urls.person(p.slug)}
              target="_blank"
              rel="noopener"
            >
              view<span class="dl-visually-hidden"> {label(p)} (new tab)</span> ↗
            </a>
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>
}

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
  }
  .avatar {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    background: var(--dl-color-surface-2);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--dl-font-display);
    font-weight: 600;
    color: var(--dl-color-accent);
    overflow: hidden;
    flex: none;
  }
  .avatar.small {
    width: 32px;
    height: 32px;
    font-size: var(--dl-text-label);
  }
  .avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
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
  @media (max-width: 700px) {
    .table-wrap {
      overflow-x: visible;
    }
    .table-wrap :global(thead) {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    .table-wrap :global(table),
    .table-wrap :global(tbody) {
      display: block;
    }
    .table-wrap :global(tbody tr) {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 2px var(--dl-space-3);
      padding: var(--dl-space-3) 0;
      border-bottom: 1px solid var(--dl-color-border-strong);
    }
    :global(.divelog .dl-admin-body) .table-wrap :global(tbody td) {
      display: block;
      padding: 0;
      border: none;
      min-width: 0;
    }
    :global(.divelog .dl-admin-body) .table-wrap :global(tbody td:nth-child(2)) {
      flex: 1 1 calc(100% - 56px);
    }
    :global(.divelog .dl-admin-body) .table-wrap :global(tbody td:nth-child(3)) {
      margin-left: 44px;
    }
    :global(.divelog .dl-admin-body) .table-wrap :global(tbody td:nth-child(4))::before {
      content: 'Dives ';
    }
    .row-actions {
      margin-left: auto;
    }
  }
  @media (pointer: coarse) {
    .row-actions a {
      min-height: var(--dl-tap-min, 44px);
    }
  }
</style>
