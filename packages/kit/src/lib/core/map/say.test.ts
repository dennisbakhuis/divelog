import { expect, it } from 'vitest';
import { normalizeSiteMap } from '../dive/sitemap.js';
import type { Hit } from './act.js';
import { describeHit } from './say.js';

const map = normalizeSiteMap({
  nodes: [
    { id: 'a', x: 0, y: 0, type: 't', depth: 24.6 },
    { id: 'b', x: 30, y: 0, label: 'Glory Run' },
    { id: 'c', x: 0, y: 9, type: 'object', object_kind: 'bus', label: 'Old bus' },
    { id: 'd', x: 0, y: 1, depth: 1 },
  ],
  edges: [{ from: 'a', to: 'b', note: 'low' }],
  lines: [
    {
      id: 'l',
      kind: 'depth',
      depth: 6,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    },
  ],
});
const pins = [{ id: 'p', x: 0, y: 0, note: 'Turtle' }];

it.each<[Hit, string]>([
  [{ on: 'node', id: 'a' }, 'T, 24.6 metres, 1 line'],
  [{ on: 'node', id: 'b' }, 'Glory Run, station, 1 line'],
  [{ on: 'node', id: 'c' }, 'Old bus, bus'],
  [{ on: 'node', id: 'd' }, 'Station, 1 metre'],
  [{ on: 'edge', from: 'b', to: 'a', at: 0.2 }, 'Line, 30 metres, low'],
  [{ on: 'line', id: 'l' }, 'Depth contour, 6 metres'],
  [{ on: 'point', of: 'line', id: 'l', index: 1 }, 'Point 2 of 2'],
  [{ on: 'pin', id: 'p' }, 'Mark 1, Turtle'],
  [{ on: 'text', of: { on: 'node', id: 'b' }, part: 'name' }, 'Name, Glory Run, station, 1 line'],
  [{ on: 'node', id: 'gone' }, ''],
  [{ on: 'nothing' }, ''],
])('says %j as %s', (hit, words) => {
  expect(describeHit(map, pins, hit)).toBe(words);
});
