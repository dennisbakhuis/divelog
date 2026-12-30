/**
 * The marks of one dive, on the overlay over a map: where a scooter was left, a stop, something
 * seen. An object belongs to the place and is in `objects.ts`.
 */

import { type SignChoice } from './objects.js';

export const MARK_GROUPS = ['Along the way', 'Left and picked up', 'On the line'] as const;

const KINDS = [
  {
    kind: 'note',
    label: 'Note',
    group: 'Along the way',
    terms: ['notitie', 'opmerking', 'text', 'tekst', 'remark'],
  },
  {
    kind: 'seen',
    label: 'Seen',
    group: 'Along the way',
    terms: ['gezien', 'animal', 'dier', 'fish', 'vis', 'sighting'],
  },
  { kind: 'photo', label: 'Photo', group: 'Along the way', terms: ['foto', 'picture', 'camera'] },
  {
    kind: 'stop',
    label: 'Stop',
    group: 'Along the way',
    terms: ['deco', 'safety stop', 'veiligheidsstop', 'decostop', 'pauze'],
  },
  {
    kind: 'careful',
    label: 'Careful',
    group: 'Along the way',
    terms: ['danger', 'gevaar', 'pas op', 'hazard', 'current', 'stroming', 'silt', 'lost line'],
  },
  {
    kind: 'scooter_left',
    label: 'Scooter left',
    group: 'Left and picked up',
    terms: ['scooter achtergelaten', 'dpv', 'scooter drop', 'scooter neergelegd'],
  },
  {
    kind: 'scooter_picked_up',
    label: 'Scooter picked up',
    group: 'Left and picked up',
    terms: ['scooter opgehaald', 'dpv', 'scooter pick-up', 'scooter opgepakt'],
  },
  {
    kind: 'cylinder_left',
    label: 'Cylinder left',
    group: 'Left and picked up',
    terms: ['fles achtergelaten', 'stage', 'tank drop', 'stage drop', 'fles neergelegd'],
  },
  {
    kind: 'cylinder_picked_up',
    label: 'Cylinder picked up',
    group: 'Left and picked up',
    terms: ['fles opgehaald', 'stage', 'tank pick-up', 'stage pick-up', 'fles opgepakt'],
  },
  {
    kind: 'jump',
    label: 'Jump or gap laid',
    group: 'On the line',
    terms: ['jump', 'gap', 'sprong', 'jump gelegd'],
  },
  {
    kind: 'reel',
    label: 'Reel tied off',
    group: 'On the line',
    terms: ['reel', 'tie-off', 'spool', 'haspel', 'vastgemaakt', 'primary'],
  },
  {
    kind: 'cookie',
    label: 'Cookie or arrow placed',
    group: 'On the line',
    terms: ['cookie', 'arrow', 'pijl', 'koekje', 'rem', 'line marker'],
  },
] as const satisfies readonly (SignChoice & { group: (typeof MARK_GROUPS)[number] })[];

export type MarkKind = (typeof KINDS)[number]['kind'];

export const MARK_KINDS: readonly SignChoice<MarkKind>[] = KINDS;

const BY_KIND = new Map<string, SignChoice<MarkKind>>(KINDS.map((k) => [k.kind, k]));

/** The mark as this version can draw and name it: one it does not know shows as a note. */
export function knownMark(kind: string | null | undefined): MarkKind {
  return BY_KIND.get(kind ?? '')?.kind ?? 'note';
}

/** What a mark says to a reader: what it is, and its text; a plain note is its text alone. */
export function markText(pin: { kind?: string | null; note: string }): string {
  const kind = knownMark(pin.kind);
  return [kind === 'note' ? '' : markLabel(kind), pin.note.trim()].filter(Boolean).join(': ');
}

export function markLabel(kind: string | null | undefined): string {
  return BY_KIND.get(knownMark(kind))!.label;
}

const GEAR = /^(?:(?:the|our|my) )?(scooters?|dpvs?|cylinders?|tanks?|stages?)\b/;
const LEFT = /\b(?:left|dropped|parked)(?: here)?$/;
const PICKED_UP = /\b(?:picked up|collected)(?: again)?(?: here)?$/;

/** The mark a note describes in full: "Scooters left" is a scooter that was left. */
export function markOffer(pin: { kind?: string | null; note: string }): MarkKind | null {
  if (knownMark(pin.kind) !== 'note') return null;
  const words = pin.note.trim().toLowerCase().replace(/[.!]$/, '');
  const gear = GEAR.exec(words)?.[1];
  if (!gear || words.split(/\s+/).length > 6) return null;
  const thing = /^(?:scooter|dpv)/.test(gear) ? 'scooter' : 'cylinder';
  if (PICKED_UP.test(words)) return `${thing}_picked_up`;
  return LEFT.test(words) ? `${thing}_left` : null;
}
