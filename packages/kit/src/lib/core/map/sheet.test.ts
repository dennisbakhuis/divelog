import { describe, expect, it } from 'vitest';
import {
  escapeXml,
  mapSheet,
  overlayShapes,
  PICTURE_MAX_PIXELS,
  pictureSize,
  resized,
  sheetFileName,
  type SheetInput,
} from './sheet.js';
import { MARK_SIGNS } from '#lib/core/dive/signs.js';
import { normalizeSiteMap, type DiveMapAnnotation } from '#lib/core/dive/sitemap.js';

const sign = () => '<circle class="dot" r="4"/>';
const EVIL = `<script>alert("x")</script> & 'so' ]]> \u0007\ufffe`;

function lake(extra: Record<string, unknown> = {}) {
  return normalizeSiteMap({
    kind: 'sitemap',
    nodes: [
      { id: 'a', x: 0, y: 0, type: 'entry', label: 'Steps' },
      { id: 'b', x: 80, y: 20, type: 'object', object_kind: 'bus', label: 'Bus', depth: 9 },
    ],
    ...extra,
  });
}

const sheet = (input: Partial<SheetInput> = {}) => mapSheet({ map: lake(), sign, ...input });

function parsed(svg: string): Document {
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(document.querySelector('parsererror')).toBeNull();
  return document;
}

const words = (svg: string) => [...parsed(svg).querySelectorAll('text')].map((t) => t.textContent);

describe('the sheet of a map', () => {
  it('has title, scale bar, north arrow and legend on white', () => {
    const { svg } = sheet({ title: 'The lake', subtitle: 'Dive #4' });
    expect(words(svg)).toEqual(
      expect.arrayContaining(['The lake', 'Dive #4', 'N', '10 m', 'Entry / exit', 'Bus', '↓9 m']),
    );
    expect(svg).toContain('fill="#fff"');
    expect(svg).not.toMatch(/NaN|undefined|Infinity|var\(--dl|url\(|href=/);
  });

  it('says so for a drawing that is not to scale', () => {
    expect(words(sheet({ map: lake({ to_scale: false }) }).svg)).toContain('Not to scale');
  });

  it('turns the north arrow with the map', () => {
    expect(sheet({ map: lake({ north: 90 }) }).svg).toContain('rotate(-90)');
  });

  it('is landscape for a wide map and portrait for a tall one', () => {
    expect(sheet()).toMatchObject({ landscape: true, width: 1123, height: 794 });
    const tall = lake({
      nodes: [
        { id: 'a', x: 0, y: 0, type: 'entry' },
        { id: 'b', x: 10, y: 90, type: 'end' },
      ],
    });
    expect(sheet({ map: tall })).toMatchObject({ landscape: false, width: 794, height: 1123 });
  });

  it('keeps every name and note of the map as text, never as markup', () => {
    const map = lake({
      title: EVIL,
      nodes: [
        { id: 'a', x: 0, y: 0, type: 'entry', label: EVIL, color: '"/><script>' },
        { id: 'b', x: 80, y: 20, type: 'object', object_kind: 'text', label: EVIL },
      ],
      edges: [{ from: 'a', to: 'b', note: EVIL, distance: 3 }],
      areas: [{ id: 'r', kind: 'sand', label: EVIL, points: [{ x: 0, y: 50 }] }],
      lines: [
        {
          id: 'l',
          kind: 'path',
          label: EVIL,
          points: [
            { x: 0, y: 40 },
            { x: 90, y: 40 },
          ],
        },
      ],
    });
    const { svg } = mapSheet({
      map,
      sign,
      subtitle: EVIL,
      note: EVIL,
      credit: EVIL,
      overlay: [{ type: 'pin', at: { x: 5, y: 5 }, note: EVIL }],
    });
    const document = parsed(svg);
    expect(document.querySelector('script')).toBeNull();
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('\u0007');
    expect(svg).not.toContain('\ufffe');
    expect(words(svg).some((t) => t?.startsWith('<script>alert("x")</script> & \'so\''))).toBe(
      true,
    );
  });

  it('cuts no character XML cannot hold into the text', () => {
    expect(escapeXml('a\ud800b\u0000c\n<')).toBe('abc &lt;');
  });

  it('leaves a name without an object out of the legend, and writes it without a sign', () => {
    const map = lake({
      nodes: [{ id: 't', x: 0, y: 0, type: 'object', object_kind: 'text', label: 'Deep end' }],
    });
    const { svg } = mapSheet({ map, sign: () => '<path class="never"/>' });
    expect(words(svg).filter((t) => t === 'Deep end')).toHaveLength(1);
    expect(words(svg)).not.toContain('Only a name');
    expect(svg).not.toContain('class="never"');
  });

  it('does not let a long shore shrink the features', () => {
    const map = lake({
      lines: [
        {
          id: 's',
          kind: 'shoreline',
          points: [
            { x: -900, y: 40 },
            { x: 900, y: 40 },
          ],
        },
      ],
      nodes: [
        { id: 'a', x: 0, y: 0, type: 'entry' },
        { id: 'b', x: 40, y: 20, type: 'end' },
        { id: 'c', x: 20, y: 30, type: 'end' },
      ],
    });
    expect(words(mapSheet({ map, sign }).svg)).toContain('5 m');
  });

  it('lists the notes of a dive under its numbers', () => {
    const overlay = [{ type: 'pin' as const, at: { x: 5, y: 5 }, note: 'Pike here' }];
    expect(words(sheet({ overlay, note: 'A calm dive' }).svg)).toEqual(
      expect.arrayContaining(['1', 'Pike here', 'A calm dive']),
    );
  });
});

describe('what a dive draws', () => {
  const map = normalizeSiteMap({
    kind: 'stickmap',
    nodes: [
      { id: 'a', x: 0, y: 0, type: 'entrance' },
      { id: 'b', x: 30, y: 0 },
      { id: 'c', x: 60, y: 0 },
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ],
  });
  const annotation: DiveMapAnnotation = {
    map_id: 'm',
    revision: 1,
    route: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'b' },
    ],
    turn: 'c',
    pins: [{ id: 'p', x: 1, y: 2, note: 'here' }],
    path: [],
    turn_at: null,
    note: '',
  };

  it('is the way in, the way out on top of it, the turn and the notes', () => {
    expect(overlayShapes(map, { shown: annotation })).toMatchObject([
      { type: 'line', way: 'in', points: [{ x: 0 }, { x: 30 }, { x: 60 }] },
      { type: 'line', way: 'out', points: [{ x: 60 }, { x: 30 }] },
      { type: 'turn', at: { x: 60 } },
      { type: 'pin', note: 'here' },
    ]);
  });

  it('splits a drawn track at its turning point', () => {
    const path = [0, 1, 2].map((x) => ({ x, y: 0 }));
    const shapes = overlayShapes(map, {
      shown: { ...annotation, route: [], turn: null, pins: [], path, turn_at: 1 },
    });
    expect(shapes).toMatchObject([
      { way: 'in', points: path.slice(0, 2) },
      { way: 'out', points: path.slice(1) },
      { type: 'turn', at: path[1] },
    ]);
  });

  it('draws loose parts, and a turn between two stations', () => {
    const shapes = overlayShapes(map, {
      shown: { ...annotation, route: [{ from: 'a', to: 'b' }], turn: null, pins: [] },
      phases: ['out'],
      pieces: [
        {
          points: [
            { x: 30, y: 0 },
            { x: 40, y: 9 },
          ],
          phase: 'in',
          kind: 'scooter',
        },
      ],
      turnAt: { x: 45, y: 0 },
    });
    expect(shapes).toEqual([
      expect.objectContaining({ way: 'in', points: [expect.anything(), { x: 40, y: 9 }] }),
      expect.objectContaining({ way: 'out' }),
      { type: 'turn', at: { x: 45, y: 0 } },
    ]);
  });
});

describe('the kinds of legs and marks on paper', () => {
  const line = (kind?: string) => ({
    type: 'line' as const,
    way: 'in' as const,
    points: [
      { x: 0, y: 0 },
      { x: 80, y: 20 },
    ],
    kind,
  });
  const pin = (note: string, kind?: string) => ({
    type: 'pin' as const,
    at: { x: 5, y: 5 },
    note,
    kind,
  });

  it('are drawn with their sign and named in the key', () => {
    const { svg } = sheet({
      overlay: [line('scooter'), line('surface'), pin('', 'scooter_left'), pin('A pike')],
    });
    expect(words(svg)).toEqual(
      expect.arrayContaining(['By scooter', 'At the surface', 'Scooter left', 'A pike', '2']),
    );
    expect(svg).toContain('stroke-dasharray="1 8"');
    // Its flag on the map and in the key; the plain note keeps its pin.
    expect(svg.split(MARK_SIGNS.scooter_left[0][1])).toHaveLength(3);
    expect(svg.split('M0 0L-7 -12A')).toHaveLength(2);
  });

  it('have the number of their note', () => {
    const { svg } = sheet({ overlay: [pin('A pike', 'seen'), pin('An eel', 'seen')] });
    for (const number of ['1', '2'])
      expect(words(svg).filter((word) => word === number)).toHaveLength(2);
  });

  it('leave a line in sight that was swum in and gone out by scooter', () => {
    const map = lake();
    const [a, b] = map.nodes;
    const piece = (phase: 'in' | 'out', kind: string | null) => ({
      phase,
      kind,
      points: phase === 'in' ? [a, b] : [b, a],
    });
    const drawn = (...pieces: ReturnType<typeof piece>[]) => {
      const shown = { route: [], path: [], pins: [], turn: null } as unknown as DiveMapAnnotation;
      const overlay = overlayShapes(map, { shown, pieces });
      const lines = [...parsed(sheet({ overlay }).svg).querySelectorAll('svg svg > polyline')];
      return lines.map((l) =>
        ['stroke', 'stroke-width', 'stroke-dasharray'].map((at) => l.getAttribute(at)),
      );
    };
    // The scooter over the solid line, with gaps in its core too.
    const [swum, wide, core] = drawn(piece('in', null), piece('out', 'scooter'));
    expect([swum[1], wide[1], core[0]]).toEqual(['5', '7', '#fff']);
    expect(core[2]).toBe(wide[2]);
    expect(core[2]).not.toBeNull();
    // Swum back: a thin line within the core.
    expect(drawn(piece('in', 'scooter'), piece('out', null)).map((l) => l[1])).toEqual([
      '7',
      '2.5',
      '2.6',
    ]);
    for (const [first, second] of [
      ['surface', null],
      [null, 'surface'],
    ])
      expect(drawn(piece('in', first), piece('out', second)).at(-1)![2]).toBe('1 8');
  });

  it('are not in the key of a dive without them', () => {
    const { svg } = sheet({ overlay: [line(), pin('A pike')] });
    expect(words(svg).join()).not.toMatch(/scooter|surface|Note/i);
  });
});

describe('the saved picture', () => {
  it('is at least 3000 pixels long and within the canvas of a phone', () => {
    for (const [w, h] of [
      [1123, 794],
      [794, 1123],
      [1000, 1000],
    ]) {
      const size = pictureSize(w, h);
      expect(Math.max(size.width, size.height)).toBeGreaterThanOrEqual(3000);
      expect(size.width * size.height).toBeLessThanOrEqual(PICTURE_MAX_PIXELS);
    }
    const huge = pictureSize(100, 100, 9000);
    expect(huge.width * huge.height).toBeLessThanOrEqual(PICTURE_MAX_PIXELS);
  });

  it('asks the drawing for that size and keeps its frame', () => {
    const made = sheet();
    const svg = resized(made, 3600, 2545);
    expect(svg).toContain('width="3600" height="2545" viewBox="0 0 1123 794"');
  });

  it('has a plain file name', () => {
    expect(sheetFileName('Carrière de Lillé / 2!')).toBe('carriere-de-lille-2.png');
    expect(sheetFileName('<>')).toBe('map.png');
  });
});
