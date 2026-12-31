/** A thing on a map in words: for the tag beside the mouse, and read aloud when it is selected. */

import {
  AREA_KINDS,
  EDGE_STYLES,
  LINE_KINDS,
  NODE_TYPES,
  OBJECT_KINDS,
  drawnLength,
  edgeEndpoints,
  findNode,
  type DiveMapPin,
  type SiteMap,
} from '../dive/sitemap.js';
import type { Hit } from './act.js';

const metres = (value: number) => {
  const said = Number(value.toFixed(1));
  return `${said} ${said === 1 ? 'metre' : 'metres'}`;
};

/** Name, kind and depth, such as "Glory Run, station, 24.6 metres, 3 lines". Empty for nothing. */
export function describeHit(map: SiteMap, pins: readonly DiveMapPin[], hit: Hit): string {
  const words = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(', ');
  const deep = (depth: number | null) => (depth === null ? null : metres(depth));
  /** The kind, small when a name goes before it. */
  const named = (label: string, kind: string) => (label ? words(label, kind.toLowerCase()) : kind);

  if (hit.on === 'node') {
    const node = findNode(map, hit.id);
    if (!node) return '';
    const kind =
      (node.type === 'object' && OBJECT_KINDS.find((o) => o.kind === node.object_kind)?.label) ||
      (NODE_TYPES.find((t) => t.type === node.type)?.label ?? 'Station');
    const lines = map.edges.filter((e) => e.from === node.id || e.to === node.id).length;
    const joined = lines ? `${lines} ${lines === 1 ? 'line' : 'lines'}` : null;
    return words(named(node.label, kind), deep(node.depth), joined);
  }
  if (hit.on === 'edge') {
    const edge = map.edges.find(
      (e) => (e.from === hit.from && e.to === hit.to) || (e.from === hit.to && e.to === hit.from),
    );
    if (!edge || !edgeEndpoints(map, edge)) return '';
    const kind = EDGE_STYLES.find((s) => s.style === edge.style)?.label ?? 'Line';
    const long = map.to_scale ? metres(edge.distance ?? drawnLength(map, edge)) : null;
    return words(kind, long, edge.note);
  }
  if (hit.on === 'line') {
    const line = map.lines.find((l) => l.id === hit.id);
    if (!line) return '';
    const kind = LINE_KINDS.find((l) => l.kind === line.kind)?.label ?? 'Line';
    return words(named(line.label, kind), deep(line.depth));
  }
  if (hit.on === 'area') {
    const area = map.areas.find((a) => a.id === hit.id);
    if (!area) return '';
    const kind = AREA_KINDS.find((a) => a.kind === area.kind)?.label ?? 'Area';
    return words(named(area.label, kind), deep(area.depth));
  }
  if (hit.on === 'pin') {
    const index = pins.findIndex((p) => p.id === hit.id);
    return index < 0 ? '' : words(`Mark ${index + 1}`, pins[index].note);
  }
  if (hit.on === 'point' && hit.of !== 'extra') {
    const shape = (hit.of === 'line' ? map.lines : map.areas).find((s) => s.id === hit.id);
    return shape ? `Point ${hit.index + 1} of ${shape.points.length}` : '';
  }
  if (hit.on === 'text')
    return words(
      { name: 'Name', depth: 'Depth', length: 'Length' }[hit.part],
      describeHit(map, pins, hit.of),
    );
  return '';
}
