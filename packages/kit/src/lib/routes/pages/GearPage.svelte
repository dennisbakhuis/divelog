<script lang="ts">
  import { fromAction } from 'svelte/attachments';
  import type { PublicDataFor } from '../public';
  import OwnerBar from '#lib/components/shell/OwnerBar.svelte';
  import { formatDate, pluralize } from '#lib/core/dive/format.js';
  import { reveal } from '#lib/components/anim/reveal.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import { copyFor } from '#lib/core/dive/config.js';

  const { urls, config } = getDivelog();
  const copy = copyFor(config);

  let { data }: { data: PublicDataFor<'gear'> } = $props();
  const current = $derived(data.gear.items.filter((i) => !i.retired));
  const retired = $derived(data.gear.items.filter((i) => i.retired));

  const categories = $derived(
    [...new Set(current.map((i) => i.category))].map((category) => ({
      category,
      items: current.filter((i) => i.category === category),
    })),
  );
</script>

<section class="page dl-container">
  <a class="back" href={urls.log()}>← Dive log</a>
  <h1>{copy.gearTitle}</h1>
  <p class="lede">{copy.gearLede}</p>

  {#if data.owner}
    <OwnerBar
      edit={{ label: 'Edit gear', href: urls.admin.gear() }}
      actions={[{ label: '+ New dive', href: urls.admin.newDive() }]}
    />
  {/if}

  {#if !data.gear.items.length && !data.gear.setups.length}
    <p class="empty">No gear catalogued yet.</p>
  {/if}

  {#if data.gear.setups.length}
    <div class="setups" {@attach fromAction(reveal, () => ({ stagger: 90 }))}>
      {#each data.gear.setups as setup (setup.id)}
        <article class="dl-card setup" id={setup.slug} data-reveal>
          <header>
            <h2>{setup.name}</h2>
            {#if setup.dive_count}
              <a class="count num" href={urls.filter({ setup: setup.slug })}>
                {pluralize(setup.dive_count, 'dive')} →
              </a>
            {/if}
          </header>
          {#if setup.description_html}
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by the backend -->
            <div class="dl-prose">{@html setup.description_html}</div>
          {/if}
          <ul class="setup-items">
            {#each setup.items as item (item.id)}
              <li>
                <a href="#item-{item.id}">{item.name}</a><span class="muted">
                  &nbsp;·&nbsp;{[item.brand, item.model].filter(Boolean).join(' ')}
                </span>
              </li>
            {/each}
          </ul>
        </article>
      {/each}
    </div>
  {/if}

  {#if current.length}<h2 class="section-title">Items</h2>{/if}
  {#each categories as group (group.category)}
    <section class="category" {@attach fromAction(reveal, () => ({ stagger: 60 }))}>
      <h3>{group.category}</h3>
      <div class="items">
        {#each group.items as item (item.id)}
          <article class={['item', { 'dl-card': item.photo_url }]} id="item-{item.id}" data-reveal>
            {#if item.photo_url}
              <img src={item.photo_url} alt={item.name} loading="lazy" />
            {/if}
            <div class="item-body">
              <h4>{item.name}</h4>
              <p class="muted">{item.brand} {item.model}</p>
              {#if item.acquired || item.dive_count}
                <p class="facts num">
                  {[
                    item.acquired ? `since ${formatDate(item.acquired)}` : '',
                    item.dive_count ? pluralize(item.dive_count, 'dive') : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              {/if}
              {#if item.notes_html}
                <!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by the backend -->
                <div class="dl-prose">{@html item.notes_html}</div>
              {/if}
            </div>
          </article>
        {/each}
      </div>
    </section>
  {/each}

  {#if retired.length}
    <section class="category retired">
      <h3>Past gear</h3>
      <ul>
        {#each retired as item (item.id)}
          <li>
            <strong>{item.name}</strong>
            <span class="muted">
              {item.brand}
              {item.model} · {formatDate(item.acquired)} – {formatDate(
                item.retired,
              )}{item.dive_count ? ` · ${pluralize(item.dive_count, 'dive')}` : ''}
            </span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</section>

<style>
  .page {
    padding-top: 40px;
    padding-bottom: var(--dl-space-section);
  }
  .back {
    text-decoration: none;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-small);
    display: inline-block;
    margin-bottom: 24px;
  }
  .num {
    font-family: var(--dl-font-display);
    font-style: italic;
    font-weight: 500;
    font-stretch: var(--dl-sounding-wdth);
    font-variant-numeric: tabular-nums lining-nums;
  }
  h1 {
    font-size: var(--dl-text-h1);
  }
  .empty {
    color: var(--dl-color-text-muted);
    padding: 24px 0;
  }
  .lede {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-lede);
    line-height: 1.4;
    max-width: 52ch;
    margin-bottom: 32px;
  }
  .setups {
    display: grid;
    gap: 16px;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    margin-bottom: 56px;
  }
  .setup {
    padding: 22px;
    background: var(--dl-color-bg-elevated);
  }
  .setup header {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    margin-bottom: 8px;
  }
  .setup h2 {
    font-size: var(--dl-text-h3);
    margin: 0;
  }
  .count {
    font-size: var(--dl-text-small);
    text-decoration: none;
    white-space: nowrap;
  }
  .setup-items {
    list-style: none;
    padding: 0;
    margin: 8px 0 0;
    font-size: var(--dl-text-small);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .setup-items a {
    text-decoration: none;
    color: var(--dl-color-text);
  }
  .setup-items a:hover {
    color: var(--dl-color-link-hover);
  }
  .section-title {
    font-size: var(--dl-text-h2);
  }
  .category {
    margin-top: 28px;
  }
  .category h3 {
    font-size: var(--dl-text-body);
    color: var(--dl-color-text);
    margin-bottom: 12px;
  }
  .items {
    display: grid;
    gap: 20px 24px;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  }
  .item {
    overflow: hidden;
  }
  .item img {
    width: 100%;
    aspect-ratio: 4 / 3;
    object-fit: cover;
  }
  .item-body {
    padding: 12px 0 0;
    border-top: var(--dl-rule-hair) solid var(--dl-color-border-strong);
  }
  .item.dl-card .item-body {
    padding: 16px;
    border-top: 0;
  }
  .item h4 {
    font-size: var(--dl-text-body);
    margin: 0 0 2px;
  }
  .item-body :global(.dl-prose) {
    font-size: var(--dl-text-small);
  }
  .muted {
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-small);
    max-inline-size: var(--dl-measure);
    text-wrap: pretty;
  }
  .facts {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .retired ul {
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
</style>
