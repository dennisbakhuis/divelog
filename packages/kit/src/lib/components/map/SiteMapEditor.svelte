<script lang="ts" module>
  export type { MapVersion, UnderlayOption } from './editor/More.svelte';
</script>

<script lang="ts">
  import type { ComponentProps } from 'svelte';
  import MapEditor from './editor/MapEditor.svelte';

  let { expanded = $bindable(false), ...props }: ComponentProps<typeof MapEditor> = $props();

  let editor = $state<ReturnType<typeof MapEditor>>();

  /** Make the line or area being drawn part of the map, when it has enough points. */
  export function finishShape() {
    editor?.finishShape();
  }
</script>

<MapEditor bind:this={editor} bind:expanded {...props} />
