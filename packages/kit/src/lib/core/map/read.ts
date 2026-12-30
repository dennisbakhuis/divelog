/** A map and a dive on it as lists of words, for who cannot see or point at the drawing. */

import {
  drawnLength,
  isObjectNode,
  type MapNode,
  type MapPoint,
  type SiteMap,
} from '../dive/sitemap.js';
import { markLabel } from '../dive/marks.js';
import { legMetres } from '../dive/overlay-text.js';
import type { PlacedOverlay, PlacedPart } from '../dive/overlay.js';
import { describeHit } from './say.js';

export type MapReading = {
  /** The stations along the lines, from the entrance on; each says how it hangs on the ones before. */
  stations: string[];
  objects: string[];
  /** Shores, contours, areas and the like. */
  shapes: string[];
  /** The way of the dive with its marks; empty without a dive. */
  dive: string[];
};

type Walked = { node: MapNode; from: MapNode | null; metres: number | null };

/** Every station once, following each line to its end before the next side passage. */
export function walkStations(map: SiteMap): Walked[] {
  const stations = map.nodes.filter((node) => !isObjectNode(node));
  const byId = new Map(stations.map((node) => [node.id, node]));
  const lines = new Map<string, { to: string; metres: number | null }[]>();
  for (const edge of map.edges) {
    if (!byId.has(edge.from) || !byId.has(edge.to)) continue;
    const metres = edge.distance ?? (map.to_scale ? drawnLength(map, edge) : null);
    lines.set(edge.from, [...(lines.get(edge.from) ?? []), { to: edge.to, metres }]);
    lines.set(edge.to, [...(lines.get(edge.to) ?? []), { to: edge.from, metres }]);
  }
  const isStart = (node: MapNode) => node.type === 'entrance' || node.type === 'entry';
  const seen = new Set<string>();
  const out: Walked[] = [];
  for (const start of [...stations.filter(isStart), ...stations]) {
    const open: Walked[] = [{ node: start, from: null, metres: null }];
    while (open.length) {
      const next = open.pop()!;
      if (seen.has(next.node.id)) continue;
      seen.add(next.node.id);
      out.push(next);
      for (const { to, metres } of [...(lines.get(next.node.id) ?? [])].reverse())
        if (!seen.has(to)) open.push({ node: byId.get(to)!, from: next.node, metres });
    }
  }
  return out;
}

const metresOf = (value: number) => {
  const whole = Math.round(value);
  return `${whole} ${whole === 1 ? 'metre' : 'metres'}`;
};

function nearestStation(stations: readonly MapNode[], pin: MapPoint): MapNode | null {
  const gap = (node: MapNode) => Math.hypot(node.x - pin.x, node.y - pin.y);
  return stations.reduce<MapNode | null>(
    (near, node) => (!near || gap(node) < gap(near) ? node : near),
    null,
  );
}

const KIND_WORDS: Record<string, string> = { scooter: 'By scooter', surface: 'At the surface' };

type Stretch = { words: string; metres: number; from: number; to: number };

/** The stretches of a part that were not swum, by the places of their first and last point. */
function stretchesOf(map: SiteMap, part: PlacedPart): Stretch[] {
  const metres = legMetres(map, part);
  const out: Stretch[] = [];
  part.legs.forEach(({ kind }, i) => {
    const words = KIND_WORDS[kind ?? ''];
    if (!words) return;
    const last = out.at(-1);
    if (last?.words === words && last.to === i) {
      last.metres += metres[i];
      last.to = i + 1;
    } else out.push({ words, metres: metres[i], from: i, to: i + 1 });
  });
  return out;
}

/**
 * Read a map, and a dive on it, in order.
 *
 * Parameters
 * ----------
 * map
 *     The map as it is shown.
 * dive
 *     The overlay as it is placed on that map; null for the map alone.
 *
 * Returns
 * -------
 * MapReading
 *     One line of words per thing. Stations are numbered by their place in the list, so that one
 *     without a name can be told from the others.
 */
export function readMap(map: SiteMap, dive: PlacedOverlay | null = null): MapReading {
  const walked = walkStations(map);
  const place = new Map(walked.map(({ node }, i) => [node.id, i + 1]));
  const called = (node: MapNode) => node.label.trim() || `number ${place.get(node.id)}`;
  const say = (id: string) => describeHit(map, [], { on: 'node', id });

  const stations = walked.map(({ node, from, metres }, i) => {
    if (!from) return say(node.id);
    const on = from === walked[i - 1].node ? 'further' : `from ${called(from)}`;
    if (metres !== null) return `${say(node.id)}, ${metresOf(metres)} ${on}`;
    return on === 'further' ? say(node.id) : `${say(node.id)}, ${on}`;
  });

  const known = walked.map(({ node }) => node);
  const way: string[] = [];
  const parts = dive?.parts.filter((part) => part.points.length) ?? [];
  parts.forEach((part, index) => {
    const nodes = part.points.flatMap((point) => {
      const node = point.node && map.nodes.find((n) => n.id === point.node);
      return node ? [node] : [];
    });
    const name = parts.length > 1 ? `Part ${index + 1}` : 'The route';
    way.push(
      nodes.length
        ? `${name}: ${nodes.map(called).join(', ')}`
        : `${name}: a free line of ${part.points.length} points`,
    );
    const where = (i: number) => {
      const point = part.points[i];
      const node = map.nodes.find((n) => n.id === point.node);
      const near = node ?? nearestStation(known, point);
      return near ? `${node ? '' : 'near '}${called(near)}` : '';
    };
    for (const { words, metres, from, to } of stretchesOf(map, part)) {
      const [start, end] = [where(from), where(to)];
      way.push(
        [`${words}, ${metresOf(metres)}`, start && `from ${start} to ${end}`]
          .filter(Boolean)
          .join(', '),
      );
    }
  });
  const turned = dive?.turn?.node && map.nodes.find((n) => n.id === dive.turn!.node);
  if (turned) way.push(`Turned at ${called(turned)}`);
  dive?.pins.forEach((pin, i) => {
    const near = nearestStation(known, pin);
    const words = [`Mark ${i + 1}`, pin.kind ? markLabel(pin.kind) : '', pin.note];
    way.push([...words, near ? `near ${called(near)}` : ''].filter(Boolean).join(', '));
  });

  return {
    stations,
    objects: map.nodes.filter(isObjectNode).map((node) => say(node.id)),
    shapes: [
      ...map.lines.map((line) => describeHit(map, [], { on: 'line', id: line.id })),
      ...map.areas.map((area) => describeHit(map, [], { on: 'area', id: area.id })),
    ],
    dive: way,
  };
}
