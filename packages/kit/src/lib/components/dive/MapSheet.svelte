<script lang="ts">
  import { buildSheet, printSheet, savePicture, type SheetSource } from './map-sheet.js';

  /**
   * "Print" and "Save as picture" for a drawn map. The sheet is made at the tap, from what
   * `source` answers then.
   */
  let { source }: { source: () => SheetSource } = $props();

  let busy = $state(false);
  let failed = $state('');

  function print() {
    failed = '';
    try {
      printSheet(buildSheet(source()));
    } catch {
      failed = 'Could not make the sheet.';
    }
  }

  async function save() {
    failed = '';
    busy = true;
    try {
      const from = source();
      await savePicture(buildSheet(from), from.title || from.map.title || 'map');
    } catch {
      failed = 'Could not make the picture.';
    } finally {
      busy = false;
    }
  }
</script>

<div class="map-sheet" role="group" aria-label="Map on paper">
  <button type="button" onclick={print}>Print</button>
  <button type="button" onclick={save} disabled={busy}>Save as picture</button>
  <p role="status">{failed}</p>
</div>

<style>
  .map-sheet {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  button {
    background: none;
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    border-radius: var(--dl-radius-sm);
    min-height: var(--dl-tap-min);
    padding: 4px 12px;
    color: var(--dl-color-text);
    font: inherit;
    font-size: var(--dl-text-label);
    cursor: pointer;
  }
  button:hover {
    border-color: var(--dl-color-link);
  }
  button:focus-visible {
    outline: var(--dl-focus-ring);
    outline-offset: var(--dl-focus-offset);
  }
  button:disabled {
    cursor: progress;
    color: var(--dl-color-text-muted);
  }
  p {
    margin: 0;
    font-size: var(--dl-text-label);
    color: var(--dl-color-error);
  }
  p:empty {
    display: none;
  }
</style>
