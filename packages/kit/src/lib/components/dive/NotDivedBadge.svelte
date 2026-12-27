<script lang="ts">
  import { NOT_DIVED } from '#lib/core/dive/sites-filter.js';
</script>

<span class="dl-tag not-dived" data-dived="no">{NOT_DIVED}</span>

<style>
  .not-dived {
    font-size: var(--dl-text-micro);
  }
  .not-dived::before {
    background: transparent;
    border: var(--dl-rule-hair) solid var(--dl-color-text-faint);
    box-sizing: border-box;
  }
</style>
