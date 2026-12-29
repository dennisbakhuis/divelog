/**
 * A light outline of a drawn site map for thumbnails in lists: simplified,
 * quantised SVG paths in a small integer frame, so a page of two hundred cards
 * ships a few hundred bytes per site instead of the full drawing.
 */
import { extentOf, isTextNode, type MapPoint, type SiteMap } from '#lib/core/dive/sitemap.js';

/** The thumbnail's paths, each one `d` string per layer; empty layers are left out. */
export type MapThumb = {
  /** Width and height of the frame; the longer side is `THUMB_SIZE`. */
  w: number;
  h: number;
  /** Depth bands and shallows. */
  water?: string;
  /** Coral and reeds. */
  green?: string;
  /** Every other area: outlines, sand, wreck footprints. */
  ground?: string;
  /** Shorelines and other plain lines. */
  shore?: string;
  /** Depth contours. */
  contour?: string;
  /** Dive paths and walls, drawn dashed. */
  dashed?: string;
  /** The survey line of a cave. */
  edges?: string;
  /** Jumps, unsurveyed and suggested legs, drawn dashed. */
  jumps?: string;
  /** Entries and entrances, as zero-length path segments to draw with round caps. */
  entries?: string;
  /** Sunken objects and features, likewise. */
  objects?: string;
};

export const THUMB_SIZE = 120;
const TOLERANCE = 1.2;
/** A card goes without its outline rather than holding up the whole list. */
export const THUMB_MAX_POINTS = 50_000;

/** Douglas–Peucker: the fewest points within `tolerance` of the original line. */
export function simplify(points: MapPoint[], tolerance: number): MapPoint[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    const a = points[first];
    const b = points[last];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    let worst = -1;
    let far = 0;
    for (let i = first + 1; i < last; i++) {
      const p = points[i];
      const d =
        len === 0
          ? Math.hypot(p.x - a.x, p.y - a.y)
          : Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
      if (d > far) {
        far = d;
        worst = i;
      }
    }
    if (worst > 0 && far > tolerance) {
      keep[worst] = 1;
      stack.push([first, worst], [worst, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * One run of rounded points as a path: an absolute move, then relative steps (shorter than
 * absolute ones), with repeats dropped; empty when nothing is left to draw.
 */
function run(points: MapPoint[], closed: boolean): string {
  const out: [number, number][] = [];
  for (const p of points) {
    const q: [number, number] = [Math.round(p.x), Math.round(p.y)];
    const last = out[out.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
  }
  if (out.length < 2) return '';
  let d = `M${out[0][0]} ${out[0][1]}l`;
  for (let i = 1; i < out.length; i++) {
    const dx = out[i][0] - out[i - 1][0];
    const dy = out[i][1] - out[i - 1][1];
    d += `${i > 1 && dx >= 0 ? ' ' : ''}${dx}${dy >= 0 ? ' ' : ''}${dy}`;
  }
  return closed ? `${d}z` : d;
}

/** The thumbnail outline of a drawn map, or null when it has nothing to draw. */
export function mapThumb(map: SiteMap, size = THUMB_SIZE): MapThumb | null {
  const all: MapPoint[] = [
    ...map.nodes,
    ...map.areas.flatMap((a) => a.points),
    ...map.lines.flatMap((l) => l.points),
  ];
  if (all.length < 2 || all.length > THUMB_MAX_POINTS) return null;
  const { minX, minY, maxX, maxY } = extentOf(all);
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const span = Math.max(spanX, spanY);
  if (span <= 0) return null;
  const pad = 4;
  const s = (size - 2 * pad) / span;
  const at = (p: MapPoint): MapPoint => ({ x: (p.x - minX) * s + pad, y: (p.y - minY) * s + pad });
  const shape = (points: MapPoint[], closed: boolean) =>
    run(simplify(points.map(at), TOLERANCE), closed);

  const layers: Record<string, string[]> = {};
  const add = (layer: string, d: string) => {
    if (d) (layers[layer] ??= []).push(d);
  };
  for (const area of map.areas) {
    const layer =
      area.kind === 'depth' || area.kind === 'shallows'
        ? 'water'
        : area.kind === 'coral' || area.kind === 'reeds'
          ? 'green'
          : 'ground';
    add(layer, shape(area.points, true));
  }
  for (const line of map.lines) {
    const layer =
      line.kind === 'depth'
        ? 'contour'
        : line.kind === 'path' || line.kind === 'wall'
          ? 'dashed'
          : 'shore';
    add(layer, shape(line.points, line.closed));
  }
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  // Legs that follow on from each other become one run, so a survey line is one path.
  let current: { layer: string; end: string; points: MapPoint[] } | null = null;
  const flush = () => {
    if (current) add(current.layer, shape(current.points, false));
    current = null;
  };
  for (const edge of map.edges) {
    const a = byId.get(edge.from);
    const b = byId.get(edge.to);
    if (!a || !b) continue;
    const layer = edge.style === 'line' ? 'edges' : 'jumps';
    if (current && current.layer === layer && current.end === edge.from) {
      current.points.push(b);
      current.end = edge.to;
      continue;
    }
    flush();
    current = { layer, end: edge.to, points: [a, b] };
  }
  flush();

  const dots = (points: MapPoint[]) =>
    [
      ...new Set(
        points.map((p) => {
          const q = at(p);
          return `M${Math.round(q.x)} ${Math.round(q.y)}h0`;
        }),
      ),
    ].join('');
  const entries = dots(map.nodes.filter((n) => n.type === 'entry' || n.type === 'entrance'));
  const objects = dots(
    map.nodes.filter(
      (n) => (n.type === 'object' || n.type === 'wreck' || n.type === 'platform') && !isTextNode(n),
    ),
  );

  const thumb: MapThumb = {
    w: Math.round(spanX * s + 2 * pad),
    h: Math.round(spanY * s + 2 * pad),
  };
  for (const [layer, parts] of Object.entries(layers)) {
    thumb[layer as 'water'] = parts.join('');
  }
  if (entries) thumb.entries = entries;
  if (objects) thumb.objects = objects;
  return thumb;
}
