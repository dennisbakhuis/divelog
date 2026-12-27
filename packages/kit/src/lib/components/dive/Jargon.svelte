<script lang="ts">
  import Term from './Term.svelte';
  import { splitJargon } from './glossary';

  let { text }: { text: string } = $props();

  const parts = $derived(splitJargon(text));
</script>

{#each parts as part, i (i)}{#if part.id}<Term id={part.id}>
      {part.text}
    </Term>{:else}{part.text}{/if}{/each}
