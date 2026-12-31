<script lang="ts" module>
  export type { UnderlayOption } from './editor/More.svelte';
</script>

<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import type { SiteMap } from '#lib/core/dive/sitemap.js';
  import MapEditor from './editor/MapEditor.svelte';

  let { expanded = $bindable(false), ...props }: ComponentProps<typeof MapEditor> = $props();

  let editor = $state<ReturnType<typeof MapEditor>>();

  /** Make the line or area being drawn part of the map, when it has enough points. */
  export function finishShape() {
    editor?.finishShape();
  }

  /** Take another drawing of this map as one change, which Undo takes back. */
  export function replace(map: SiteMap) {
    editor?.replace(map);
  }

  /** `sent` is stored as `answer`: go on with the ids it has there. Gives `sent` with them. */
  export function accept(sent: SiteMap, answer: SiteMap): SiteMap {
    return editor?.accept(sent, answer) ?? sent;
  }
</script>

<MapEditor bind:this={editor} bind:expanded {...props} />
