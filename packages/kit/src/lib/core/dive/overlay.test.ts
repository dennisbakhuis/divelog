import { describe, expect, it } from 'vitest';
import { OVERLAY_CASES, caseMap, caseOverlay } from './__fixtures__/overlay-cases.js';
import { placeOverlay } from './overlay.js';

const round = (n: number) => Math.round(n * 100) / 100 + 0;
const spot = (p: { x: number; y: number; node?: string }) =>
  p.node ? [round(p.x), round(p.y), p.node] : [round(p.x), round(p.y)];

describe('placing an overlay on a map that changed (the cases the server runs too)', () => {
  it('has a case for every row of the table', () => {
    const rows = new Set(OVERLAY_CASES.map((c) => c.row));
    for (const row of [
      'moved',
      'T in a line',
      'new beside',
      'renamed',
      'removed',
      'loop',
      'whole map',
      'gone',
      'anew',
      'several',
      'undo',
      'loose',
      'old overlay',
    ])
      expect(rows, row).toContain(row);
  });

  it.each(OVERLAY_CASES.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const was = c.was && caseMap(c.was);
    const placed = placeOverlay(caseMap(c.map, was ? 2 : 1), caseOverlay(c.overlay), was);
    expect([placed.state, placed.code]).toEqual([c.expect.state, c.expect.code ?? null]);
    expect(!!placed.reason).toBe(placed.state === 'look');
    expect(placed.parts).toHaveLength(c.expect.parts.length);
    c.expect.parts.forEach((wanted, i) => {
      const part = placed.parts[i];
      const spots = part.points.map(spot);
      if (wanted.points) expect(spots).toEqual(wanted.points);
      else expect([spots[0], spots.at(-1)]).toEqual(wanted.ends);
      expect(part.legs.map((l) => l.how)).toEqual(wanted.legs);
      if (wanted.kinds) expect(part.legs.map((l) => l.kind ?? null)).toEqual(wanted.kinds);
    });
    const passed = placed.parts.flatMap((p) => p.points.map((q) => q.node));
    for (const id of c.expect.through ?? []) expect(passed).toContain(id);
    for (const id of c.expect.not ?? []) expect(passed).not.toContain(id);
    if (c.expect.pins)
      expect(placed.pins.map((p) => [round(p.x), round(p.y)])).toEqual(c.expect.pins);
    if (c.expect.turn) expect(spot(placed.turn!)).toEqual(c.expect.turn);
  });
});
