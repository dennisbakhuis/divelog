<script lang="ts">
  let {
    overlay = false,
    letters,
    onletters,
  }: {
    /** The keys of the overlay editor; otherwise those of the map editor. */
    overlay?: boolean;
    letters: boolean;
    onletters: (on: boolean) => void;
  } = $props();

  type Row = [string, string];

  const shared: Row[] = [
    ['Cmd+Z, Shift+Cmd+Z', 'Undo, redo'],
    ['Cmd+S', 'Save and stay'],
    ['Cmd+D', 'Duplicate'],
    ['Cmd+F', 'Find'],
    ['Delete', 'Remove the selection; while drawing, the last point'],
    ['Escape', 'One step back'],
    ['Enter', 'Finish'],
    ['Arrows', 'Nudge, with Shift ten steps; nothing selected: pan'],
    ['Option+arrow', 'Go to the next thing that way'],
    ['Space', 'A new point beside the last'],
    ['+  −  0', 'Zoom in, zoom out, whole map'],
    ['[  ]', 'Turn the view'],
    ['0 to 9, comma', 'The number of the selection'],
    ['?', 'This list'],
  ];
  const mapLetters: Row[] = [
    ['V A L R O', 'Select, Station, Line, Area, Object'],
    ['C, S', 'Connect, By numbers'],
    ['M', 'Ruler'],
  ];
  const overlayLetters: Row[] = [
    ['V R N', 'Select, Route, Mark'],
    ['F, P, T', 'Free line, New part, Turned here'],
    ['M', 'Ruler'],
  ];
  const own = $derived(overlay ? overlayLetters : mapLetters);
</script>

{#snippet list(rows: Row[])}
  <dl>
    {#each rows as [keys, does] (keys)}
      <dt>{keys}</dt>
      <dd>{does}</dd>
    {/each}
  </dl>
{/snippet}

{@render list(overlay ? shared : [['Cmd+A', 'Select all'] as Row, ...shared])}
<label>
  <input type="checkbox" checked={letters} onchange={(e) => onletters(e.currentTarget.checked)} />
  Letters without Cmd
</label>
{#if letters}{@render list(own)}{/if}

<style>
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 6px 16px;
    margin: 4px 0;
    font-size: 14px;
  }
  dt {
    font-weight: 600;
    white-space: nowrap;
  }
  dd {
    margin: 0;
  }
  label {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    margin: 4px 0;
  }
  input {
    width: 20px;
    height: 20px;
  }
</style>
