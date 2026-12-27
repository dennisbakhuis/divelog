<script lang="ts">
  import { goto } from '$app/navigation';
  import RegionForm from './RegionForm.svelte';
  import { getDivelog } from '#lib/core/dive/context.js';

  const { urls } = getDivelog();
</script>

<nav class="crumbs" aria-label="Breadcrumb">
  <a href={urls.admin.sites()}>Sites</a> › <a href={urls.admin.regions()}>Regions</a> ›
  <span>New region</span>
</nav>
<h1>New region</h1>
<RegionForm onSaved={(region) => goto(urls.admin.region(region.id))} />

<style>
  .crumbs {
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-faint);
    margin-bottom: 6px;
  }
  .crumbs a {
    color: var(--dl-color-text-muted);
  }
</style>
