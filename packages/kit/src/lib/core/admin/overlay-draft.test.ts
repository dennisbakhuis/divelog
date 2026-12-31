import { describe, expect, it } from 'vitest';
import { draftOnMap, type OverlayDraft } from './overlay-draft.js';
import { CAVE } from '#lib/components/overlay/__fixtures__/overlay.js';
import { drawTo, openOverlay, partToMap, stationSpot } from '#lib/core/dive/overlay-edit.js';
import {
  emptyAnnotation,
  type DiveMapAnnotation,
  type SiteMapOut,
} from '#lib/core/dive/sitemap.js';

type Kept = Parameters<typeof draftOnMap>[0];

const blank: DiveMapAnnotation = { ...emptyAnnotation(CAVE), parts: [] };
const toC = ['a', 'b', 'c'].reduce((o, id) => drawTo(CAVE, o, stationSpot(CAVE, id)!), blank);
const kept = (draft: Partial<OverlayDraft>): Kept =>
  ({ overlay: toC, base: 'null', savedAt: 1, on: CAVE, ...draft }) as Kept;
const moved: SiteMapOut = {
  ...CAVE,
  revision: 4,
  nodes: CAVE.nodes.map((n) => (n.id === 'c' ? { ...n, y: 30 } : n)),
};

describe('a kept drawing on a map that was changed since', () => {
  it('is given as it is while the map is the same', () => {
    const { overlay, changed } = draftOnMap(kept({}), CAVE);
    expect(overlay).toBe(toC);
    expect(changed).toBeNull();
  });

  it('follows a station that was moved', () => {
    const { overlay, changed } = draftOnMap(kept({}), moved);
    expect(overlay.revision).toBe(4);
    expect(overlay.parts![0].points.at(-1)).toEqual({ x: 200, y: 30, node: 'c' });
    expect(changed!.placed.state).toBe('follows');
  });

  it('keeps the shape and needs a look where the line is gone', () => {
    const without = { ...CAVE, revision: 4, edges: CAVE.edges.filter((e) => e.to !== 'c') };
    const { overlay, changed } = draftOnMap(kept({}), without);
    expect(changed!.placed.state).toBe('look');
    expect(overlay.parts![0].points.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [100, 0],
      [200, 0],
    ]);
  });

  it('lets go of what it added to a map that somebody else changed', () => {
    const free = drawTo(CAVE, toC, { x: 200, y: 60 }, { free: true });
    const out = partToMap(CAVE, free, free.parts![0].id);
    const draft = kept({ overlay: out.overlay, map: { ...CAVE, ...out.map }, added: out.stations });
    const { overlay, map, added, changed } = draftOnMap(draft, moved);
    expect([map, added, changed!.freed]).toEqual([null, [], true]);
    expect(overlay.parts![0].points.at(-1)).toEqual({ x: 200, y: 60 });
    const stored = { ...CAVE, ...out.map, revision: 4 };
    const again = draftOnMap(draft, stored);
    expect(again.changed!.freed).toBe(false);
    expect(again.overlay.parts![0].points.at(-1)).toMatchObject({ node: out.stations[0] });
    expect(openOverlay(stored, again.overlay)).toBe(again.overlay);
  });
});
