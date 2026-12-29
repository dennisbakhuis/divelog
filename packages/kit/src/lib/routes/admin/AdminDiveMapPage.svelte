<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import type { AdminDataFor } from '../admin';
  import OverlayEditor from '#lib/components/overlay/OverlayEditor.svelte';
  import {
    divePhotos,
    drawnMaps,
    oldMapOf,
    sitePlace,
    tankLabels,
  } from '#lib/components/overlay/dive-info.js';
  import { getDivelog } from '#lib/core/dive/context.js';

  const { urls } = getDivelog();

  let { data }: { data: AdminDataFor<'dive-map'> } = $props();

  const dive = $derived(data.dive);

  // The editor starts with the work this browser kept, which the server cannot know.
  let mounted = $state(false);
  onMount(() => void (mounted = true));

  /** Back to where the editor was opened from; the dive when it was opened on its own. */
  function close() {
    if (history.length > 1) history.back();
    else void goto(urls.admin.dive(dive.number));
  }
</script>

<svelte:head><title>Map of dive #{dive.number}</title></svelte:head>

<h1>Map of dive #{dive.number}</h1>
{#if !data.site}
  <p>This dive has no site. <a href={urls.admin.dive(dive.number)}>Choose one first.</a></p>
{:else}
  <p><a href={urls.admin.dive(dive.number)}>Edit dive #{dive.number}</a></p>
  {#key dive.number}
    {#if mounted}<OverlayEditor
        open
        maps={drawnMaps(data.site)}
        siteId={data.site.id}
        place={sitePlace(data.site)}
        value={dive.map_annotation}
        number={dive.number}
        saves
        help={dive.overlay ?? null}
        oldMap={oldMapOf(dive)}
        viewHref={urls.dive(dive.number)}
        photos={divePhotos(dive.attachments)}
        tanks={tankLabels(dive.tanks)}
        onclose={close}
      />{/if}
  {/key}
{/if}
