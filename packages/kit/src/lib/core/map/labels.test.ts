import { describe, expect, it } from 'vitest';
import {
  PRIORITY,
  around,
  centred,
  crosses,
  inside,
  overlaps,
  placeLabels,
  rotatedBounds,
  textWidth,
  under,
  withinPolygon,
  type LabelCandidate,
  type Segment,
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

describe('placeLabels with a name that has to be there', () => {
  const all = (hard = false) => [{ x: -200, y: -200, w: 400, h: 400, hard }];
  const entry = { ...label('entry', 0, 0, PRIORITY.entry), must: true };

  it('lays it over symbols when no spot is free, where it hides the fewest', () => {
    expect(placeLabels([label('object', 0, 0, PRIORITY.object)], all()).size).toBe(0);
    const right = { x: 10, y: -5, w: 10, h: 10 };
    expect(placeLabels([entry], [...all(), right]).get('entry')?.slot).toBe('left');
  });

  it('never lays it over another name or the buttons', () => {
    expect(placeLabels([entry], all(true)).size).toBe(0);
    const names = around({ x: 0, y: 0 }, 60, 14, 8).map(({ slot, box }) => ({
      id: slot,
      priority: PRIORITY.entry - 1,
      fixed: true,
      options: [{ slot, box }],
    }));
    expect(placeLabels([...names, entry], all()).has('entry')).toBe(false);
  });
});

describe('placeLabels in a frame', () => {
  const frame = { x: 0, y: 0, w: 200, h: 100 };

  it('takes a spot inside the frame over a preferred one that would run off it', () => {
    const placed = placeLabels([label('a', 180, 50, 1)], [], { frame });
    expect(placed.get('a')?.slot).toBe('left');
    expect(inside(placed.get('a')!.box, frame)).toBe(true);
  });

  it('drops a label that fits nowhere inside the frame', () => {
    expect(placeLabels([label('a', 250, 50, 1)], [], { frame }).size).toBe(0);
    expect(placeLabels([label('a', 100, 50, 1, 210)], [], { frame }).size).toBe(0);
  });

  it('keeps every label inside the frame and clear of a control group', () => {
    const controls = { x: 0, y: 0, w: 44, h: 100 };
    const many = Array.from({ length: 40 }, (_, i) =>
      label(`n${i}`, (i * 37) % 220, (i * 23) % 110, i % 5, 40, 12),
    );
    for (const { box } of placeLabels(many, [controls], { frame }).values()) {
      expect(inside(box, frame)).toBe(true);
      expect(overlaps(box, controls)).toBe(false);
    }
  });

  it('keeps the gap it is given between labels', () => {
    const a = { id: 'a', priority: 1, options: centred({ x: 0, y: 0 }, 40, 10) };
    const b = { id: 'b', priority: 1, options: centred({ x: 42, y: 0 }, 40, 10) };
    expect(placeLabels([a, b], [], { pad: 1 }).size).toBe(2);
    expect(placeLabels([a, b], [], { pad: 3 }).size).toBe(1);
  });
});

describe('placeLabels with lines to avoid', () => {
  const route: Segment = { a: { x: 20, y: -50 }, b: { x: 20, y: 50 }, weight: 8 };

  it('moves a label off the route to a clean spot', () => {
    expect(placeLabels([label('a', 0, 0, 1)]).get('a')?.slot).toBe('right');
    expect(placeLabels([label('a', 0, 0, 1)], [], { segments: [route] }).get('a')?.slot).toBe(
      'left',
    );
  });

  it('crosses the cheapest line when every spot crosses one', () => {
    const left: Segment = { a: { x: -20, y: -50 }, b: { x: -20, y: 50 }, weight: 1 };
    const across: Segment = { a: { x: -100, y: -12 }, b: { x: 100, y: -12 }, weight: 8 };
    const below: Segment = { a: { x: -100, y: 15 }, b: { x: 100, y: 15 }, weight: 8 };
    const placed = placeLabels([label('a', 0, 0, 1)], [], {
      segments: [route, left, across, below],
    });
    expect(placed.get('a')?.slot).toBe('left');
  });

  it('counts a line once however often a spot crosses it', () => {
    const zigzag: Segment[] = [
      { a: { x: 15, y: -50 }, b: { x: 30, y: 0 }, weight: 1, line: 'shore' },
      { a: { x: 30, y: 0 }, b: { x: 15, y: 50 }, weight: 1, line: 'shore' },
    ];
    const left: Segment = { a: { x: -20, y: -50 }, b: { x: -20, y: 50 }, weight: 1.5 };
    const across: Segment = { a: { x: -100, y: -12 }, b: { x: 100, y: -12 }, weight: 8 };
    const below: Segment = { a: { x: -100, y: 15 }, b: { x: 100, y: 15 }, weight: 8 };
    const segments = [...zigzag, left, across, below];
    expect(placeLabels([label('a', 0, 0, 1)], [], { segments }).get('a')?.slot).toBe('right');
    const apart = segments.map((s) => ({ ...s, line: undefined }));
    expect(placeLabels([label('a', 0, 0, 1)], [], { segments: apart }).get('a')?.slot).toBe('left');
  });

  it('still places a label that can only cross, rather than dropping it', () => {
    const only = { id: 'a', priority: 1, options: centred({ x: 20, y: 0 }, 40, 10) };
    expect(placeLabels([only], [], { segments: [route] }).has('a')).toBe(true);
  });

  it('lets a label sit on its own line', () => {
    const own = { ...route, owner: 'a' };
    expect(placeLabels([label('a', 0, 0, 1)], [], { segments: [own] }).get('a')?.slot).toBe(
      'right',
    );
  });

  it('never trades a free spot for a collision to avoid a line', () => {
    const wall = { x: -200, y: -200, w: 190, h: 400 };
    const placed = placeLabels([label('a', 0, 0, 1)], [wall], { segments: [route] });
    expect(placed.get('a')?.slot).not.toBe('left');
  });
});

describe('label geometry', () => {
  it('finds a segment through a box, and misses one beside it', () => {
    const box = { x: 0, y: 0, w: 10, h: 10 };
    expect(crosses({ x: -5, y: 5 }, { x: 15, y: 5 }, box)).toBe(true);
    expect(crosses({ x: 2, y: 2 }, { x: 3, y: 3 }, box)).toBe(true);
    expect(crosses({ x: -5, y: -5 }, { x: 15, y: 15 }, box)).toBe(true);
    expect(crosses({ x: -5, y: 12 }, { x: 15, y: 12 }, box)).toBe(false);
    expect(crosses({ x: -5, y: 0 }, { x: 5, y: -10 }, box)).toBe(false);
    expect(crosses({ x: 20, y: 5 }, { x: 30, y: 5 }, box)).toBe(false);
  });

  it('tells a point inside a polygon from one outside it', () => {
    const l = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 4 },
      { x: 4, y: 4 },
      { x: 4, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(withinPolygon({ x: 2, y: 8 }, l)).toBe(true);
    expect(withinPolygon({ x: 8, y: 2 }, l)).toBe(true);
    expect(withinPolygon({ x: 8, y: 8 }, l)).toBe(false);
    expect(withinPolygon({ x: 2, y: 2 }, [])).toBe(false);
  });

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
