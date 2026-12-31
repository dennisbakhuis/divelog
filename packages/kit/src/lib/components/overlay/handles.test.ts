import { describe, expect, it } from 'vitest';
import { drawTo, newPart, setLegKind, stationSpot } from '#lib/core/dive/overlay-edit.js';
import { emptyAnnotation } from '#lib/core/dive/sitemap.js';
import { CAVE, drawn } from './__fixtures__/overlay.js';
import { chosenHandles, legsOnLine } from './handles.js';

const on = (id: string) => stationSpot(CAVE, id)!;
const route = (...ids: string[]) =>
  ids
    .slice(1)
    .reduce(
      (overlay, id) => drawTo(CAVE, overlay, on(id)),
      newPart(emptyAnnotation(CAVE), on(ids[0])).overlay,
    );
const names = (part: { points: { node?: string | null }[] }, handles: number[]) =>
  handles.map((i) => part.points[i].node);

describe('chosenHandles', () => {
  it('keeps only the ends of a way that is the shortest', () => {
    const [part] = route('a', 'd').parts!;
    expect(names(part, chosenHandles(CAVE, part))).toEqual(['a', 'd']);
  });

  it('keeps the turn and the places where the kind changes', () => {
    const [part] = setLegKind(route('a', 'd'), '1', 1, 1, 'scooter').parts!;
    expect(names(part, chosenHandles(CAVE, part))).toEqual(['a', 'b', 'c', 'd']);
    const [plain] = route('a', 'd').parts!;
    expect(names(plain, chosenHandles(CAVE, plain, 2))).toEqual(['a', 'c', 'd']);
  });

  it('keeps the stations that make another way than the shortest', () => {
    const square = drawn({ a: [0, 0], b: [10, 0], c: [10, 10], d: [0, 30] }, [
      'a-b',
      'b-c',
      'c-d',
      'a-d',
    ]);
    const spot = (id: string) => stationSpot(square, id)!;
    let overlay = newPart(emptyAnnotation(square), spot('a')).overlay;
    for (const id of ['b', 'c', 'd']) overlay = drawTo(square, overlay, spot(id));
    const [part] = overlay.parts!;
    const handles = chosenHandles(square, part);
    expect(handles.length).toBeGreaterThan(2);
    let again = newPart(emptyAnnotation(square), part.points[handles[0]]).overlay;
    for (const i of handles.slice(1)) again = drawTo(square, again, part.points[i]);
    expect(again.parts![0].points.map((p) => p.node)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('counts a leg as on the line when its stations are joined, though another way is shorter', () => {
    const long = drawn({ a: [0, 0], b: [100, 0], c: [50, 5] }, ['a-b', 'a-c', 'c-b']);
    long.edges[0].distance = 500;
    const part = {
      id: '1',
      points: [stationSpot(long, 'a')!, stationSpot(long, 'b')!],
    };
    expect(legsOnLine(long, part)).toEqual([true]);
    expect(chosenHandles(long, part)).toEqual([0, 1]);
  });

  it('gives every point of a part off the line a handle', () => {
    const part = {
      id: '1',
      points: [
        { x: 0, y: 50 },
        { x: 20, y: 60 },
        { x: 40, y: 50 },
      ],
    };
    expect(chosenHandles(CAVE, part)).toEqual([0, 1, 2]);
    expect(legsOnLine(CAVE, part)).toEqual([false, false]);
  });
});
