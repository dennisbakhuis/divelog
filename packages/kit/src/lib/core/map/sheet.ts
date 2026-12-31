/**
 * A drawn map as a sheet of paper: one self-contained SVG with a title, the drawing, a north
 * arrow, a scale bar and a legend, dark ink on white, to print or to save as a picture. Pure:
 * the signs come from the caller, and every text in it is escaped, as maps of the commons are
 * not to be trusted.
 */
import {
  defaultTitle,
  depthLabel,
  diveLegend,
  edgeEndpoints,
  edgeKey,
  edgeLength,
  extentOf,
  isTextNode,
  legendFor,
  legPhases,
  maxDepth,
  normalizeSiteMap,
  orderedAreas,
  type DiveMapAnnotation,
  type LegendEntry,
  type MapArea,
  type MapNode,
  type MapPoint,
  type NodeType,
  type SiteMap,
} from '#lib/core/dive/sitemap.js';
import { knownMark, markText } from '#lib/core/dive/marks.js';
import type { OverlayView } from '#lib/core/dive/overlay-view.js';
import {
  flagPath,
  flagPlate,
  FLAG_SIGN_Y,
  MARK_SIGNS,
  type SignStyle,
} from '#lib/core/dive/signs.js';
import {
  PRIORITY,
  around,
  centred,
  placeLabels,
  rotatedBounds,
  textWidth,
  type LabelCandidate,
  type Obstacle,
  type Segment,
} from './labels.js';

/** One thing a dive drew over the map, in map metres. */
export type SheetShape =
  | { type: 'line'; way: 'in' | 'out'; points: MapPoint[]; kind?: string }
  | { type: 'turn'; at: MapPoint }
  | { type: 'pin'; at: MapPoint; note: string; kind?: string };

/**
 * The markup of one sign around (0,0), one unit per pixel; trusted, made by this package. A
 * colour is only ever a checked `#rrggbb`.
 */
export type SheetSign = (type: NodeType, kind: string | null, color: string | null) => string;

export type SheetInput = {
  map: SiteMap;
  sign: SheetSign;
  /** Defaults to the map's title. */
  title?: string;
  /** A line under the title: the site, the date of the dive. */
  subtitle?: string;
  overlay?: SheetShape[];
  /** What the dive wrote about its route. */
  note?: string;
  /** Who the drawing is by, where a licence asks for it. */
  credit?: string;
};

export type Sheet = { svg: string; width: number; height: number; landscape: boolean };

/** A4 at 96 pixels to the inch. */
export const PAGE = { short: 794, long: 1123 };
/** The long side of the saved picture. */
export const PICTURE_LONG_SIDE = 3600;
/** The most pixels a canvas of iOS Safari holds. */
export const PICTURE_MAX_PIXELS = 16_700_000;

const MARGIN = 36;
const HEADER = 56;
const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const INK = '#14181c';
const MUTED = '#4d5761';
const BLUE = '#1c5a78';
const IN = '#d2540a';
const OUT = '#1d4ed8';
const SIGN_WIDTH = 27;
const NOTE_LINES = 12;
/** About how much wider than high the drawing on a landscape page is. */
const FRAME_SHAPE = 1.9;

const STYLE = `
.dl-sheet text{font-family:${FONT};font-variant-numeric:tabular-nums}
.dl-sheet .halo{paint-order:stroke;stroke:#fff;stroke-width:3px;stroke-linejoin:round}
.dl-sheet .dot{fill:currentColor}
.dl-sheet .fill{fill:currentColor}
.dl-sheet .cut,.dl-sheet .inverse-fill{fill:#fff}
.dl-sheet .ring{fill:#fff;stroke:currentColor;stroke-width:calc(2px / var(--s, 1))}
.dl-sheet .glyph,.dl-sheet path.line,.dl-sheet path.thin,.dl-sheet path.cutline{fill:none;stroke:currentColor;stroke-width:calc(2.3px / var(--s, 1));stroke-linecap:round;stroke-linejoin:round}
.dl-sheet .glyph.thin,.dl-sheet path.thin,.dl-sheet path.cutline{stroke-width:calc(1.4px / var(--s, 1))}
.dl-sheet path.cutline{stroke:#fff}
.dl-sheet .accent{color:${BLUE}}
.dl-sheet .here{color:#b8430a}
.dl-sheet .hazard{color:#b91c1c}
.dl-sheet .inverse{color:#fff}
.dl-sheet .object,.dl-sheet .object.other{color:${MUTED}}
.dl-sheet .object.wreck,.dl-sheet .object.boat,.dl-sheet .object.bus,.dl-sheet .object.car,.dl-sheet .object.truck,.dl-sheet .object.plane,.dl-sheet .object.caravan{color:#8a3b12}
.dl-sheet .object.platform,.dl-sheet .object.container,.dl-sheet .object.house,.dl-sheet .object.ruin,.dl-sheet .object.gate,.dl-sheet .object.bridge,.dl-sheet .object.lighthouse,.dl-sheet .object.postbox,.dl-sheet .object.hopper,.dl-sheet .object.machine,.dl-sheet .object.night{color:#4b3f8f}
.dl-sheet .object.tree,.dl-sheet .object.pinnacle,.dl-sheet .object.turtle,.dl-sheet .object.shark,.dl-sheet .object.drift{color:#1f6b47}
.dl-sheet .object.statue,.dl-sheet .object.wipkip,.dl-sheet .object.dpv{color:#8f2560}
.dl-sheet .object.pipe,.dl-sheet .object.ladder,.dl-sheet .object.cage,.dl-sheet .object.net,.dl-sheet .object.anchor,.dl-sheet .object.reel,.dl-sheet .object.gear{color:#1f5f8b}
`;

/** Text made safe for XML: markup escaped, and characters XML cannot hold left out. */
export function escapeXml(text: string): string {
  return String(text)
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** The size in pixels of the saved picture, within what a canvas of a phone holds. */
export function pictureSize(
  width: number,
  height: number,
  longSide = PICTURE_LONG_SIDE,
): { width: number; height: number } {
  const scale = Math.min(
    longSide / Math.max(width, height),
    Math.sqrt(PICTURE_MAX_PIXELS / (width * height)),
  );
  return { width: Math.floor(width * scale), height: Math.floor(height * scale) };
}

/** The sheet's SVG asking to be drawn at another size. */
export function resized(sheet: Sheet, width: number, height: number): string {
  return sheet.svg.replace(
    ` width="${sheet.width}" height="${sheet.height}"`,
    ` width="${width}" height="${height}"`,
  );
}

/** A file name from a title: plain lower case words and digits. */
export function sheetFileName(title: string): string {
  const name = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
  return `${name || 'map'}.png`;
}

const finite = (p: MapPoint) => Number.isFinite(p.x) && Number.isFinite(p.y);

/** What `overlayView` tells of a dive, as far as a sheet draws it. */
export type SheetOverlay = {
  shown: DiveMapAnnotation;
  phases?: OverlayView['phases'];
  pieces?: OverlayView['pieces'];
  turnAt?: OverlayView['turnAt'];
};

/** What a dive draws over its map: the way in and out, loose pieces, the turn and the notes. */
export function overlayShapes(map: SiteMap, overlay: SheetOverlay): SheetShape[] {
  const annotation = overlay.shown;
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const lines: { way: 'in' | 'out'; points: MapPoint[]; end: string; kind?: string }[] = [];
  const phases = overlay.phases ?? legPhases(annotation.route, annotation.turn);
  annotation.route.forEach((leg, i) => {
    const a = nodes.get(leg.from);
    const b = nodes.get(leg.to);
    if (!a || !b) return;
    const last = lines.at(-1);
    if (last && last.way === phases[i] && last.end === leg.from) {
      last.points.push({ x: b.x, y: b.y });
      last.end = leg.to;
    } else {
      lines.push({
        way: phases[i],
        points: [
          { x: a.x, y: a.y },
          { x: b.x, y: b.y },
        ],
        end: leg.to,
      });
    }
  });
  const path = (annotation.path ?? []).filter(finite);
  const turnAt = annotation.turn_at ?? null;
  const split = turnAt !== null && turnAt < path.length ? turnAt : path.length - 1;
  for (const [way, points] of [
    ['in', path.slice(0, split + 1)],
    ['out', path.slice(split)],
  ] as const) {
    if (points.length > 1) lines.push({ way, points, end: '' });
  }
  for (const { phase, points, kind } of overlay.pieces ?? []) {
    const whole = points.filter(finite);
    if (whole.length > 1)
      lines.push({ way: phase, points: whole, end: '', ...(kind ? { kind } : {}) });
  }
  // The way out goes on top, so a line gone both ways shows both: it is thinner or has gaps. The
  // dots of the surface go over all.
  const height = ({ kind }: { kind?: string }) => Number(kind === 'surface');
  const shapes: SheetShape[] = lines
    .sort((a, b) => height(a) - height(b) || Number(a.way === 'out') - Number(b.way === 'out'))
    .map(({ way, points, kind }) => ({ type: 'line', way, points, ...(kind ? { kind } : {}) }));
  const turn = annotation.turn
    ? nodes.get(annotation.turn)
    : turnAt !== null
      ? path[turnAt]
      : overlay.turnAt;
  if (turn) shapes.push({ type: 'turn', at: { x: turn.x, y: turn.y } });
  for (const pin of annotation.pins.filter(finite))
    shapes.push({
      type: 'pin',
      at: { x: pin.x, y: pin.y },
      note: pin.note,
      ...(pin.kind ? { kind: pin.kind } : {}),
    });
  return shapes;
}

const n = (value: number) => (Number.isFinite(value) ? Math.round(value * 100) / 100 : 0);

function text(
  x: number,
  y: number,
  words: string,
  size: number,
  { fill = INK, anchor = 'start', extra = '', halo = false } = {},
): string {
  return `<text x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}"${
    halo ? ' class="halo"' : ''
  }${extra}>${escapeXml(words)}</text>`;
}

/** Words cut off with an ellipsis where they are wider than `width`. */
function clip(words: string, size: number, width: number): string {
  if (textWidth(words, size) <= width) return words;
  let cut = words;
  while (cut && textWidth(`${cut}…`, size) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

function wrap(words: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (let word of words.split(/\s+/).filter(Boolean)) {
    while (textWidth(word, size) > width && word.length > 1) {
      let at = word.length - 1;
      while (at > 1 && textWidth(word.slice(0, at), size) > width) at -= 1;
      if (line) lines.push(line);
      lines.push(word.slice(0, at));
      line = '';
      word = word.slice(at);
    }
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size) <= width) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const points = (list: MapPoint[]) => list.map((p) => `${n(p.x)},${n(p.y)}`).join(' ');

function path(
  list: MapPoint[],
  closed: boolean,
  stroke: string,
  width: number,
  extra = '',
): string {
  const tag = closed ? 'polygon' : 'polyline';
  return `<${tag} points="${points(list)}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"${extra}/>`;
}

/** The way of a dive: solid on the way in, dashed on the way out; by scooter wide with a core. */
function wayLine(list: MapPoint[], way: 'in' | 'out', kind?: string): string {
  const colour = way === 'in' ? IN : OUT;
  if (kind === 'surface') return path(list, false, colour, 4, dashed('1 8'));
  if (kind) {
    // The core has the same gaps, through which a way in under it shows.
    const gaps = way === 'in' ? '' : dashed('8 14');
    const wide = path(list, false, colour, 7, gaps);
    return kind === 'scooter' ? wide + path(list, false, '#fff', 2.5, gaps) : wide;
  }
  return way === 'in'
    ? path(list, false, colour, 5)
    : path(list, false, colour, 2.6, dashed('7 4'));
}

/** How the parts of a sign look on the flag of a mark, where the ground is the flag. */
const ON_FLAG: Record<SignStyle, string> = {
  fill: 'fill="#fff"',
  cut: `fill="${IN}"`,
  ring: `fill="${IN}" stroke="#fff" stroke-width="2"`,
  line: 'fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"',
  thin: 'fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"',
  cutline: `fill="none" stroke="${IN}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"`,
};

/** The flag of a mark with its sign, as the map view draws it, its tip at `at`. */
function markFlag(kind: string, at: MapPoint, { scale = 1, number = 0 } = {}): string {
  const parts = MARK_SIGNS[knownMark(kind)].map(
    ([style, d, turn]) =>
      `<path d="${d}" ${ON_FLAG[style]}${turn ? ` transform="rotate(${turn})"` : ''}/>`,
  );
  const { x, y, w, h } = flagPlate(number);
  const plate = number
    ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="#fff" stroke="${IN}" stroke-width="1.5"/>${text(x + w / 2, y + h / 2 + 3.7, `${number}`, 10.5, { anchor: 'middle' })}`
    : '';
  return `<g transform="translate(${n(at.x)} ${n(at.y)}) scale(${n(scale)})"><path d="${flagPath()}" fill="${IN}" stroke="#fff"/><g transform="translate(0 ${FLAG_SIGN_Y})">${parts.join('')}</g>${plate}</g>`;
}

const AREA_STYLE: Record<MapArea['kind'], { fill: string; stroke: string; dash?: string }> = {
  outline: { fill: '#eef5f9', stroke: '#33404a' },
  depth: { fill: '#cfe3f0', stroke: '#7fa9c6' },
  shallows: { fill: '#e4f3f5', stroke: '#8cc0c9' },
  coral: { fill: '#f6dcd5', stroke: '#b5563f', dash: '2 3' },
  sand: { fill: '#f5eed9', stroke: '#b3a06a', dash: '1 3' },
  wall: { fill: '#e6e6e6', stroke: '#666666', dash: '4 2' },
  wreck: { fill: '#ddd3c9', stroke: INK },
  reeds: { fill: '#e0eeda', stroke: '#5d8a4b', dash: '4 2' },
  other: { fill: '#eeeeee', stroke: '#8a8a8a' },
};

const LINE_STYLE: Record<string, { stroke: string; width: number; dash?: string }> = {
  shoreline: { stroke: '#24333f', width: 1.8 },
  depth: { stroke: '#6f9fc0', width: 0.8 },
  path: { stroke: '#8a5a12', width: 1.6, dash: '6 4' },
  wall: { stroke: '#555555', width: 2, dash: '7 3 1 3' },
  pipe: { stroke: '#6b5a45', width: 3 },
  line: { stroke: BLUE, width: 1.8 },
};

const EDGE_STYLE: Record<string, { stroke: string; width: number; dash?: string }> = {
  line: { stroke: INK, width: 1.6 },
  jump: { stroke: '#9a5b00', width: 1.6, dash: '5 4' },
  unsurveyed: { stroke: '#7a7a7a', width: 1.4, dash: '2 3' },
  route: { stroke: BLUE, width: 1.6, dash: '6 4' },
};

const dashed = (dash?: string) => (dash ? ` stroke-dasharray="${dash}"` : '');

function depthFill(depth: number | null, deepest: number): string {
  const t = deepest > 0 ? Math.min(1, Math.max(0, (depth ?? 0) / deepest)) : 0;
  const mix = (from: number, to: number) => Math.round(from + (to - from) * t);
  return `rgb(${mix(222, 148)},${mix(238, 190)},${mix(246, 220)})`;
}

const centroid = (list: MapPoint[]): MapPoint => ({
  x: list.reduce((s, p) => s + p.x, 0) / list.length,
  y: list.reduce((s, p) => s + p.y, 0) / list.length,
});

const readable = (angle: number) => (angle > 90 ? angle - 180 : angle < -90 ? angle + 180 : angle);

/** A glyph of `scale` times its size, its strokes staying as thin. */
function mark(sign: string, at: MapPoint, scale: number, turn = 0): string {
  if (!sign) return '';
  return `<g transform="translate(${n(at.x)} ${n(at.y)})${turn ? ` rotate(${n(turn)})` : ''} scale(${n(scale)})" style="--s:${n(scale) || 1}" color="${INK}">${sign}</g>`;
}

function sample(entry: LegendEntry, sign: SheetSign): string {
  switch (entry.kind) {
    case 'node':
      return mark(sign(entry.type, null, null), { x: 0, y: 0 }, 0.65);
    case 'object':
      return mark(sign('object', entry.object, null), { x: 0, y: 0 }, 0.62);
    case 'text':
      return text(0, 3.5, entry.text, 9, {
        anchor: 'middle',
        fill: entry.text.startsWith('↓') ? BLUE : MUTED,
      });
    case 'leg':
      return wayLine(
        [
          { x: -10, y: 0 },
          { x: 10, y: 0 },
        ],
        'in',
        entry.leg,
      );
    case 'mark':
      return markFlag(entry.mark, { x: 0, y: 10 }, { scale: 0.6 });
    case 'edge':
    case 'line': {
      const style = entry.kind === 'edge' ? EDGE_STYLE[entry.style] : LINE_STYLE[entry.line];
      return `<line x1="-11" y1="0" x2="11" y2="0" stroke="${style.stroke}" stroke-width="${style.width}"${dashed(style.dash)}/>`;
    }
    default: {
      const style = AREA_STYLE[entry.area];
      const fill = entry.area === 'depth' ? depthFill(1, 2) : style.fill;
      return `<rect x="-9" y="-6" width="18" height="12" rx="2" fill="${fill}" stroke="${style.stroke}"${dashed(style.dash)}/>`;
    }
  }
}

type Key = { sample: string; label: string };

function keys(map: SiteMap, overlay: SheetShape[], sign: SheetSign, measured: boolean): Key[] {
  const way = (stroke: string, width: number, dash?: string) =>
    `<line x1="-11" y1="0" x2="11" y2="0" stroke="${stroke}" stroke-width="${width}"${dashed(dash)}/>`;
  const dive: Key[] = [];
  const lines = overlay.filter((s) => s.type === 'line');
  const has = (w: 'in' | 'out') => lines.some((s) => s.way === w);
  if (has('in')) dive.push({ sample: way(IN, 5), label: 'Way in' });
  if (has('out')) dive.push({ sample: way(OUT, 2.6, '7 4'), label: 'Way out' });
  if (overlay.some((s) => s.type === 'turn'))
    dive.push({
      sample: `<circle r="6" fill="none" stroke="${IN}" stroke-width="2"/>`,
      label: 'Turn',
    });
  const kinds = diveLegend(
    lines,
    overlay.filter((s) => s.type === 'pin'),
  );
  return [
    ...dive,
    ...[...kinds, ...legendFor(map)]
      .filter((entry) => measured || entry.label !== 'Along the line')
      .map((entry) => ({ sample: sample(entry, sign), label: entry.label })),
  ];
}

/** The largest 1, 2 or 5 times a power of ten not above `target`. */
function niceLength(target: number): number {
  const power = 10 ** Math.floor(Math.log10(target));
  return [5, 2, 1].map((step) => step * power).find((length) => length <= target) ?? power;
}

/**
 * What the paper frames: the features and the dive, so that a long shore or depth contour does
 * not shrink them to a cluster; those run on to the edge of the drawing. A map that is little
 * more than its shore is shown whole.
 */
function framed(map: SiteMap, every: MapPoint[], overlay: SheetShape[]) {
  if (!every.length) return { minX: -10, minY: -10, maxX: 10, maxY: 10 };
  const whole = extentOf(every);
  const features: MapPoint[] = [
    ...map.nodes.filter((node) => !isTextNode(node) || node.label),
    ...overlay.flatMap((s) => (s.type === 'line' ? s.points : [s.at])),
    ...map.lines
      .filter((l) => l.kind !== 'shoreline' && l.kind !== 'depth')
      .flatMap((l) => l.points),
    ...map.areas
      .filter((a) => a.kind === 'wreck' || a.kind === 'other' || a.kind === 'wall')
      .flatMap((a) => a.points),
  ];
  if (features.length < 3) return whole;
  const near = extentOf(features);
  const span = Math.max(near.maxX - near.minX, near.maxY - near.minY, 20);
  const around = span * 0.08;
  const box = {
    minX: Math.max(whole.minX, near.minX - around),
    minY: Math.max(whole.minY, near.minY - around),
    maxX: Math.min(whole.maxX, near.maxX + around),
    maxY: Math.min(whole.maxY, near.maxY + around),
  };
  const fits = (b: typeof whole) =>
    Math.min(FRAME_SHAPE / Math.max(b.maxX - b.minX, 1), 1 / Math.max(b.maxY - b.minY, 1));
  return fits(box) < fits(whole) * 1.15 ? whole : box;
}

/** The sheet of a map, landscape or portrait by the shape of the drawing. */
export function mapSheet(input: SheetInput): Sheet {
  const map = normalizeSiteMap(input.map);
  const overlay = (input.overlay ?? []).filter((s) =>
    s.type === 'line' ? s.points.every(finite) : finite(s.at),
  );
  const nodes = map.nodes.filter((node) => !isTextNode(node) || node.label);
  const every: MapPoint[] = [
    ...nodes,
    ...nodes.flatMap((node) => {
      const half = node.size && !isTextNode(node) ? node.size / 2 : 0;
      return half
        ? [
            { x: node.x - half, y: node.y - half },
            { x: node.x + half, y: node.y + half },
          ]
        : [];
    }),
    ...map.areas.flatMap((a) => a.points),
    ...map.lines.flatMap((l) => l.points),
    ...overlay.flatMap((s) => (s.type === 'line' ? s.points : [s.at])),
  ];
  const found = framed(map, every, overlay);
  const spanX = Math.max(found.maxX - found.minX, 1);
  const spanY = Math.max(found.maxY - found.minY, 1);
  const landscape = spanX >= spanY;
  const width = landscape ? PAGE.long : PAGE.short;
  const height = landscape ? PAGE.short : PAGE.long;
  const inner = width - 2 * MARGIN;
  const title = input.title || map.title || defaultTitle(map.kind);

  const foot: string[] = [];
  let footHeight = 0;
  const notes = overlay.flatMap((s) => (s.type === 'pin' ? [markText(s) || s.note] : []));
  const barRoom = 190;
  {
    let x = barRoom;
    let y = 10;
    const measured = map.to_scale && map.edges.some((e) => e.distance !== null || e.note);
    for (const key of keys(map, overlay, input.sign, measured)) {
      const wide = 30 + textWidth(key.label, 11.5) + 16;
      if (x + wide > inner && x > barRoom) {
        x = barRoom;
        y += 22;
      }
      foot.push(
        `<g transform="translate(${n(x + 11)} ${y})">${key.sample}</g>`,
        text(x + 28, y + 4, key.label, 11.5),
      );
      x += wide;
    }
    footHeight = y + 12;
  }
  const paragraph = (words: string, indent = 0) => {
    for (const line of wrap(words, 11.5, inner - indent)) {
      footHeight += 16;
      foot.push(text(indent, footHeight - 4, line, 11.5));
    }
  };
  if (input.note || notes.length) footHeight += 4;
  if (input.note) {
    const lines = wrap(input.note, 11.5, inner);
    paragraph(lines.length > 4 ? `${lines.slice(0, 4).join(' ')} …` : input.note);
  }
  const noteStart = footHeight;
  let listed = 0;
  for (const [i, note] of notes.entries()) {
    if (footHeight - noteStart >= NOTE_LINES * 16) break;
    foot.push(text(0, footHeight + 12, `${i + 1}`, 11.5, { fill: IN }));
    paragraph(note || '—', 20);
    listed += 1;
  }
  if (listed < notes.length) paragraph(`and ${notes.length - listed} more notes`, 20);
  if (input.credit) {
    footHeight += 18;
    foot.push(text(0, footHeight - 4, clip(input.credit, 9.5, inner), 9.5, { fill: MUTED }));
  }

  const area = {
    x: MARGIN,
    y: MARGIN + HEADER + 8,
    w: inner,
    h: Math.max(200, height - 2 * MARGIN - HEADER - 16 - footHeight),
  };
  // A flag with its number stands higher than a pin.
  const pad = overlay.some((s) => s.type === 'pin' && s.kind) ? 46 : 26;
  const scale = Math.min((area.w - 2 * pad) / spanX, (area.h - 2 * pad) / spanY);
  const offX = area.x + (area.w - spanX * scale) / 2 - found.minX * scale;
  const offY = area.y + (area.h - spanY * scale) / 2 - found.minY * scale;
  const at = (p: MapPoint): MapPoint => ({ x: offX + p.x * scale, y: offY + p.y * scale });

  const draw: string[] = [];
  const candidates: LabelCandidate[] = [];
  const obstacles: Obstacle[] = [];
  const segments: Segment[] = [];
  /** What to write for a label that got a place. */
  const written = new Map<
    string,
    (box: { x: number; y: number; w: number; h: number }) => string
  >();
  const trace = (id: string, list: MapPoint[], weight: number, closed = false) => {
    const ring = closed && list.length > 2 ? [...list, list[0]] : list;
    for (let i = 1; i < ring.length; i++)
      segments.push({ a: ring[i - 1], b: ring[i], weight, owner: id, line: id });
  };
  const label = (
    id: string,
    words: string,
    size: number,
    candidate: Omit<LabelCandidate, 'id'>,
    style: { fill?: string; extra?: string } = {},
  ) => {
    candidates.push({ id, ...candidate });
    written.set(id, (box) =>
      text(box.x + box.w / 2, box.y + box.h / 2 + size * 0.35, words, size, {
        ...style,
        anchor: 'middle',
        halo: true,
      }),
    );
  };
  const boxed = (
    thing: { label_dx?: number | null; label_dy?: number | null },
    from: MapPoint,
    w: number,
    h: number,
  ) => {
    if (thing.label_dx == null && thing.label_dy == null) return null;
    const to = { x: from.x + (thing.label_dx ?? 0), y: from.y + (thing.label_dy ?? 0) };
    return { fixed: true, options: centred(at(to), w, h) };
  };

  const deepest = maxDepth(map) ?? 0;
  for (const shape of orderedAreas(map).filter((a) => a.points.length)) {
    const list = shape.points.map(at);
    const style = AREA_STYLE[shape.kind] ?? AREA_STYLE.other;
    const fill = shape.kind === 'depth' ? depthFill(shape.depth, deepest) : style.fill;
    draw.push(
      `<polygon points="${points(list)}" fill="${fill}" stroke="${style.stroke}" stroke-width="1.2" stroke-linejoin="round"${dashed(style.dash)}/>`,
    );
    const words = shape.label || depthLabel(shape.depth);
    if (!words) continue;
    const size = shape.label ? 12 : 10;
    const w = textWidth(words, size);
    const h = size * 1.25;
    const from = shape.kind === 'depth' ? shape.points[0] : centroid(shape.points);
    const middle = at(from);
    label(`a:${shape.id}`, words, size, {
      priority: shape.label ? PRIORITY.feature + 0.2 : PRIORITY.measure,
      options: [0, -1, 1, -2, 2].flatMap((row) =>
        centred({ x: middle.x, y: middle.y + row * h }, w, h),
      ),
      ...boxed(shape, from, w, h),
    });
  }

  for (const line of map.lines.filter((l) => l.points.length > 1)) {
    const list = line.points.map(at);
    const style = LINE_STYLE[line.kind] ?? LINE_STYLE.line;
    if (line.kind === 'shoreline')
      draw.push(path(list, line.closed, '#d8eaf4', 7, ' stroke-opacity="0.8"'));
    draw.push(path(list, line.closed, style.stroke, style.width, dashed(style.dash)));
    trace(`l:${line.id}`, list, line.kind === 'depth' ? 0.5 : 1, line.closed);
    const words = line.label || depthLabel(line.depth);
    if (!words) continue;
    const size = line.label ? 11 : 9.5;
    const w = textWidth(words, size);
    const h = size * 1.25;
    const leg = Math.floor((line.points.length - 1) / 2);
    const [a, b] = [list[leg], list[leg + 1]];
    const moved = boxed(line, centroid([line.points[leg], line.points[leg + 1]]), w, h);
    const angle = moved ? 0 : readable((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI);
    const mid = centroid([a, b]);
    const spot = moved ? moved.options[0].box : rotatedBounds(mid, w, h, angle);
    candidates.push({
      id: `l:${line.id}`,
      priority: line.label ? PRIORITY.feature + 0.3 : PRIORITY.measure,
      options: [{ slot: 'centre', box: spot }],
      fixed: !!moved,
    });
    written.set(`l:${line.id}`, (box) => {
      const x = box.x + box.w / 2;
      const y = box.y + box.h / 2;
      return text(x, y + size * 0.35, words, size, {
        anchor: 'middle',
        halo: true,
        fill: MUTED,
        extra: angle ? ` transform="rotate(${n(angle)} ${n(x)} ${n(y)})"` : '',
      });
    });
  }

  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  for (const edge of map.edges) {
    const ends = edgeEndpoints(map, edge);
    if (!ends) continue;
    const list = [at(ends.a), at(ends.b)];
    const style = EDGE_STYLE[edge.style] ?? EDGE_STYLE.line;
    const id = `e:${edgeKey(edge.from, edge.to)}`;
    draw.push(path(list, false, style.stroke, style.width, dashed(style.dash)));
    trace(id, list, 1);
    if (!map.to_scale || (edge.distance === null && !edge.note)) continue;
    const words = `${edgeLength(map, edge)} m${edge.note ? ` · ${edge.note}` : ''}`;
    const w = textWidth(words, 9);
    const long = Math.hypot(list[1].x - list[0].x, list[1].y - list[0].y);
    if (!edge.note && long < w + 10) continue;
    const angle = readable(
      (Math.atan2(list[1].y - list[0].y, list[1].x - list[0].x) * 180) / Math.PI,
    );
    const mid = centroid(list);
    candidates.push({
      id,
      priority: PRIORITY.measure + 0.25,
      options: [{ slot: 'centre', box: rotatedBounds(mid, w, 11, angle) }],
    });
    written.set(id, () =>
      text(mid.x, mid.y + 3.2, words, 9, {
        anchor: 'middle',
        halo: true,
        fill: MUTED,
        extra: ` transform="rotate(${n(angle)} ${n(mid.x)} ${n(mid.y)})"`,
      }),
    );
  }

  const crowd = Math.min(1, Math.max(0.55, Math.sqrt(110 / Math.max(1, nodes.length))));
  for (const node of nodes.filter((node) => node.type === 'station')) {
    const p = at(node);
    draw.push(
      `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(2.4 * crowd)}" fill="${safeColour(node.color) ?? INK}"/>`,
    );
  }

  const ways = overlay.flatMap((s) =>
    s.type === 'line' ? [{ ...s, list: s.points.map(at) }] : [],
  );
  ways.forEach((way, i) => {
    const colour = way.way === 'in' ? IN : OUT;
    draw.push(wayLine(way.list, way.way, way.kind));
    trace(`w:${i}`, way.list, 4);
    let along = 40;
    for (let j = 1; j < way.list.length; j++) {
      const [a, b] = [way.list[j - 1], way.list[j]];
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      for (; along <= long; along += 80) {
        const x = a.x + Math.cos(angle) * along;
        const y = a.y + Math.sin(angle) * along;
        // To the left of the way it points, so the way in and out keep their own side.
        const ax = x + Math.sin(angle) * 8;
        const ay = y - Math.cos(angle) * 8;
        draw.push(
          `<path d="M-5 -4L4 0L-5 4Z" fill="${colour}" transform="translate(${n(ax)} ${n(ay)}) rotate(${n((angle * 180) / Math.PI)})"/>`,
        );
        obstacles.push({ x: ax - 5, y: ay - 5, w: 10, h: 10 });
      }
      along -= long;
    }
  });

  const behind = draw.length;
  for (const node of nodes) {
    const centre = at(node);
    const id = `n:${node.id}`;
    const depth = depthLabel(node.depth);
    if (isTextNode(node)) {
      const w = textWidth(node.label, 12);
      const spot = boxed(node, node, w, 15) ?? { fixed: true, options: centred(centre, w, 15) };
      label(
        id,
        node.label,
        12,
        { priority: PRIORITY.object, ...spot },
        { fill: node.color ?? INK },
      );
      obstacles.push({ ...spot.options[0].box, owner: id });
      continue;
    }
    const r =
      node.type === 'station'
        ? n(2.4 * crowd) + 1
        : drawSign(draw, node, centre, { scale, crowd, sign: input.sign });
    obstacles.push({ x: centre.x - r, y: centre.y - r, w: 2 * r, h: 2 * r, owner: id });
    const priority =
      node.type === 'entry' || node.type === 'entrance'
        ? PRIORITY.entry
        : node.type === 'station'
          ? PRIORITY.feature
          : PRIORITY.object;
    const spots = (w: number, h: number) =>
      [r + 3, r + 14, r + 28].flatMap((gap) => around(centre, w, h, gap));
    if (node.label) {
      const w = textWidth(node.label, 11.5);
      const both = depth ? Math.max(w, textWidth(depth, 9.5)) : 0;
      const moved = boxed(node, node, depth ? both : w, depth ? 25 : 14);
      candidates.push({
        id,
        priority,
        // With its depth under it where there is room for two lines, else the name alone.
        options: [...(depth ? spots(both, 25) : []), ...spots(w, 14)],
        ...moved,
      });
      written.set(id, (box) => {
        const anchor =
          box.x >= centre.x ? 'start' : box.x + box.w <= centre.x ? 'end' : ('middle' as const);
        const x = anchor === 'start' ? box.x : anchor === 'end' ? box.x + box.w : box.x + box.w / 2;
        const name = text(x, box.y + 11, node.label, 11.5, { anchor, halo: true });
        if (box.h < 20) return name;
        return name + text(x, box.y + 22, depth, 9.5, { anchor, halo: true, fill: BLUE });
      });
    } else if (depth) {
      const w = textWidth(depth, 9.5);
      label(
        id,
        depth,
        9.5,
        { priority: PRIORITY.measure, options: around(centre, w, 11.5, r + 2) },
        { fill: BLUE },
      );
    }
  }

  for (const shape of overlay) {
    if (shape.type !== 'turn') continue;
    const p = at(shape.at);
    draw.push(
      `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="10" fill="none" stroke="${IN}" stroke-width="2.4"/>`,
    );
    obstacles.push({ x: p.x - 11, y: p.y - 11, w: 22, h: 22 });
  }
  const pins: string[] = [];
  overlay
    .filter((s) => s.type === 'pin')
    .forEach((pin, i) => {
      const p = at(pin.at);
      if (pin.kind) {
        const plate = flagPlate(i + 1);
        pins.push(markFlag(pin.kind, p, { number: i + 1 }));
        obstacles.push({ ...plate, x: p.x + plate.x, y: p.y + plate.y });
        obstacles.push({ x: p.x - 13, y: p.y - 31, w: 26, h: 31 });
        return;
      }
      pins.push(
        `<path d="M0 0L-7 -12A8.5 8.5 0 1 1 7 -12Z" fill="${IN}" stroke="#fff" transform="translate(${n(p.x)} ${n(p.y)})"/>`,
        text(p.x, p.y - 13.5, `${i + 1}`, 10, { anchor: 'middle', fill: '#fff' }),
      );
      obstacles.push({ x: p.x - 9, y: p.y - 24, w: 18, h: 24 });
    });

  const placed = placeLabels(candidates, obstacles, {
    pad: 2,
    segments,
    frame: { x: area.x, y: area.y, w: area.w, h: area.h },
  });
  const leaders: string[] = [];
  const words: string[] = [];
  for (const [id, write] of written) {
    const spot = placed.get(id);
    if (!spot) continue;
    words.push(write(spot.box));
    const node = id.startsWith('n:') ? byId.get(id.slice(2)) : undefined;
    if (!node || isTextNode(node) || node.label_dx != null || node.label_dy != null) continue;
    const from = at(node);
    const to = {
      x: Math.min(spot.box.x + spot.box.w, Math.max(spot.box.x, from.x)),
      y: Math.min(spot.box.y + spot.box.h, Math.max(spot.box.y, from.y)),
    };
    if (Math.hypot(to.x - from.x, to.y - from.y) > 20)
      leaders.push(path([from, to], false, '#8a939b', 0.7));
  }

  const north = { x: width - MARGIN - 16, y: MARGIN + 30 };
  const compass = `<g transform="translate(${north.x} ${north.y}) rotate(${n(-map.north)})"><line x1="0" y1="12" x2="0" y2="-10" stroke="${INK}" stroke-width="1.6"/><path d="M0 -15L5 -3L-5 -3Z" fill="${INK}"/>${text(0, -19, 'N', 12, { anchor: 'middle', extra: ' font-weight="700"' })}</g>`;

  const footY = height - MARGIN - footHeight;
  let bar: string;
  if (map.to_scale) {
    const metres = niceLength(140 / scale);
    const long = n(metres * scale);
    bar = `<path d="M0 6V16M0 11H${long}M${long} 6V16" fill="none" stroke="${INK}" stroke-width="2"/>${text(long / 2, 4, `${metres} m`, 11.5, { anchor: 'middle' })}`;
  } else {
    bar = text(0, 14, 'Not to scale', 11.5, { fill: MUTED });
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" class="dl-sheet" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">`,
    `<style>${STYLE}</style>`,
    `<rect width="${width}" height="${height}" fill="#fff"/>`,
    text(MARGIN, MARGIN + 22, clip(title, 24, inner - 50), 24, { extra: ' font-weight="700"' }),
    input.subtitle
      ? text(MARGIN, MARGIN + 42, clip(input.subtitle, 12.5, inner - 50), 12.5, { fill: MUTED })
      : '',
    `<line x1="${MARGIN}" y1="${MARGIN + HEADER}" x2="${width - MARGIN}" y2="${MARGIN + HEADER}" stroke="${INK}" stroke-width="1"/>`,
    compass,
    // A nested drawing cuts off what runs past the frame, without an id a page could clash with.
    `<svg x="${area.x}" y="${area.y}" width="${area.w}" height="${n(area.h)}" viewBox="${area.x} ${area.y} ${area.w} ${n(area.h)}">`,
    ...draw.slice(0, behind),
    ...leaders,
    ...draw.slice(behind),
    ...words,
    ...pins,
    '</svg>',
    `<g transform="translate(${MARGIN} ${n(footY)})">${bar}${foot.join('')}</g>`,
    '</svg>',
  ].join('');
  return { svg, width, height, landscape };
}

const safeColour = (colour: string | null) =>
  colour && /^#[0-9a-f]{6}$/i.test(colour) ? colour : null;

/** The sign of a node that is not a plain station; returns the radius labels keep clear of. */
function drawSign(
  draw: string[],
  node: MapNode,
  at: MapPoint,
  { scale, crowd, sign }: { scale: number; crowd: number; sign: SheetSign },
): number {
  const isObject = node.type === 'object' || node.type === 'platform' || node.type === 'wreck';
  const own = node.size && isObject ? (node.size * scale) / SIGN_WIDTH : 0;
  const s = Math.max(isObject ? 0.75 * crowd : 0.9 * crowd, own);
  const markup = sign(node.type, node.object_kind, safeColour(node.color));
  draw.push(mark(markup, at, s, isObject ? (node.turn ?? 0) : 0));
  return (isObject ? 14 : 9) * s;
}
