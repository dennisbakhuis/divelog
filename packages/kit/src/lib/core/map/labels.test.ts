import { describe, expect, it } from 'vitest';
import {
  PRIORITY,
  around,
  centred,
  overlaps,
  placeLabels,
  rotatedBounds,
  textWidth,
  under,
  type LabelCandidate,
} from './labels.js';

function label(id: string, x: number, y: number, priority: number, w = 60, h = 14): LabelCandidate {
  return { id, priority, options: around({ x, y }, w, h, 8) };
}

describe('placeLabels', () => {
  it('keeps labels that do not touch in their first spot', () => {
    const placed = placeLabels([label('a', 0, 0, 1), label('b', 0, 200, 1)]);
    expect(placed.get('a')?.slot).toBe('right');
    expect(placed.get('b')?.slot).toBe('right');
  });

  it('moves a later label to its next free spot', () => {
    const placed = placeLabels([label('a', 0, 0, 1), label('b', 0, 10, 1)]);
    expect(placed.get('a')?.slot).toBe('right');
    expect(placed.get('b')?.slot).toBe('left');
  });

  it('lets the more important label win, whatever the input order', () => {
    const crowd = [0, 1, 2, 3, 4].map((i) => label(`object-${i}`, i * 3, i * 3, PRIORITY.object));
    const entry = label('entry', 6, 6, PRIORITY.entry);
    const placed = placeLabels([...crowd, entry]);
    expect(placed.get('entry')?.slot).toBe('right');
    expect(placed.size).toBeLessThan(crowd.length + 1);
  });

  it('never returns two labels that overlap', () => {
    const many = Array.from({ length: 80 }, (_, i) =>
      label(`n${i}`, (i * 37) % 300, (i * 53) % 200, i % 5),
    );
    const boxes = [...placeLabels(many).values()].map((p) => p.box);
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i], boxes[j])).toBe(false);
  });

  it('keeps labels off symbols, except their own', () => {
    const symbol = { x: 60, y: -10, w: 20, h: 20, owner: 'other' };
    const own = { x: -10, y: -10, w: 20, h: 20, owner: 'a' };
    const placed = placeLabels([label('a', 0, 0, 1)], [own, symbol]);
    expect(placed.get('a')?.slot).toBe('left');
  });

  it('drops a label with no free spot at all', () => {
    const wall = { x: -500, y: -500, w: 1000, h: 1000 };
    expect(placeLabels([label('a', 0, 0, 1)], [wall]).size).toBe(0);
  });

  it('puts a sublabel under its parent, and drops it with the parent', () => {
    const name = label('name', 0, 0, PRIORITY.object);
    const depth: LabelCandidate = {
      id: 'depth',
      priority: PRIORITY.sublabel,
      parent: 'name',
      options: [],
      follow: (box) => [{ slot: 'below', box: under(box, 'right', 30, 12) }],
    };
    const placed = placeLabels([depth, name]);
    const parent = placed.get('name')!.box;
    expect(placed.get('depth')?.box).toEqual({ x: parent.x, y: parent.y + parent.h, w: 30, h: 12 });

    const blocked = placeLabels([depth, name], [{ x: -500, y: -500, w: 1000, h: 1000 }]);
    expect(blocked.has('name')).toBe(false);
    expect(blocked.has('depth')).toBe(false);
  });

  it('drops a sublabel that would run into a neighbour', () => {
    const name = label('name', 0, 0, PRIORITY.object);
    const neighbour = {
      id: 'n',
      priority: PRIORITY.feature,
      options: centred({ x: 40, y: 18 }, 40, 10),
    };
    const depth: LabelCandidate = {
      id: 'depth',
      priority: PRIORITY.sublabel,
      parent: 'name',
      options: [],
      follow: (box) => [{ slot: 'below', box: under(box, 'right', 30, 12) }],
    };
    const placed = placeLabels([name, neighbour, depth]);
    expect(placed.has('name')).toBe(true);
    expect(placed.has('n')).toBe(true);
    expect(placed.has('depth')).toBe(false);
  });
});

describe('label geometry', () => {
  it('estimates wider text for longer and capital-heavy strings', () => {
    expect(textWidth('Baum', 12)).toBeLessThan(textWidth('Weihnachtsbaumwald', 12));
    expect(textWidth('MMMM', 12)).toBeGreaterThan(textWidth('iiii', 12));
    expect(textWidth('abc', 24)).toBeCloseTo(textWidth('abc', 12) * 2);
  });

  it('bounds a turned label', () => {
    const flat = rotatedBounds({ x: 0, y: 0 }, 40, 10, 0);
    expect(flat).toEqual({ x: -20, y: -5, w: 40, h: 10 });
    const upright = rotatedBounds({ x: 0, y: 0 }, 40, 10, 90);
    expect(upright.w).toBeCloseTo(10);
    expect(upright.h).toBeCloseTo(40);
  });

  it('aligns a sublabel with the side its parent sits on', () => {
    const parent = { x: 10, y: 0, w: 50, h: 14 };
    expect(under(parent, 'right', 20, 12).x).toBe(10);
    expect(under(parent, 'left', 20, 12).x).toBe(40);
    expect(under(parent, 'above', 20, 12).x).toBe(25);
  });
});
