// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { render } from 'svelte/server';

vi.mock('$app/navigation', () => ({ goto: vi.fn(), beforeNavigate: vi.fn() }));

import AdminDiveMapPage from './AdminDiveMapPage.svelte';
import { CAVE, LAKE } from '#lib/components/overlay/__fixtures__/overlay.js';
import { drawnRef, fakeSite } from '#lib/testing/sharing.js';
import type { Dive } from '#lib/core/dive/types.js';

it.each([
  ['one map', [CAVE]],
  ['two maps, which asks for one', [CAVE, LAKE]],
  ['no map', []],
])('is drawn on the server for a site with %s', (_, maps) => {
  const site = fakeSite({ maps: maps.map((map) => drawnRef(map)) });
  const dive = { number: 640, map_annotation: null, attachments: [], tanks: [] };
  const { body } = render(AdminDiveMapPage, {
    props: { data: { dive: dive as unknown as Dive, site } as never },
  });
  expect(body).toContain('Map of dive #640');
});
