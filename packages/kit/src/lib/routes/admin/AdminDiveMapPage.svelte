<script lang="ts">
  import { onMount } from 'svelte';
  import { beforeNavigate, goto } from '$app/navigation';
  import type { AdminDataFor } from '../admin';
  import OverlayEditor from '#lib/components/overlay/OverlayEditor.svelte';
  import {
    divePhotos,
    drawnMaps,
    oldMapOf,
    sitePlace,
    tankLabels,
  } from '#lib/components/overlay/dive-info.js';
  import { toast } from '#lib/components/stores/toast.svelte.js';
  import { confirmDialog } from '#lib/core/ui/confirm.js';
  import { getDivelog } from '#lib/core/dive/context.js';

  const { urls } = getDivelog();

  let { data }: { data: AdminDataFor<'dive-map'> } = $props();

  const dive = $derived(data.dive);

  // The editor starts with the work this browser kept, which the server cannot know.
  let mounted = $state(false);
  onMount(() => void (mounted = true));

  let editor = $state<ReturnType<typeof OverlayEditor>>();
  let leaving = false;

  beforeNavigate((nav) => {
    const to = nav.to?.url;
    if (leaving || nav.type === 'leave' || !to || to.pathname === location.pathname) return;
    if (!editor?.loses()) return;
    nav.cancel();
    void confirmDialog({
      title: 'Leave without saving?',
      body: 'This browser cannot keep the drawing; it is lost when you leave.',
      confirmLabel: 'Leave',
      cancelLabel: 'Stay',
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      leaving = true;
      void goto(to);
    });
  });

  /** Back to where the editor was opened from; the dive when it was opened on its own. */
  function close(unsaved: boolean) {
    leaving = true;
    if (unsaved)
      toast.show({ kind: 'info', message: 'Not saved yet. The drawing is kept in this browser.' });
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
        bind:this={editor}
        open
        maps={drawnMaps(data.site)}
        siteId={data.site.id}
        place={sitePlace(data.site)}
        value={dive.map_annotation}
        number={dive.number}
        saves
        help={dive.overlay ?? null}
        oldMap={oldMapOf(dive)}
        placeNew={new URLSearchParams(location.search).get('place') === 'new'}
        viewHref={`${urls.dive(dive.number)}#dive-map`}
        photos={divePhotos(dive.attachments)}
        tanks={tankLabels(dive.tanks)}
        onclose={close}
      />{/if}
  {/key}
{/if}
