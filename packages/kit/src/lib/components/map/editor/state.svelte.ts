/** The state of the map editor: the map, its undo steps, the selection and what is being made. */

import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import {
  AREA_KINDS,
  LINE_KINDS,
  addLine,
  addArea,
  addSurveyShot,
  drawnLength,
  findNode,
  isObjectNode,
  lineLength,
  removeArea,
  removeLine,
  snap,
  toggleEdge,
  updateArea,
  updateEdge,
  updateLine,
  updateNode,
  type AreaKind,
  type LineKind,
  type MapEdge,
  type MapNode,
  type MapPoint,
  type SiteMap,
} from '#lib/core/dive/sitemap.js';
import {
  addTiedLine,
  canRemovePoint,
  changeThings,
  duplicateObject,
  extendLine,
  givenIds,
  guessDepth,
  moveLabel,
  removePoint,
  removePoints,
  removeStation,
  useLengthForMap,
  withIds,
  withTakenIds,
  type LineTap,
  type Named,
  type Things,
} from '#lib/core/dive/map-edit.js';
import { kindOffer, TEXT_KIND, type ObjectKind } from '#lib/core/dive/objects.js';
import { moveUnderlay } from '#lib/core/map/trace.js';
import { noSteps, record, redoStep, undoStep, type Steps } from '#lib/core/ui/steps.js';
import type { Hit } from '#lib/core/map/act.js';
import type { UnfinishedShape } from '#lib/core/admin/map-draft.js';
import { rescaleUnderlay } from '#lib/core/map/trace.js';
import { parseNumber } from '../NumberField.svelte';

export type ToolName = 'select' | 'station' | 'line' | 'area' | 'object';

/** The fields the editor can put the keyboard in. */
export type Field =
  'depth' | 'name' | 'length' | 'title' | 'metres' | 'distance' | 'bearing' | 'shot';

/** What the state needs of the screen around it. */
export interface Env {
  /** A finger points: hints say "tap" and the keyboard follows the depth. */
  coarse: () => boolean;
  /** Metres in one screen pixel. */
  pixel: () => number;
  /** Put the keyboard in a field now, within the tap that asked for it. */
  focus: (field: Field) => void;
  /** Put the keyboard in a field and type this there. */
  type: (field: Field, text: string) => void;
  /** Zoom by `factor` about a place of the map, which stays where it is. */
  zoom: (at: MapPoint, factor: number) => void;
  /** Bring a place of the map in view, when it is not. */
  show: (at: MapPoint) => void;
  /** Whether the keyboard is in this field. */
  typing: (field: Field) => boolean;
  /** Hand on what was typed in the field in use, for one that waits until it is left. */
  leave: () => void;
}

export type Snap = 'auto' | 'off' | 0.1 | 0.5 | 1 | 5;

export interface Picture {
  /** Two spots of the picture whose distance is known. */
  spots: MapPoint[];
  metres: string;
}

export interface Numbers {
  distance: string;
  azimuth: string;
  depth: string;
  /** How many shots this run of typing added, for "Undo last". */
  added: number;
}

/** What gets a field opened after it is made; each kind has its own memory. */
export type Placed = 'station' | 'object' | 'contour' | 'area';

type Snapshot = {
  map: SiteMap;
  draft: LineTap[];
  tool: ToolName;
  selection: Hit[];
  run: string[];
  legs: string[];
};

/** A leg by its ends, the same from either side. */
export const legKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** What the dot of a placing tool was last told, for the hint. */
export type Note = { joined: string } | { split: true } | null;

/** What is selected: whole things, lines between stations, and single points. */
export type Picked = Required<Things> & {
  edges: { from: string; to: string }[];
  points: { of: 'line' | 'area'; id: string; index: number }[];
};

/** A hit on a station that got another id. */
function renamedHit(hit: Hit, named: (id: string) => string): Hit {
  if (hit.on === 'text') return { ...hit, of: renamedHit(hit.of, named) };
  if (hit.on === 'node') return { ...hit, id: named(hit.id) };
  return hit.on === 'edge' ? { ...hit, from: named(hit.from), to: named(hit.to) } : hit;
}

function renamedSnapshot(at: Snapshot, ids: ReadonlyMap<string, string>): Snapshot {
  const named = (id: string) => ids.get(id) ?? id;
  return {
    ...at,
    map: withIds(at.map, ids),
    draft: at.draft.map((tap) => (tap.on ? { ...tap, on: named(tap.on) } : tap)),
    selection: at.selection.map((hit) => renamedHit(hit, named)),
    run: at.run.map(named),
    legs: at.legs.map((leg) => {
      const [a, b] = leg.split('|').map(named);
      return legKey(a, b);
    }),
  };
}

export const NOTHING: Hit = { on: 'nothing' };

export { TEXT_KIND };

/** The thing a hit is about: a text is about its thing. */
export function thingOf(hit: Hit | undefined): Hit {
  if (!hit) return NOTHING;
  return hit.on === 'text' ? thingOf(hit.of) : hit;
}

/** The line or area of a point or a bend. */
export function shapeHit(hit: Hit): { of: 'line' | 'area'; id: string } | null {
  if (hit.on === 'line' || hit.on === 'area') return { of: hit.on, id: hit.id };
  if ((hit.on === 'point' || hit.on === 'mid') && hit.of !== 'extra')
    return { of: hit.of, id: hit.id };
  return null;
}

const sameEdge = (e: MapEdge, from: string, to: string) =>
  (e.from === from && e.to === to) || (e.from === to && e.to === from);

export function isEmptyMap(map: SiteMap): boolean {
  return !map.nodes.length && !map.areas.length && !map.lines.length;
}

export class EditorState {
  map = $state.raw<SiteMap>() as SiteMap;
  steps = $state.raw<Steps<Snapshot>>(noSteps<Snapshot>());
  selection = $state.raw<Hit[]>([]);
  tool = $state<ToolName>('select');
  /** Stations placed since the tool was picked or since the last join. */
  run = $state.raw<string[]>([]);
  /** The legs drawn in this run, as `legKey`; only these are pink. */
  legs = $state.raw<string[]>([]);
  note = $state.raw<Note>(null);
  /** The station a line will be laid from by "Connect". */
  connecting = $state<string | null>(null);
  /** The station of the run that "Close the loop" joins to the one selected. */
  closing = $state<string | null>(null);
  draft = $state.raw<LineTap[]>([]);
  lineKind = $state<LineKind>('shoreline');
  areaKind = $state<AreaKind>('outline');
  /** A kind of line was chosen, so a first tap on an object does not make it a guide line. */
  lineKindPicked = $state(false);
  lineClosed = $state(false);
  byHand = $state(false);
  /** The line that "Go on" adds to. */
  going = $state<string | null>(null);
  objectKind = $state<ObjectKind | null>(null);
  several = $state(false);
  ruler = $state(false);
  rule = $state.raw<MapPoint[]>([]);
  picture = $state.raw<Picture | null>(null);
  numbers = $state.raw<Numbers | null>(null);
  /** Everything was just moved together with a traced picture left behind. */
  left = $state.raw<{ dx: number; dy: number } | null>(null);
  snapping = $state<Snap>('auto');
  /** What was made last, per kind: whether it got its field says if the keyboard follows. */
  private placed: Partial<Record<Placed, string>> = {};
  private sheet = $state<'more' | 'details' | 'picker' | null>(null);
  /** The size of the traced picture, once it has loaded. */
  pictureSize = $state.raw<{ w: number; h: number } | null>(null);
  private dragStart: SiteMap | null = null;
  /**
   * Every id this map had in this session or in the file. Overlays hang on ids, so a new thing
   * never gets the id of another one, also when that is gone by "Undo" or an earlier version.
   */
  private readonly taken = new SvelteSet<string>();

  constructor(
    value: SiteMap,
    readonly env: Env,
    private readonly changed: (map: SiteMap) => void,
    start: { fresh?: boolean; shape?: UnfinishedShape | null; stored?: SiteMap | null } = {},
  ) {
    this.map = value;
    const { fresh = false, shape = null, stored = null } = start;
    this.take(value);
    if (stored) this.take(stored);
    const water = value.kind === 'sitemap';
    this.lineKind = lastLineKind(value) ?? (water ? 'depth' : 'wall');
    this.areaKind = value.areas.at(-1)?.kind ?? 'outline';
    this.tool = fresh || isEmptyMap(value) ? 'station' : 'select';
    if (shape) {
      this.tool = shape.tool;
      this.draft = shape.points;
      if (shape.tool === 'line') {
        this.lineKind = shape.kind;
        this.lineKindPicked = true;
        this.lineClosed = shape.closed;
      } else this.areaKind = shape.kind;
    } else if (this.tool === 'station') {
      const last = value.nodes.findLast((n) => !isObjectNode(n));
      if (last) this.selection = [{ on: 'node', id: last.id }];
    }
  }

  /** The sheet that is open. */
  get panel() {
    return this.sheet;
  }

  set panel(next) {
    if (this.sheet && this.sheet !== next) this.env.leave();
    this.sheet = next;
  }

  private take(map: SiteMap) {
    for (const { id } of [...map.nodes, ...map.lines, ...map.areas]) this.taken.add(id);
    for (const id of map.retired_nodes ?? []) this.taken.add(id);
    for (const id of Object.entries(map.renamed_nodes ?? {}).flat()) this.taken.add(id);
  }

  /** An id for a new station or object (`n`), line (`l`) or area (`a`). */
  newId(prefix: 'n' | 'l' | 'a'): string {
    const { nodes, lines, areas } = this.map;
    let n = { n: nodes, l: lines, a: areas }[prefix].length + 1;
    while (this.taken.has(`${prefix}${n}`)) n++;
    this.taken.add(`${prefix}${n}`);
    return `${prefix}${n}`;
  }

  get water() {
    return this.map.kind === 'sitemap';
  }

  /** The one selected thing; nothing when several are. */
  get thing(): Hit {
    return this.selection.length === 1 && !this.several ? thingOf(this.selection[0]) : NOTHING;
  }

  get node(): MapNode | undefined {
    const hit = this.thing;
    return hit.on === 'node' ? findNode(this.map, hit.id) : undefined;
  }

  /** The selected station, not an object: where a line goes on from. */
  get station(): MapNode | undefined {
    const node = this.node;
    return node && !isObjectNode(node) ? node : undefined;
  }

  get edge(): MapEdge | undefined {
    const hit = this.thing;
    return hit.on === 'edge'
      ? this.map.edges.find((e) => sameEdge(e, hit.from, hit.to))
      : undefined;
  }

  get line() {
    const shape = shapeHit(this.thing);
    return shape?.of === 'line' ? this.map.lines.find((l) => l.id === shape.id) : undefined;
  }

  get area() {
    const shape = shapeHit(this.thing);
    return shape?.of === 'area' ? this.map.areas.find((a) => a.id === shape.id) : undefined;
  }

  /** A selected point of a line or area. */
  get point() {
    const hit = this.thing;
    return hit.on === 'point' && hit.of !== 'extra' ? hit : null;
  }

  /** A station without a depth between two that have one: shown as a guess, never stored. */
  get depthGuess(): string {
    const node = this.node;
    const guess = node && node.depth === null ? guessDepth(this.map, node.id) : null;
    return guess === null ? '' : `~${guess}`;
  }

  get canUndo() {
    return !!this.steps.past.length;
  }

  get canRedo() {
    return !!this.steps.future.length;
  }

  /** The step of the grid that taps and drags keep to, in metres; 0 is off. */
  get grid(): number {
    if (this.snapping === 'off') return 0;
    if (this.snapping !== 'auto') return this.snapping;
    const most = 4 * this.env.pixel();
    return [5, 1, 0.5, 0.1].find((step) => step <= most) ?? 0.1;
  }

  snapped(p: MapPoint): MapPoint {
    const step = this.grid;
    return step ? { x: snap(p.x, step), y: snap(p.y, step) } : { x: p.x, y: p.y };
  }

  private now(): Snapshot {
    const { map, draft, tool, selection, run, legs } = this;
    return { map, draft, tool, selection, run, legs };
  }

  /** Change the map as one undo step; changes with the same `tag` in a row are one step. */
  commit(next: SiteMap, tag: string | null = null) {
    if (next === this.map) return;
    this.take(next);
    this.steps = record(this.steps, this.now(), tag);
    this.map = next;
    this.left = null;
    this.changed(next);
  }

  /** The next change is a step of its own, also with the same tag as the last. */
  seal() {
    this.steps = { ...this.steps, tag: null };
  }

  /** Change the shape being drawn; each point is a step of its own. */
  setDraft(next: LineTap[]) {
    this.steps = record(this.steps, this.now());
    this.draft = next;
  }

  /** Follow a drag live; `end` records one undo step from where it started. */
  dragTo(next: (start: SiteMap) => SiteMap, phase: 'start' | 'move' | 'end' | 'cancel') {
    this.dragStart ??= this.map;
    const start = this.dragStart;
    if (phase === 'start' || phase === 'move') {
      this.map = next(start);
      return;
    }
    this.dragStart = null;
    const last = phase === 'cancel' ? start : next(start);
    this.map = start;
    if (JSON.stringify(last) !== JSON.stringify(start)) this.commit(last);
  }

  /**
   * The map is stored: take over the ids it has there, in what can be undone too. Drawing may
   * have gone on since `sent`. Gives `sent` as it is stored, to tell later changes from.
   */
  accept(sent: SiteMap, stored: SiteMap): SiteMap {
    const given = givenIds(sent, stored);
    const drawnHere = [...given.values()].filter((id) => this.taken.has(id));
    this.take(stored);
    const { past, future } = this.steps;
    const old = [...past, this.now(), ...future];
    const ids = old.map(() => new SvelteMap<string, string>());
    const drawn = JSON.stringify(sent.nodes);
    const isSent = (at: Snapshot) => JSON.stringify(at.map.nodes) === drawn;
    // The step that was sent: the last one up to now, or one that "Undo" went back from.
    let from = given.size ? old.findLastIndex((at, i) => i <= past.length && isSent(at)) : 0;
    if (from < 0) from = old.findIndex(isSent);
    if (from < 0) from = past.length;
    for (const [was, now] of given) {
      // Steps from before the station was there may hold the first one with its id.
      const has = (i: number) => !!old[i] && !!findNode(old[i].map, was);
      for (let i = from; has(i); i--) ids[i].set(was, now);
      for (let i = from + 1; has(i); i++) ids[i].set(was, now);
      if (!drawnHere.includes(now)) continue;
      // A station drawn meanwhile has the id the server chose.
      const place = findNode(stored, now)!;
      const spare = this.newId('n');
      old.forEach(({ map }, i) => {
        const other = findNode(map, now);
        const same = other && !findNode(map, was) && other.x === place.x && other.y === place.y;
        if (other && !same) ids[i].set(now, spare);
      });
    }
    const next = old.map((at, i) => {
      const named = ids[i].size ? renamedSnapshot(at, ids[i]) : at;
      const map = withTakenIds(named.map, stored);
      return map === named.map ? named : { ...named, map };
    });
    this.steps = {
      ...this.steps,
      past: next.slice(0, past.length),
      future: next.slice(past.length + 1),
    };
    const present = next[past.length];
    if (present !== old[past.length]) {
      const now = ids[past.length];
      const named = (id: string | null) => (id && now.get(id)) || id;
      if (this.dragStart) this.dragStart = withTakenIds(withIds(this.dragStart, now), stored);
      this.connecting = named(this.connecting);
      this.closing = named(this.closing);
      if (this.note && 'joined' in this.note) this.note = { joined: named(this.note.joined)! };
      for (const kind of ['station', 'object'] as const)
        if (this.placed[kind]) this.placed[kind] = named(this.placed[kind])!;
      this.map = present.map;
      this.draft = present.draft;
      this.selection = present.selection;
      this.run = present.run;
      this.legs = present.legs;
      this.changed(this.map);
    }
    return withTakenIds(withIds(sent, given), stored);
  }

  private restore(to: Snapshot) {
    this.map = to.map;
    this.draft = to.draft;
    if (to.draft.length) this.tool = to.tool;
    this.selection = to.selection.filter((hit) => this.exists(hit));
    if (this.selection.length > 1) this.several = true;
    this.run = to.run.filter((id) => findNode(to.map, id));
    this.legs = to.legs;
    this.note = null;
    this.connecting = null;
    this.closing = null;
    const line = this.goingLine;
    if (!line || line.closed || to.draft.length || this.tool !== 'line') this.going = null;
    else this.selection = [];
    this.left = null;
    this.changed(this.map);
  }

  /** Whether a thing of the selection is still on the map. */
  exists(hit: Hit): boolean {
    const thing = thingOf(hit);
    if (thing.on === 'node') return !!findNode(this.map, thing.id);
    if (thing.on === 'edge') return this.map.edges.some((e) => sameEdge(e, thing.from, thing.to));
    const shape = shapeHit(thing);
    if (!shape) return false;
    const found = (shape.of === 'line' ? this.map.lines : this.map.areas).find(
      (s) => s.id === shape.id,
    );
    return !!found && (thing.on !== 'point' || thing.index < found.points.length);
  }

  undo() {
    const step = undoStep(this.steps, this.now());
    if (!step) return;
    this.steps = step.steps;
    this.restore(step.value);
  }

  redo() {
    const step = redoStep(this.steps, this.now());
    if (!step) return;
    this.steps = step.steps;
    this.restore(step.value);
  }

  select(...hits: Hit[]) {
    this.selection = hits.filter((hit) => hit.on !== 'nothing');
    this.seal();
  }

  clearSelection() {
    this.select();
    this.several = false;
    this.connecting = null;
    this.closing = null;
    this.note = null;
    this.going = null;
  }

  /** Choosing a tool ends the shape being drawn and what hangs on the old tool. */
  setTool(next: ToolName) {
    const again = next === this.tool;
    const fresh = next === 'select' && (again || this.several);
    if (this.draft.length && !again) {
      if (this.finishable) this.finishShape();
      else this.setDraft([]);
    }
    const keep = next === 'station' && !this.several && this.station ? this.station.id : null;
    this.tool = next;
    this.several = false;
    this.connecting = null;
    this.closing = null;
    this.note = null;
    this.going = null;
    this.numbers = null;
    this.finishPicture();
    this.byHand = false;
    this.run = [];
    this.legs = [];
    if (next === 'line' && !again && this.water) {
      this.lineKind = 'depth';
      this.lineKindPicked = false;
    }
    if (next !== 'select') this.selection = keep ? [{ on: 'node', id: keep }] : [];
    else if (fresh) this.selection = [];
  }

  /** The picture is placed: with two spots and a distance it gets its size. */
  finishPicture() {
    const { picture } = this;
    this.picture = null;
    const { underlay } = this.map;
    if (!picture || !underlay || picture.spots.length < 2) return;
    const metres = parseNumber(picture.metres);
    if (!metres || metres <= 0) return;
    const next = rescaleUnderlay(underlay, picture.spots[0], picture.spots[1], metres);
    if (!next) return;
    this.commit({ ...this.map, underlay: next });
    // The picture stays as large on the screen; the metres change under it.
    this.env.zoom(picture.spots[0], underlay.scale / next.scale);
    const { nodes, lines, areas } = this.map;
    // Nothing is traced yet, so there is nothing to select.
    if (this.tool === 'select' && !nodes.length && !lines.length && !areas.length)
      this.tool = 'station';
  }

  // ── Lines and areas being drawn ──

  /** The line "Go on" adds to, as it is now. */
  private get goingLine() {
    return this.map.lines.find((l) => l.id === this.going);
  }

  /** The kind of the line in the making: one that is gone on with has its own. */
  get kindOfLine(): LineKind {
    return this.goingLine?.kind ?? this.lineKind;
  }

  setKindOfLine(kind: LineKind) {
    if (this.goingLine) this.commit(updateLine(this.map, this.goingLine.id, { kind }));
    else {
      this.lineKind = kind;
      this.lineKindPicked = true;
    }
  }

  get finishable() {
    return this.draft.length >= (this.tool === 'area' ? 3 : 2);
  }

  /**
   * Make the line or area being drawn part of the map; the kind decides which field opens. A
   * `stroke` drawn by hand is one step: Undo takes it all, without giving a shape back.
   */
  finishShape(closed = false, stroke?: LineTap[]): Extract<Placed, 'contour' | 'area'> | null {
    if (this.tool !== 'line' && this.tool !== 'area') return null;
    const points = stroke ?? this.draft;
    if (points.length < (this.tool === 'area' ? 3 : 2)) return null;
    if (stroke) this.draft = [];
    let made: Extract<Placed, 'contour' | 'area'> | null;
    if (this.tool === 'area') {
      const { map, id } = addArea(this.map, this.areaKind, points.map(spot), this.newId('a'));
      this.commit(map);
      this.draft = [];
      this.selection = [{ on: 'area', id }];
      made = 'area';
    } else {
      const shut = this.lineClosed || (closed && points.length >= 3);
      const tied = points.some((p) => p.on);
      const fresh = this.newId('l');
      const { map, id } = tied
        ? addTiedLine(this.map, this.lineKind, points, shut, fresh)
        : addLine(this.map, this.lineKind, points.map(spot), shut, fresh);
      this.commit(map);
      this.draft = [];
      this.selection = [{ on: 'line', id }];
      made = this.lineKind === 'depth' ? 'contour' : null;
    }
    this.tool = 'select';
    this.byHand = false;
    return made;
  }

  /** Add tapped points to the line of "Go on", at the end nearest to the first of them. */
  goOn(taps: LineTap[]) {
    const line = this.goingLine;
    if (!line) return;
    const far = (p: MapPoint) => Math.hypot(p.x - taps[0].x, p.y - taps[0].y);
    const from = far(line.points[0]) < far(line.points.at(-1)!) ? 'start' : 'end';
    this.commit(extendLine(this.map, line.id, taps, from));
  }

  /** The line or area in the making ends: kept when it can be, else dropped for Undo. */
  endShape(): boolean {
    if (this.going) {
      this.tool = 'select';
      this.selection = [{ on: 'line', id: this.going }];
      this.going = null;
      return true;
    }
    if (!this.draft.length) return false;
    if (this.finishable) this.finishShape();
    else this.setDraft([]);
    return true;
  }

  // ── The selection ──

  /** What is selected itself. */
  get picked(): Picked {
    const hits = this.selection.map(thingOf);
    const ids = (on: Hit['on']) => hits.flatMap((h) => (h.on === on && 'id' in h ? [h.id] : []));
    return {
      nodes: ids('node'),
      lines: ids('line'),
      areas: ids('area'),
      edges: hits.filter((h) => h.on === 'edge'),
      points: hits.flatMap((h) =>
        h.on === 'point' && h.of !== 'extra' ? [{ of: h.of, id: h.id, index: h.index }] : [],
      ),
    };
  }

  /** Everything that moves together: a leg takes the stations at its ends along. */
  get things(): Picked {
    const picked = this.picked;
    const ends = picked.edges
      .flatMap((e) => [e.from, e.to])
      .filter((id, i, all) => all.indexOf(id) === i && !picked.nodes.includes(id));
    return { ...picked, nodes: [...picked.nodes, ...ends] };
  }

  /** Remove the last point of what is being drawn, or what is selected. */
  remove() {
    if (this.picture) {
      this.picture = { ...this.picture, spots: this.picture.spots.slice(0, -1) };
    } else if (this.draft.length) this.setDraft(this.draft.slice(0, -1));
    else if (this.selection.length > 1) this.removeSeveral();
    else this.removeOne();
  }

  private removeSeveral() {
    const { nodes, lines, areas, edges, points } = this.picked;
    // The legs first: a station that goes with one of its legs joins no neighbours.
    const without = {
      ...this.map,
      edges: this.map.edges.filter((e) => !edges.some((h) => sameEdge(e, h.from, h.to))),
    };
    let next = nodes.reduce((map, id) => removeStation(map, id), without);
    next = {
      ...next,
      lines: next.lines.filter((l) => !lines.includes(l.id)),
      areas: next.areas.filter((a) => !areas.includes(a.id)),
    };
    for (const of of ['line', 'area'] as const) {
      const own = points.filter((p) => p.of === of);
      const ids = own.map((p) => p.id).filter((id, i, all) => all.indexOf(id) === i);
      for (const id of ids)
        next = removePoints(
          next,
          of,
          id,
          own.filter((p) => p.id === id).map((p) => p.index),
        );
    }
    this.commit(next);
    this.clearSelection();
  }

  private removeOne() {
    const hit = this.thing;
    this.note = null;
    if (hit.on === 'node') {
      const hung =
        this.map.edges.find((e) => e.to === hit.id)?.from ??
        this.map.edges.find((e) => e.from === hit.id)?.to;
      const node = findNode(this.map, hit.id);
      const drawn = this.map.edges
        .filter((e) => e.from === hit.id || e.to === hit.id)
        .filter((e) => this.legs.includes(legKey(e.from, e.to)))
        .map((e) => (e.from === hit.id ? e.to : e.from));
      this.commit(removeStation(this.map, hit.id));
      this.run = this.run.filter((id) => id !== hit.id);
      if (drawn.length === 2) this.legs = [...this.legs, legKey(drawn[0], drawn[1])];
      // Laying a line goes on from the station before.
      this.selection =
        this.tool === 'station' && hung && node && !isObjectNode(node)
          ? [{ on: 'node', id: hung }]
          : [];
    } else if (hit.on === 'edge') {
      this.commit(toggleEdge(this.map, hit.from, hit.to));
      this.selection = [];
    } else if (hit.on === 'point' && hit.of !== 'extra') {
      if (!canRemovePoint(this.map, hit.of, hit.id)) return;
      this.commit(removePoint(this.map, hit.of, hit.id, hit.index));
      this.selection = [{ on: hit.of, id: hit.id }];
    } else if (hit.on === 'line') {
      this.commit(removeLine(this.map, hit.id));
      this.selection = [];
    } else if (hit.on === 'area') {
      this.commit(removeArea(this.map, hit.id));
      this.selection = [];
    }
  }

  duplicate() {
    if (this.selection.length > 1) return this.duplicateSeveral();
    const node = this.node;
    if (!node || !isObjectNode(node)) return;
    const { map, id } = duplicateObject(this.map, node.id, 32 * this.env.pixel(), this.newId('n'));
    if (!id) return;
    this.commit(map);
    this.selection = [{ on: 'node', id }];
  }

  /** Whether a copy of what is selected can stand on its own: a leg or a point cannot. */
  get canDuplicate(): boolean {
    const { nodes, lines, areas } = this.picked;
    return nodes.length + lines.length + areas.length > 0;
  }

  private duplicateSeveral() {
    if (!this.canDuplicate) return;
    const { nodes, lines, areas } = this.picked;
    const by = 32 * this.env.pixel();
    let next = this.map;
    const ids = new SvelteMap<string, string>();
    const added: Hit[] = [];
    for (const node of this.map.nodes.filter((m) => nodes.includes(m.id))) {
      const id = this.newId('n');
      ids.set(node.id, id);
      next = { ...next, nodes: [...next.nodes, { ...node, id }] };
      added.push({ on: 'node', id });
    }
    const joined = this.map.edges
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map((e) => ({ ...e, from: ids.get(e.from)!, to: ids.get(e.to)! }));
    next = { ...next, edges: [...next.edges, ...joined] };
    for (const line of this.map.lines.filter((l) => lines.includes(l.id))) {
      const id = this.newId('l');
      const on = line.on?.map((tie) => (tie === null ? null : (ids.get(tie) ?? null)));
      next = { ...next, lines: [...next.lines, { ...line, id, ...(on ? { on } : {}) }] };
      added.push({ on: 'line', id });
    }
    for (const area of this.map.areas.filter((a) => areas.includes(a.id))) {
      const id = this.newId('a');
      next = { ...next, areas: [...next.areas, { ...area, id }] };
      added.push({ on: 'area', id });
    }
    const copies = {
      nodes: added.flatMap((h) => (h.on === 'node' ? [h.id] : [])),
      lines: added.flatMap((h) => (h.on === 'line' ? [h.id] : [])),
      areas: added.flatMap((h) => (h.on === 'area' ? [h.id] : [])),
    };
    this.commit(changeThings(next, copies, { dx: by, dy: by }));
    this.selection = added;
  }

  selectAll() {
    this.tool = 'select';
    this.several = true;
    this.selection = [
      ...this.map.nodes.map((n): Hit => ({ on: 'node', id: n.id })),
      ...this.map.lines.map((l): Hit => ({ on: 'line', id: l.id })),
      ...this.map.areas.map((a): Hit => ({ on: 'area', id: a.id })),
    ];
  }

  // ── Fields ──

  patchNode(patch: Partial<MapNode>, tag: string | null = null) {
    const node = this.node;
    if (node) this.commit(updateNode(this.map, node.id, patch), tag && `${tag}:${node.id}`);
  }

  patchEdge(patch: Partial<MapEdge>, tag: string | null = null) {
    const edge = this.edge;
    if (edge)
      this.commit(
        updateEdge(this.map, edge.from, edge.to, patch),
        tag && `${tag}:${edge.from}|${edge.to}`,
      );
  }

  patchLine(patch: Partial<SiteMap['lines'][number]>, tag: string | null = null) {
    const line = this.line;
    if (line) this.commit(updateLine(this.map, line.id, patch), tag && `${tag}:${line.id}`);
  }

  patchArea(patch: Partial<SiteMap['areas'][number]>, tag: string | null = null) {
    const area = this.area;
    if (area) this.commit(updateArea(this.map, area.id, patch), tag && `${tag}:${area.id}`);
  }

  setDepth(depth: number | null) {
    if (this.node) {
      this.patchNode({ depth }, 'depth');
    } else if (this.line) this.patchLine({ depth }, 'depth');
    else this.patchArea({ depth }, 'depth');
  }

  setName(label: string) {
    if (this.node) {
      this.patchNode({ label }, 'label');
    } else if (this.line) this.patchLine({ label }, 'label');
    else this.patchArea({ label }, 'label');
  }

  /** What has a name to drag, for "Put it back". */
  get named(): Named | null {
    const hit = this.thing;
    if (hit.on === 'node') return { kind: 'node', id: hit.id };
    const shape = shapeHit(hit);
    return shape && { kind: shape.of, id: shape.id };
  }

  putNameBack() {
    const named = this.named;
    if (named) this.commit(moveLabel(this.map, named, null));
  }

  offer() {
    return this.node ? kindOffer(this.node) : null;
  }

  takeOffer() {
    const offer = this.offer();
    if (offer) this.patchNode({ object_kind: offer.kind });
  }

  /** The drawn and the typed length of the selected leg, when they differ. */
  get mismatch(): { typed: number; drawn: number } | null {
    const edge = this.edge;
    if (!edge?.distance) return null;
    const drawn = drawnLength(this.map, edge);
    return Math.abs(drawn - edge.distance) > Math.max(0.5, edge.distance * 0.02)
      ? { typed: edge.distance, drawn }
      : null;
  }

  useForMap() {
    const edge = this.edge;
    if (edge?.distance) this.commit(useLengthForMap(this.map, { edge }, edge.distance));
  }

  /** How strongly the traced picture shows. */
  fade(opacity: number) {
    const underlay = this.map.underlay;
    if (underlay) this.commit({ ...this.map, underlay: { ...underlay, opacity } }, 'opacity');
  }

  movePicture() {
    const by = this.left;
    if (!by || !this.map.underlay) return;
    this.commit({ ...this.map, underlay: moveUnderlay(this.map.underlay, by.dx, by.dy) });
  }

  // ── Stations ──

  /** Connect the selected station with another, or take away the line between them. */
  connect(to: string) {
    const from = this.connecting;
    this.connecting = null;
    if (!from || from === to) return;
    this.commit(toggleEdge(this.map, from, to));
    const edge = this.map.edges.find((e) => sameEdge(e, from, to));
    this.tool = 'select';
    this.several = false;
    this.selection = edge
      ? [{ on: 'edge', from: edge.from, to: edge.to, at: 0.5 }]
      : [{ on: 'node', id: to }];
  }

  /** The two selected stations, for "Connect" of several. */
  connectBoth() {
    const [a, b] = this.picked.nodes;
    this.connecting = a;
    this.connect(b);
  }

  /** Note a leg drawn in this run. */
  drew(a: string, b: string) {
    this.legs = [...this.legs, legKey(a, b)];
  }

  /**
   * Note what was just made and open its field when the one of its kind before it got that field
   * filled; the first time it opens. On a station with a mouse digits go to the depth anyway.
   */
  followWith(kind: Placed, id: string) {
    const area = kind === 'area' ? this.map.areas.find((a) => a.id === id) : null;
    if (area && this.env.coarse() && SAY_ENOUGH.includes(area.kind)) return;
    const before = this.placed[kind];
    this.placed[kind] = id;
    const last =
      before && before !== id
        ? [...this.map.nodes, ...this.map.lines, ...this.map.areas].find((t) => t.id === before)
        : undefined;
    const field = kind === 'station' || kind === 'contour' ? 'depth' : 'name';
    const filled = !last || (field === 'depth' ? last.depth !== null : !!last.label);
    // The keyboard stands in the name of the one before: a number typed next is no name.
    const named = kind === 'station' && this.env.typing('name');
    if ((filled || named) && (kind !== 'station' || this.env.coarse())) this.env.focus(field);
  }

  shot(): boolean {
    const numbers = this.numbers;
    const from = this.station;
    if (!numbers || !from) return false;
    const distance = parseNumber(numbers.distance);
    const azimuth = parseNumber(numbers.azimuth);
    const depth = parseNumber(numbers.depth);
    if (!distance || distance < 0 || azimuth === null || azimuth === undefined) return false;
    if (depth === undefined) return false;
    const { map, id } = addSurveyShot(this.map, from.id, distance, azimuth, depth, this.newId('n'));
    if (!id) return false;
    this.commit(map);
    this.selection = [{ on: 'node', id }];
    this.env.show(findNode(map, id)!);
    this.run = [...this.run, id];
    this.drew(from.id, id);
    this.numbers = { distance: '', azimuth: '', depth: numbers.depth, added: numbers.added + 1 };
    return true;
  }

  /** Metres of the line or area being drawn, or of the line "Go on" adds to. */
  get drawn(): { points: number; metres: number } {
    const going = this.goingLine;
    const points = going ? going.points : this.draft;
    const metres = lineLength({ points, closed: false } as SiteMap['lines'][number]);
    return { points: points.length, metres };
  }
}

const spot = ({ x, y }: MapPoint): MapPoint => ({ x, y });

/** The kind of line this map used last. */
function lastLineKind(map: SiteMap): LineKind | undefined {
  return map.lines.at(-1)?.kind;
}

/** Areas that need no name: the keyboard would only lie over the tools of a phone. */
const SAY_ENOUGH: AreaKind[] = ['shallows', 'coral', 'sand', 'reeds'];

/** The kinds of line, the usual ones first, so a phone shows them without a swipe. */
const USUAL_LINES: LineKind[] = ['shoreline', 'depth', 'line', 'path', 'wall', 'pipe'];
const SHORT: Partial<Record<LineKind, string>> = {
  shoreline: 'Shore',
  depth: 'Contour',
  path: 'Path',
  line: 'Rope / line',
};

/** The kinds as chips, the last used first. */
export function kindChips(tool: 'line' | 'area', first: string) {
  const all =
    tool === 'line'
      ? USUAL_LINES.map((kind) => LINE_KINDS.find((k) => k.kind === kind)!)
      : AREA_KINDS;
  const short = (kind: string, label: string) =>
    (tool === 'line' && SHORT[kind as LineKind]) || label.split(' / ')[0];
  return [...all.filter((k) => k.kind === first), ...all.filter((k) => k.kind !== first)].map(
    ({ kind, label }) => ({ value: kind, label: short(kind, label) }),
  );
}
