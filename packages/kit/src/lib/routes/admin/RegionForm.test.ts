import { flushSync, mount, unmount } from 'svelte';
import { describe, expect, it } from 'vitest';
import RegionForm from './RegionForm.svelte';

describe('RegionForm', () => {
  it('takes a country of three letters', () => {
    const target = document.createElement('div');
    const app = mount(RegionForm, { target, props: { onSaved: () => {} } });
    flushSync();
    const country = target.querySelector<HTMLInputElement>('input[maxlength="3"]')!;
    country.value = 'FRA';
    expect(country.validity.patternMismatch).toBe(false);
    country.value = 'FR';
    expect(country.validity.patternMismatch).toBe(true);
    unmount(app);
  });
});
