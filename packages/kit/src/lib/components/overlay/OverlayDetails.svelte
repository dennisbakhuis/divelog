<script lang="ts">
  import NumberField from '#lib/components/map/NumberField.svelte';
  import SignPicker from '#lib/components/map/SignPicker.svelte';
  import SelectField from '#lib/components/map/frame/SelectField.svelte';
  import { knownMark, markLabel } from '#lib/core/dive/marks.js';
  import { updatePin, type DiveMapPin } from '#lib/core/dive/sitemap.js';
  import type { OverlayState } from './state.svelte.js';

  let {
    state: desk,
    pin,
    tanks = [],
  }: {
    state: OverlayState;
    pin: DiveMapPin;
    /** The cylinders of the dive, in the order of the dive. */
    tanks?: string[];
  } = $props();

  const change = (patch: Partial<DiveMapPin>, field: string) =>
    desk.commit(updatePin(desk.overlay, pin.id, patch), `${field}:${pin.id}`);
  const cylinder = $derived(knownMark(pin.kind).startsWith('cylinder'));
</script>

<div class="details">
  <div class="row">
    <NumberField
      label="Minute"
      framed
      of={pin.id}
      value={pin.minute ?? null}
      oninput={(minute) => {
        if (minute === null || (minute >= 0 && minute <= 1440))
          change({ minute: minute ?? undefined }, 'minute');
      }}
    />
    {#if cylinder && tanks.length}
      <SelectField
        label="Tank"
        value={pin.ref ?? ''}
        options={[
          { value: '', label: 'Not said' },
          ...tanks.map((label, i) => ({ value: String(i + 1), label })),
        ]}
        onchange={(ref) => change({ ref: ref || undefined }, 'ref')}
      />
    {/if}
  </div>
  <p>This is a {markLabel(pin.kind).toLowerCase()}. It can be something else.</p>
  <SignPicker
    of="marks"
    value={knownMark(pin.kind)}
    onpick={(kind) => change({ kind: kind === 'note' ? undefined : kind }, 'kind')}
  />
</div>

<style>
  .details {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 0 12px 12px;
  }
  .row {
    display: flex;
    gap: 6px;
  }
  p {
    margin: 0;
    color: var(--dl-color-text-muted);
  }
</style>
