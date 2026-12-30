/** The words of the hint row: what is selected and the next step. */

import {
  drawnLength,
  findNode,
  isObjectNode,
  lineLength,
  NODE_TYPES,
  type MapArea,
  type MapNode,
  type NodeType,
  type SiteMap,
} from '#lib/core/dive/sitemap.js';
import { kindInWords, kindOffer, objectLabel, knownKind } from '#lib/core/dive/objects.js';
import { isEmptyMap, TEXT_KIND, type EditorState } from './state.svelte.js';
import { bearingText } from './words.js';

export interface Hint {
  /** Said in bold before the rest. */
  strong?: string;
  text: string;
}

const say = (text: string, strong?: string): Hint => (strong ? { strong, text } : { text });

const tapWord = (state: EditorState) => (state.env.coarse() ? 'Tap' : 'Click');
const metres = (value: number) => Math.round(value * 10) / 10;
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const article = (word: string) => `${/^[aeiou]/i.test(word) ? 'An' : 'A'} ${word}`;

function stationWords(map: SiteMap, node: MapNode): string {
  const kind = NODE_TYPES.find((t) => t.type === node.type)?.label ?? 'Station';
  const lines = map.edges.filter((e) => e.from === node.id || e.to === node.id).length;
  const loose = map.kind === 'sitemap' && node.type === 'station';
  const word = loose ? 'point' : node.type === 't' ? kind : kind.toLowerCase();
  return [
    article(word),
    node.depth === null ? null : `${node.depth} m`,
    lines ? `${lines} ${lines === 1 ? 'line' : 'lines'}` : null,
  ]
    .filter(Boolean)
    .join(', ');
}

/** The area of a shape in square metres, rounded. */
function squareMetres({ points }: MapArea): number {
  let sum = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    sum += p.x * q.y - q.x * p.y;
  });
  return Math.round(Math.abs(sum) / 2);
}

export function selectHint(state: EditorState): Hint {
  const map = state.map;
  if (state.several && !state.selection.length)
    return say(`${tapWord(state)} things, or draw a box round them.`);
  if (state.several)
    return say(
      `Drag one to move them all. ${tapWord(state)} or box more.`,
      `${state.selection.length} selected.`,
    );
  if (state.connecting)
    return say(`${tapWord(state)} the other station. A line that is there goes.`);
  const hit = state.selection[0];
  if (!hit) return say(`${tapWord(state)} something to change or move it.`);
  if (hit.on === 'text' && hit.part === 'name') return say('Drag the name to a better place.');
  const node = state.node;
  if (node && isObjectNode(node)) {
    if (kindOffer(node)) return say(`It is called "${node.label}".`);
    const name = node.label || objectLabel(node.object_kind);
    const moved = node.label ? 'Drag it, or its name.' : 'Drag it to move it.';
    return say(`${moved} The round handle turns and sizes it.`, `${name}.`);
  }
  if (node) return say(`${stationWords(map, node)}. Drag it to move it.`);
  const edge = state.edge;
  if (edge) {
    const off = state.mismatch;
    if (off) return say(`You typed ${metres(off.typed)} m, it is drawn as ${metres(off.drawn)} m.`);
    const long = map.to_scale ? `${metres(edge.distance ?? drawnLength(map, edge))} m` : null;
    const bearing = edge.azimuth === null ? bearingText(map, edge) : Math.round(edge.azimuth);
    return say(`${[long, `${bearing}°`].filter(Boolean).join(', ')}.`);
  }
  const point = state.point;
  if (point) {
    const shape = state.line ?? state.area!;
    return say(`Point ${point.index + 1} of ${shape.points.length}. Drag it.`);
  }
  const bend = 'Drag it, a point, or a dot for a bend.';
  const line = state.line;
  if (line) {
    const word = { depth: 'contour', shoreline: 'shoreline', path: 'dive path' }[
      line.kind as string
    ];
    const kind = word ?? { wall: 'wall', pipe: 'pipe', line: 'line' }[line.kind as string];
    return say(`${article(kind ?? 'line')}, ${Math.round(lineLength(line))} m. ${bend}`);
  }
  const area = state.area;
  if (area) return say(`An area, ${squareMetres(area)} m². ${bend}`);
  return say(`${tapWord(state)} something to change or move it.`);
}

/** What a loose point is called on open water, where there are no survey stations. */
export const pointWord = (type: NodeType) =>
  type === 'station' ? 'Point' : NODE_TYPES.find((t) => t.type === type)!.label;

export function stationHint(state: EditorState): Hint {
  const tap = tapWord(state);
  const node = state.station;
  if (state.numbers)
    return say(
      node
        ? `From ${node.label || 'the ringed station'}. Distance, bearing and depth, then Add.`
        : `${tap} the station to measure from.`,
    );
  if (state.connecting) return say(`${tap} the other station. A line that is there goes.`);
  if (!state.map.nodes.some((n) => !isObjectNode(n))) {
    if (!state.water) return say(`${tap} where the entrance is.`);
    if (isEmptyMap(state.map))
      return say(`${tap} the first point, or draw a contour or the shore with Line.`);
  }
  if (state.water)
    return node
      ? say(`${tap} for the next point.`, `${node.label || pointWord(node.type)}.`)
      : say(`${tap} where it is.`);
  const note = state.note;
  if (note && 'joined' in note) {
    const name = findNode(state.map, note.joined)?.label;
    return say(`Joined to ${name || 'an old station'}.`);
  }
  if (note) return say(`A station is in the line now. ${tap} where the new line goes.`);
  if (!node) return say(`${tap} where it starts: a station, a line or an empty spot.`);
  return say(`${tap} the next point. ${tap} an old station or line to join it.`);
}

export function shapeHint(state: EditorState): Hint {
  const tap = tapWord(state);
  const { points, metres: long } = state.drawn;
  const counted = `${points} ${points === 1 ? 'point' : 'points'}, ${Math.round(long)} m.`;
  if (state.going) return say(`${counted} ${tap} on.`);
  if (points) return say(`${counted} ${tap} on${state.finishable ? ', or Finish' : ''}.`);
  const way = state.tool === 'area' ? 'around it' : 'along the line';
  return say(
    state.env.coarse() ? `Tap ${way}, or hold and draw.` : `Click ${way}, or drag to draw.`,
  );
}

export function objectHint(state: EditorState): Hint {
  const tap = tapWord(state);
  const node = state.node;
  if (node) {
    if (kindOffer(node)) return say(`It is called "${node.label}".`);
    const kind = node.object_kind;
    const words = kind === TEXT_KIND ? 'a name' : kindInWords(knownKind(kind));
    return say(`${capital(words)}. Give it a name, or ${tap.toLowerCase()} for the next one.`);
  }
  if (state.objectKind === TEXT_KIND) return say(`${tap} where the name goes.`);
  const name = objectLabel(state.objectKind).split(' / ')[0].toLowerCase();
  return say(`${tap} where the ${name} lies.`);
}

export function pictureHint(state: EditorState): Hint {
  if (state.picture?.spots.length === 2)
    return say('Type the metres between them. The ring at the corner turns the picture.');
  return say(
    `Drag the picture to its place. ${tapWord(state)} two spots you know the distance between.`,
  );
}

export function rulerHint(state: EditorState): Hint {
  const [a, b] = state.rule;
  if (!b) return say('Drag to measure.');
  const long = Math.hypot(b.x - a.x, b.y - a.y);
  const way = (Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI + state.map.north;
  return say(`${metres(long)} m, ${(Math.round(way) + 360) % 360}°.`);
}
