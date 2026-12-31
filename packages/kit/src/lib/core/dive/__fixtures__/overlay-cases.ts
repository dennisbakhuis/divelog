import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { OldMap, PlaceMap } from '../overlay.js';
import type { DiveMapAnnotation } from '../sitemap.js';

type Spot = [number, number, string?];
type RawMap = {
  known?: boolean;
  nodes: Record<string, [number, number]>;
  edges: string[];
  objects?: string[];
  lines?: Record<string, [number, number][]>;
  areas?: Record<string, [number, number][]>;
  renamed?: Record<string, string>;
};

export type OverlayCase = {
  name: string;
  row: string;
  was: RawMap | null;
  map: RawMap;
  overlay: Partial<DiveMapAnnotation>;
  expect: {
    state: string;
    code?: string;
    parts: { points?: Spot[]; ends?: Spot[]; legs: string[]; kinds?: (string | null)[] }[];
    turn?: Spot;
    pins?: [number, number][];
    through?: string[];
    not?: string[];
  };
};

/** The cases that the server runs too: `schema/cases/overlay-placement.json`. */
export const OVERLAY_CASES = (
  JSON.parse(readFileSync(resolve('../../schema/cases/overlay-placement.json'), 'utf8')) as {
    cases: OverlayCase[];
  }
).cases;

export function caseMap(raw: RawMap, revision = 1): PlaceMap & OldMap {
  const shapes = (list: Record<string, [number, number][]> = {}) =>
    Object.entries(list).map(([id, points]) => ({
      id,
      points: points.map(([x, y]) => ({ x, y })),
    }));
  return {
    known: raw.known,
    revision,
    ...(raw.renamed ? { renamed: raw.renamed } : {}),
    renamed_nodes: raw.renamed ?? {},
    nodes: Object.entries(raw.nodes ?? {}).map(([id, [x, y]]) => ({
      id,
      x,
      y,
      type: raw.objects?.includes(id) ? 'object' : 'station',
    })),
    edges: (raw.edges ?? []).map((e) => {
      const [from, to] = e.split('-');
      return { from, to };
    }),
    lines: shapes(raw.lines),
    areas: shapes(raw.areas),
  };
}

export function caseOverlay(raw: Partial<DiveMapAnnotation>): DiveMapAnnotation {
  return {
    map_id: 'm',
    revision: 1,
    route: [],
    turn: null,
    pins: [],
    path: [],
    turn_at: null,
    note: '',
    ...raw,
  };
}
