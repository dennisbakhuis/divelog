<script lang="ts">
  type IconName =
    'close' | 'chevron-down' | 'warning' | 'expand' | 'external' | 'arrow-down' | 'arrow-up';

  let { name }: { name: IconName } = $props();

  const paths: Record<IconName, string> = {
    close: 'M6 6l12 12M18 6L6 18',
    'chevron-down': 'M6 9l6 6 6-6',
    warning: 'M12 4l9 16H3zM12 10v4.5M12 17.4v.1',
    expand: 'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5',
    external: 'M8 16L17 7M9 7h8v8',
    'arrow-down': 'M12 5v14M6 13l6 6 6-6',
    'arrow-up': 'M12 19V5M6 11l6-6 6 6',
  };
</script>

<svg
  class="dl-icon"
  viewBox="0 0 24 24"
  width="1em"
  height="1em"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
  focusable="false"
>
  <path d={paths[name]} />
</svg>

<style>
  .dl-icon {
    display: inline-block;
    flex: none;
    vertical-align: -0.125em;
  }
</style>
