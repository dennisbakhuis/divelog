import { beforeEach, describe, expect, it } from 'vitest';
import { knownMark, MARK_GROUPS, MARK_KINDS, markLabel, markOffer, markText } from './marks.js';
import {
  findChoices,
  guessKind,
  inGroups,
  kindInWords,
  kindOffer,
  knownKind,
  OBJECT_GROUPS,
  OBJECT_KINDS,
  objectLabel,
  readRecent,
  rememberRecent,
  TEXT_GROUP,
  TEXT_KIND,
} from './objects.js';
import { MARK_SIGNS, objectSign } from './signs.js';
import { legendFor, mapSummary, normalizeSiteMap } from './sitemap.js';
import { mapThumb } from '../map/thumb.js';

const kinds = (text: string) => findChoices(OBJECT_KINDS, text).map((c) => c.kind);

describe('kinds of objects', () => {
  it('are each there once, in a group that exists', () => {
    expect(new Set(OBJECT_KINDS.map((k) => k.kind)).size).toBe(OBJECT_KINDS.length);
    expect(new Set(OBJECT_KINDS.map((k) => k.label)).size).toBe(OBJECT_KINDS.length);
    const grouped = inGroups(OBJECT_KINDS, OBJECT_GROUPS).flatMap((g) => g.choices);
    expect(grouped).toHaveLength(OBJECT_KINDS.length);
    expect(inGroups(MARK_KINDS, MARK_GROUPS).flatMap((g) => g.choices)).toHaveLength(
      MARK_KINDS.length,
    );
  });

  it('have signs that differ from each other', () => {
    const signs = [
      ...OBJECT_KINDS.map((k) => objectSign(k.kind)?.parts).filter(Boolean),
      ...MARK_KINDS.map((k) => MARK_SIGNS[k.kind]),
    ].map((parts) => JSON.stringify(parts));
    expect(new Set(signs).size).toBe(signs.length);
    expect(signs.join('')).not.toMatch(/NaN|undefined/);
  });

  it('shows a kind of a newer version as "Other" and keeps it as it is', () => {
    const map = normalizeSiteMap({
      kind: 'sitemap',
      nodes: [
        { id: 'a', x: 0, y: 0, type: 'object', object_kind: 'hoverboard' },
        { id: 'b', x: 0, y: 0, type: 'object', object_kind: 'Not a kind!' },
        { id: 'c', x: 0, y: 0, type: 'object', object_kind: 4 },
      ],
    });
    expect(map.nodes.map((n) => n.object_kind)).toEqual(['hoverboard', null, null]);
    expect(normalizeSiteMap(JSON.parse(JSON.stringify(map)))).toEqual(map);
    expect(objectLabel('hoverboard')).toBe('Other object');
    expect(knownKind('constructor')).toBe('other');
    expect(legendFor(map)).toEqual([{ kind: 'object', object: 'other', label: 'Other object' }]);
  });

  it('shows a mark of a newer version as a note', () => {
    expect(knownMark('teleport')).toBe('note');
    expect(knownMark(null)).toBe('note');
    expect(markLabel('scooter_left')).toBe('Scooter left');
    expect(markText({ kind: 'scooter_left', note: '' })).toBe('Scooter left');
    expect(markText({ kind: 'scooter_left', note: 'on the rope' })).toBe(
      'Scooter left: on the rope',
    );
    expect(markText({ note: 'a pike' })).toBe('a pike');
  });
});

describe('finding a kind', () => {
  it.each([
    ['fiets', 'bicycle'],
    ['Vélo', 'bicycle'],
    ['velo', 'bicycle'],
    ['ton', 'barrel'],
    ['boomstronk', 'trunk'],
    ['bus', 'bus'],
    ['scootmobiel', 'mobility'],
    ['amfo', 'amphora'],
    ['anker', 'anchor'],
    ['tank', 'tank'],
  ])('%s is a %s', (text, kind) => {
    expect(kinds(text)[0]).toBe(kind);
  });

  it('finds inside a name and says so when there is nothing', () => {
    expect(kinds('helm')).toContain('helmet');
    expect(kinds('stronk')).toContain('trunk');
    expect(kinds('xyzzy')).toEqual([]);
    expect(kinds('  ')).toEqual([]);
  });

  it('finds marks too', () => {
    expect(findChoices(MARK_KINDS, 'foto')[0].kind).toBe('photo');
    expect(findChoices(MARK_KINDS, 'scooter').map((c) => c.kind)).toEqual([
      'scooter_left',
      'scooter_picked_up',
    ]);
  });
});

describe('guessing a kind from a name', () => {
  it.each([
    ['fiets', 'bicycle'],
    ['6 Vélo', 'bicycle'],
    ['22 Fahrräder', 'bicycle'],
    ['Ton', 'barrel'],
    ['Duikhelm', 'helmet'],
    ['Duikfles', 'cylinder'],
    ['Three-bladed propeller', 'propeller'],
    ['Foremast lying beside the bow', 'mast'],
    ['Klapstoel', 'chair'],
    ['Apache (helikopter)', 'helicopter'],
    ['Scootmobiel', 'mobility'],
    ['Scooter', 'scooter'],
  ])('%s', (name, kind) => {
    expect(guessKind(name)).toBe(kind);
  });

  it.each(['Molen', 'Mammoet', 'Tankbodem', '12', '', 'A bad idea'])(
    'leaves "%s" alone',
    (name) => {
      expect(guessKind(name)).toBeNull();
    },
  );

  it('offers it for an object without a kind only', () => {
    const node = { type: 'object', object_kind: 'other', label: 'fiets' };
    expect(kindOffer(node)).toEqual({ kind: 'bicycle', text: 'Make it a bicycle?' });
    expect(kindOffer({ ...node, object_kind: null })?.kind).toBe('bicycle');
    expect(kindOffer({ ...node, object_kind: 'car' })).toBeNull();
    expect(kindOffer({ ...node, object_kind: 'hoverboard' })).toBeNull();
    expect(kindOffer({ ...node, type: 'station' })).toBeNull();
    expect(kindOffer({ ...node, label: 'Molen' })).toBeNull();
  });

  it('puts the kind in a sentence', () => {
    expect(kindInWords('anchor')).toBe('an anchor');
    expect(kindInWords('tyres')).toBe('tyres');
    expect(kindInWords('chair')).toBe('a chair');
  });
});

describe('the last used', () => {
  beforeEach(() => localStorage.clear());

  it('keeps six, newest first and each once, apart for objects and marks', () => {
    for (const kind of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'c']) rememberRecent('objects', kind);
    expect(readRecent('objects')).toEqual(['c', 'g', 'f', 'e', 'd', 'b']);
    expect(readRecent('marks')).toEqual([]);
  });

  it('starts empty from something that is no list', () => {
    localStorage.setItem('dl-recent:objects', '{"a":1}');
    expect(readRecent('objects')).toEqual([]);
    localStorage.setItem('dl-recent:objects', 'nonsense');
    expect(readRecent('objects')).toEqual([]);
  });
});

describe('a name without an object', () => {
  const map = normalizeSiteMap({
    kind: 'sitemap',
    nodes: [
      { id: 'a', x: 0, y: 0, type: 'object', object_kind: 'text', label: 'Deep end', depth: 9 },
    ],
  });

  it('is found by Dutch and English words, apart from the other groups', () => {
    for (const word of ['tekst', 'naam', 'text', 'only a name'])
      expect(kinds(word)[0]).toBe(TEXT_KIND);
    expect(OBJECT_KINDS.find((k) => k.kind === TEXT_KIND)?.group).toBe(TEXT_GROUP);
    expect(guessKind('Naambord')).not.toBe(TEXT_KIND);
    expect(guessKind('tekst')).toBeNull();
  });

  it('is not in the legend and not counted as an object', () => {
    expect(legendFor(map)).toEqual([]);
    expect(mapSummary(map)).toBe('0 objects · max 9 m');
    expect(mapThumb(map)?.objects).toBeUndefined();
  });
});

describe('a note that is really a mark', () => {
  it.each([
    ['Scooters left', 'scooter_left'],
    ['the scooter picked up again', 'scooter_picked_up'],
    ['Stage dropped here.', 'cylinder_left'],
    ['our tanks were picked up', 'cylinder_picked_up'],
    ['Scooter left of the wreck', null],
    ['turned left', null],
    ['found the jump', null],
  ])('%s', (note, kind) => {
    expect(markOffer({ note })).toBe(kind);
  });

  it('is not offered for what is a mark already', () => {
    expect(markOffer({ kind: 'seen', note: 'scooter left' })).toBeNull();
  });
});
