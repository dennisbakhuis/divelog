<script lang="ts">
  import './frame.css';

  let {
    label,
    value,
    options,
    onchange,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onchange: (value: string) => void;
  } = $props();
</script>

<label class="dl-field choose">
  <span>{label}</span>
  <select {value} onchange={(e) => onchange(e.currentTarget.value)}>
    {#each options as option (option.value)}
      <option value={option.value}>{option.label}</option>
    {/each}
  </select>
  <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 3l4 4 4-4" /></svg>
</label>

<style>
  .choose {
    flex: 0 0 var(--dl-field-width, 116px);
  }
  :global(.map-frame.wide) .choose {
    flex-basis: var(--dl-field-width, 140px);
  }
  .choose select {
    appearance: none;
    padding-right: 16px;
    text-overflow: ellipsis;
  }
  svg {
    position: absolute;
    right: 8px;
    bottom: 12px;
    width: 10px;
    height: 10px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    pointer-events: none;
  }
</style>
