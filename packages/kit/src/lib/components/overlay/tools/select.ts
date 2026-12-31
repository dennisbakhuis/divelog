/** The Select tool: take up what is drawn, and correct it. */

import {
  addPoint,
  drawTo,
  moveParts,
  movePoint,
  passesAt,
  pointAt,
  removeLegs,
  removePart,
  removeRoutePoint,
  replaceBetween,
  setLegKind,
  setTurned,
  spotAt,
} from '#lib/core/dive/overlay-edit.js';
import type { OverlayPart, OverlayPoint } from '#lib/core/dive/overlay.js';
import { knownMark, markLabel } from '#lib/core/dive/marks.js';
import {
  edgeKey,
  isObjectNode,
  removePin,
  type DiveMapAnnotation,
  type MapPoint,
  type SiteMapOut,
} from '#lib/core/dive/sitemap.js';
import type { Act, Extra, Hit } from '#lib/core/map/act.js';
import { chosenHandles, kindAt, legsOnLine, ringOf } from '../handles.js';
import type { HintState } from '../hints.js';
import type { Chosen, End, OverlayState } from '../state.svelte.js';
import { distance, hitsOf, metresOf, pieceOf, reachOf, spotFor, totalMetres } from './spot.js';
import type { Tool, ToolAction } from './types.js';

const partOf = (state: OverlayState, id: string) => state.parts.find((p) => p.id === id);

/** Whether every leg of a part runs along the line of the map. */
function onLine(state: OverlayState, part: OverlayPart): boolean {
  return state.cave && legsOnLine(state.shownMap!, part).every(Boolean);
}

/** Whether no leg of a part runs along it: the whole part can be moved and taken up. */
export function isFree(state: OverlayState, part: OverlayPart): boolean {
  return !state.cave || !legsOnLine(state.shownMap!, part).some(Boolean);
}

const turnedPoint = (state: OverlayState, id: string) =>
  state.overlay.turned?.part === id ? state.overlay.turned.point : null;

export function handlesFor(state: OverlayState, part: OverlayPart): number[] {
  return chosenHandles(state.shownMap!, part, turnedPoint(state, part.id));
}

/** The legs a tap on leg `leg` takes: from one change of kind to the next, or the free part. */
function stretchAt(state: OverlayState, part: OverlayPart, leg: number) {
  const last = ringOf(part).length - 2;
  let from = leg;
  let to = leg;
  if (part.legs?.length) {
    while (from > 0 && kindAt(part, from - 1) === kindAt(part, leg)) from--;
    while (to < last && kindAt(part, to + 1) === kindAt(part, leg)) to++;
  } else if (state.cave && isFree(state, part)) {
    from = 0;
    to = last;
  }
  return { from, to };
}

/** The first stretch of a part, chosen as a tap on it does. */
export const firstStretch = (state: OverlayState, part: OverlayPart): Chosen => ({
  type: 'stretch',
  part: part.id,
  ...stretchAt(state, part, 0),
  leg: 0,
  at: 0.5,
});

// ── what the drawing gets to take hold of ───────────────────────────────────

/**
 * The parts as the view hits and drags them, with the handles of the selected one; for a mouse
 * every handle as well, so a point is dragged at once; and the grips of a stretch.
 */
export function extrasFor(state: OverlayState, pointer: 'touch' | 'mouse'): Extra[] {
  const chosen = state.chosen;
  const active =
    chosen && 'part' in chosen ? chosen.part : chosen?.type === 'turn' ? turnPart(state) : null;
  const extras: Extra[] = [];
  for (const part of state.parts) {
    const handles = handlesFor(state, part);
    const line = onLine(state, part);
    const points = part.points;
    const stretch = chosen?.type === 'stretch' && chosen.part === part.id ? chosen : null;
    const mids = !stretch
      ? []
      : line
        ? range(stretch.from, stretch.to)
        : range(0, ringOf(part).length - 2);
    extras.push({
      id: `part:${part.id}`,
      points,
      closed: !!part.closed,
      handles: pointer === 'mouse' ? [] : handles,
      mids: part.id === active ? (stretch ? mids : []) : [],
      pull: pointer === 'mouse' && isFree(state, part),
    });
    if (pointer === 'mouse')
      for (const i of handles)
        extras.push({
          id: `dot:${part.id}:${i}`,
          points: [points[i]],
          reach: { touch: 0, mouse: 0 },
          drag: 'at-once',
        });
  }
  if (chosen?.type === 'stretch') {
    const part = partOf(state, chosen.part);
    if (part && kindAt(part, chosen.from)) {
      const ring = ringOf(part);
      extras.push({
        id: 'grips',
        points: [ring[chosen.from], ring[chosen.to + 1]],
        reach: { touch: 0, mouse: 0 },
        drag: 'at-once',
      });
    }
  }
  return extras;
}

const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

const turnPart = (state: OverlayState) => state.overlay.turned?.part ?? null;

/**
 * What the view rings: the mark, the selected point, or the part, so its handles can be taken.
 * A mouse has a point of its own for every handle.
 */
export function selectionFor(state: OverlayState, pointer: 'touch' | 'mouse'): Hit[] {
  const chosen = state.chosen;
  if (!chosen) return [];
  if (chosen.type === 'pin') return [{ on: 'pin', id: chosen.id }];
  const id = chosen.type === 'turn' ? turnPart(state) : chosen.part;
  if (!id) return [];
  const index =
    chosen.type === 'point'
      ? chosen.index
      : chosen.type === 'turn'
        ? (state.overlay.turned?.point ?? -1)
        : -1;
  if (index >= 0 && pointer === 'mouse')
    return [{ on: 'point', of: 'extra', id: `dot:${id}:${index}`, index: 0 }];
  return [{ on: 'point', of: 'extra', id: `part:${id}`, index }];
}

type Held =
  | { what: 'point'; part: string; index: number }
  | { what: 'mid'; part: string; leg: number }
  | { what: 'body'; part: string; at: number }
  | { what: 'grip'; end: End }
  | { what: 'pin'; id: string };

/** What a hit on the drawing means here. */
function heldBy(hit: Hit): Held | null {
  if (hit.on === 'pin') return { what: 'pin', id: hit.id };
  if (hit.on !== 'extra' && hit.on !== 'point' && hit.on !== 'mid') return null;
  if (hit.on !== 'extra' && hit.of !== 'extra') return null;
  const [kind, part, index] = hit.id.split(':');
  if (kind === 'grips')
    return hit.on === 'point' ? { what: 'grip', end: hit.index ? 'end' : 'start' } : null;
  if (kind === 'dot') return { what: 'point', part, index: Number(index) };
  if (hit.on === 'point') return { what: 'point', part, index: hit.index };
  if (hit.on === 'mid') return { what: 'mid', part, leg: hit.index };
  return { what: 'body', part, at: hit.on === 'extra' ? (hit.at ?? 0) : 0 };
}

// ── tapping ─────────────────────────────────────────────────────────────────

function isEnd(part: OverlayPart, index: number): End | null {
  if (part.closed || part.points.length < 2) return null;
  if (index === part.points.length - 1) return 'end';
  return index === 0 ? 'start' : null;
}

function goOnFrom(state: OverlayState, part: string, end: End): void {
  state.use('route');
  state.set({ resume: { part, end }, lifted: false });
}

function takePoint(state: OverlayState, part: OverlayPart, index: number): void {
  const end = isEnd(part, index);
  if (end) goOnFrom(state, part.id, end);
  else if (turnedPoint(state, part.id) === index) state.select({ type: 'turn' });
  else state.select({ type: 'point', part: part.id, index });
}

/** Whether the route runs through this station or along this line. */
function onRoute(state: OverlayState, hit: Hit): boolean {
  const points = state.parts.flatMap((p) => p.points);
  if (hit.on === 'node') return points.some((p) => p.node === hit.id);
  if (hit.on !== 'edge') return false;
  const key = edgeKey(hit.from, hit.to);
  return state.parts.some((part) => {
    const ring = ringOf(part);
    return ring.slice(1).some((b, i) => {
      const a = ring[i];
      if (a.node && b.node) return edgeKey(a.node, b.node) === key;
      const edge = a.edge ?? b.edge;
      return !!edge && edgeKey(edge.from, edge.to) === key;
    });
  });
}

/** A tap beside everything of the overlay goes on from the end of the last part. */
function goOn(state: OverlayState, act: Act): void {
  const part = state.parts.at(-1);
  if (!part || part.closed) return;
  const thing = hitsOf(act).find((h) => h.on === 'node' || h.on === 'edge');
  if (state.cave ? !thing || onRoute(state, thing) : !!thing && onRoute(state, thing)) return;
  const spot = spotFor(state, act, false);
  if (!spot) return;
  state.commit(drawTo(state.shownMap!, state.overlay, spot, { free: !state.cave }));
  state.use('route');
  state.set({ wentOn: true, lifted: false });
}

function tap(state: OverlayState, act: Act): void {
  const hits = hitsOf(act);
  const held = hits.map(heldBy).filter((h) => h !== null);
  const pin = held.find((h) => h.what === 'pin');
  if (pin) {
    state.select({ type: 'pin', id: pin.id });
    if (act.hit.on === 'text') state.wantsText++;
    return;
  }
  const dot = held.find((h) => h.what === 'point');
  if (dot) {
    const part = partOf(state, dot.part);
    if (part) return takePoint(state, part, dot.index);
  }
  const body = held.find((h) => h.what === 'body' || h.what === 'mid');
  if (body) {
    const part = partOf(state, body.part);
    if (!part) return;
    const near = handlesFor(state, part)
      .map((index) => ({ index, off: distance(part.points[index], act) }))
      .sort((a, b) => a.off - b.off)[0];
    const finger = (act.pointer === 'touch' ? 18 : 8) * state.k;
    if (body.what === 'body' && near && near.off <= finger)
      return takePoint(state, part, near.index);
    const pass = passesAt(state.overlay, act, reachOf(state, act.pointer) * 2).find(
      (p) => p.part === part.id,
    );
    const legs = ringOf(part).length - 1;
    if (legs < 1) return;
    const leg = body.what === 'mid' ? body.leg : Math.min(legs - 1, Math.floor(body.at));
    const along = pass && pass.leg === leg ? pass.at : body.what === 'mid' ? 0.5 : body.at - leg;
    // A tap at a station of the route means that station, for "End here" and "Turned here".
    const [a, b] = ringOf(part)
      .slice(leg, leg + 2)
      .map((p) => distance(p, act));
    const at = Math.min(a, b) > finger ? along : a <= b ? 0 : 1;
    return state.select({
      type: 'stretch',
      part: part.id,
      ...stretchAt(state, part, leg),
      leg,
      at,
    });
  }
  if (state.chosen) return state.select(null);
  goOn(state, act);
}

// ── dragging ────────────────────────────────────────────────────────────────

/** A moved point of a part; on the line the way to the next handles follows the line. */
function moved(
  state: OverlayState,
  base: DiveMapAnnotation,
  part: OverlayPart,
  index: number,
  spot: OverlayPoint,
): DiveMapAnnotation {
  const map = state.shownMap!;
  if (!part.closed && (spot.node || spot.edge) && onLine(state, part)) {
    const handles = handlesFor(state, part);
    const at = handles.indexOf(index);
    const from = at > 0 ? handles[at - 1] : -1;
    const to = at >= 0 && at < handles.length - 1 ? handles[at + 1] : part.points.length;
    return replaceBetween(map, base, part.id, from, to, [spot], index);
  }
  return movePoint(map, base, part.id, index, spot);
}

const samePlace = (a: OverlayPoint, b: OverlayPoint) => distance(a, b) < 0.01;

/** How many points further a pulled route looks for the place to leave for the other passage. */
const SEEK = 12;

/**
 * The way between two points of a part led past a spot. Where that way would come back over the
 * route, the route is left or met earlier: another passage, no detour. Where the diver turned
 * round nothing is cut off, and a spot in a dead end is there and back.
 */
function otherWay(
  map: SiteMapOut,
  base: DiveMapAnnotation,
  part: OverlayPart,
  from: number,
  to: number,
  spot: OverlayPoint,
): DiveMapAnnotation {
  const old = part.points;
  const turned = base.turned?.part === part.id ? base.turned.point : -1;
  const back = (points: OverlayPoint[], at: number) =>
    at > 0 && at < points.length - 1 && samePlace(points[at - 1], points[at + 1]);
  const free = (at: number) => at > 0 && at < old.length - 1 && at !== turned && !back(old, at);
  const led = (from: number, to: number) => {
    for (;;) {
      const next = replaceBetween(map, base, part.id, from, to, [spot]);
      const points = next.parts?.find((p) => p.id === part.id)?.points ?? [];
      const met = to + points.length - old.length;
      if (free(to) && back(points, met)) to++;
      else if (free(from) && back(points, from)) from--;
      else {
        const spur = points.some(
          (p, i) => i > from && i < met && samePlace(p, spot) && back(points, i),
        );
        return { next, spur };
      }
    }
  };
  if (part.closed) return replaceBetween(map, base, part.id, from, to, [spot]);
  const first = led(from, to);
  const deadEnd = map.edges.filter((e) => e.from === spot.node || e.to === spot.node).length < 2;
  if (!first.spur || (spot.node && deadEnd)) return first.next;
  for (let n = 1, at = from; n <= SEEK && free(at); n++) {
    const found = led(--at, to);
    if (!found.spur) return found.next;
  }
  for (let n = 1, at = to; n <= SEEK && free(at); n++) {
    const found = led(from, ++at);
    if (!found.spur) return found.next;
  }
  return first.next;
}

/** A leg pulled at its middle: a bend, or in a cave another passage. */
function pulled(
  state: OverlayState,
  base: DiveMapAnnotation,
  part: OverlayPart,
  leg: number,
  spot: OverlayPoint,
): DiveMapAnnotation {
  if ((spot.node || spot.edge) && onLine(state, part)) {
    const handles = handlesFor(state, part);
    const from = handles.findLast((h) => h <= leg) ?? 0;
    const to = handles.find((h) => h > leg) ?? (part.closed ? part.points.length : leg + 1);
    return otherWay(state.shownMap!, base, part, from, to, spot);
  }
  return addPoint(base, part.id, leg, spot);
}

/** The drawing with the thing that is dragged at the place of the act. */
function dragged(
  state: OverlayState,
  act: Act & { type: 'drag' },
  held: Held,
  base: DiveMapAnnotation,
): { overlay: DiveMapAnnotation; chosen?: Chosen } | null {
  if (held.what === 'pin') {
    const map = state.shownMap!;
    const object = act.under.find((h) => h.on === 'node');
    const node = object?.on === 'node' ? map.nodes.find((n) => n.id === object.id) : undefined;
    const anchor: OverlayPoint = state.cave
      ? spotAt(map, state.snap(act), reachOf(state, act.pointer))
      : node && isObjectNode(node)
        ? { x: node.x, y: node.y, on: [node.id] }
        : spotAt(map, state.snap(act), reachOf(state, act.pointer), true);
    const pins = base.pins.map((p) => {
      if (p.id !== held.id) return p;
      const { node: n, edge, on, ...rest } = p;
      void [n, edge, on];
      return { ...rest, ...anchor };
    });
    return { overlay: { ...base, pins }, chosen: { type: 'pin', id: held.id } };
  }
  const chosen = state.chosen;
  if (held.what === 'grip') {
    if (chosen?.type !== 'stretch') return null;
    const part = base.parts?.find((p) => p.id === chosen.part);
    if (!part) return null;
    const ring = ringOf(part);
    const near = ring
      .map((p, i) => ({ i, off: distance(p, act) }))
      .sort((a, b) => a.off - b.off)[0].i;
    const kind = kindAt(part, chosen.from);
    const from = held.end === 'start' ? Math.min(near, chosen.to) : chosen.from;
    const to = held.end === 'end' ? Math.max(near - 1, chosen.from) : chosen.to;
    const plain = setLegKind(base, part.id, chosen.from, chosen.to, null);
    return {
      overlay: setLegKind(plain, part.id, from, to, kind),
      chosen: { ...chosen, from, to, leg: from, at: 0.5 },
    };
  }
  const part = base.parts?.find((p) => p.id === held.part);
  if (!part) return null;
  if (held.what === 'body') {
    if (!isFree(state, part)) return null;
    return { overlay: moveParts(base, act.dx, act.dy, part.id) };
  }
  if (held.what === 'point' && base.turned?.part === part.id && base.turned.point === held.index) {
    if (chosen?.type === 'turn') {
      const passes = passesAt(base, act, Infinity).filter((p) => p.part === part.id);
      const pass = passes.sort((a, b) => a.off - b.off)[0];
      if (!pass) return null;
      const put = pointAt(state.shownMap!, base, pass);
      return { overlay: setTurned(put.overlay, { part: part.id, point: put.point }) };
    }
  }
  const spot = spotFor(state, act, true);
  if (!spot) return null;
  const onto = state.cave ? spotAt(state.shownMap!, act, reachOf(state, act.pointer)) : spot;
  const to = onto.node || onto.edge ? onto : spot;
  return held.what === 'point'
    ? { overlay: moved(state, base, part, held.index, to) }
    : { overlay: pulled(state, base, part, held.leg, to) };
}

/** Whether the view shows a dot to pull on the leg at `at`: it leaves out short legs. */
function hasDot(state: OverlayState, part: OverlayPart, at: number, pointer: 'touch' | 'mouse') {
  const ring = ringOf(part);
  const leg = Math.max(0, Math.min(ring.length - 2, Math.floor(at)));
  return distance(ring[leg], ring[leg + 1]) >= (pointer === 'touch' ? 44 : 28) * state.k;
}

function drag(state: OverlayState, act: Act & { type: 'drag' }): boolean | void {
  const held = heldBy(act.hit);
  if (!held || !state.draw) return false;
  if (held.what === 'body') {
    const part = partOf(state, held.part);
    if (part && !isFree(state, part)) {
      if (act.phase === 'start')
        state.set({ said: hasDot(state, part, held.at, act.pointer) ? 'line-part' : 'short-leg' });
      return false;
    }
  }
  if (act.phase === 'cancel') return state.preview(null);
  const next = dragged(state, act, held, state.draw.overlay);
  if (!next) return;
  if (act.phase === 'end') {
    state.commit(next.overlay);
    if (next.chosen) state.select(next.chosen);
  } else state.preview(next.overlay);
}

// ── what the buttons do ─────────────────────────────────────────────────────

export function turnHereChosen(state: OverlayState): void {
  const chosen = state.chosen;
  if (chosen?.type === 'point')
    state.commit(setTurned(state.overlay, { part: chosen.part, point: chosen.index }));
  else if (chosen?.type === 'stretch') {
    const put = pointAt(state.shownMap!, state.overlay, chosen);
    state.commit(setTurned(put.overlay, { part: chosen.part, point: put.point }));
  } else return;
  state.select({ type: 'turn' });
}

export function removeChosen(state: OverlayState): boolean {
  const chosen = state.chosen;
  if (!chosen || chosen.type === 'turn') return false;
  if (chosen.type === 'pin') state.commit(removePin(state.overlay, chosen.id));
  else {
    const part = partOf(state, chosen.part);
    if (!part) return false;
    if (chosen.type === 'stretch') {
      const whole = chosen.from === 0 && chosen.to >= ringOf(part).length - 2;
      state.commit(
        whole
          ? removePart(state.overlay, part.id)
          : removeLegs(state.overlay, part.id, chosen.from, chosen.to),
      );
    } else {
      const handles = handlesFor(state, part);
      const at = handles.indexOf(chosen.index);
      const between = at > 0 && at < handles.length - 1;
      state.commit(
        between && !part.closed && onLine(state, part)
          ? replaceBetween(
              state.shownMap!,
              state.overlay,
              part.id,
              handles[at - 1],
              handles[at + 1],
              [],
            )
          : removeRoutePoint(state.overlay, part.id, chosen.index),
      );
    }
  }
  state.select(null);
  return true;
}

export function setStretchKind(state: OverlayState, kind: 'scooter' | 'surface' | null): void {
  const chosen = state.chosen;
  if (chosen?.type !== 'stretch') return;
  state.commit(setLegKind(state.overlay, chosen.part, chosen.from, chosen.to, kind));
}

export function notHere(state: OverlayState): void {
  state.commit(setTurned(state.overlay, null));
  state.select(null);
}

export function markName(state: OverlayState, id: string) {
  const index = state.overlay.pins.findIndex((p) => p.id === id);
  const pin = state.overlay.pins[index];
  return pin
    ? { number: index + 1, name: pin.note.trim() || markLabel(knownMark(pin.kind)) }
    : null;
}

function hint(state: OverlayState): HintState {
  if (state.previewed && state.parts.length) return { at: 'dragging', metres: totalMetres(state) };
  const { said } = state.flags;
  if (said === 'line-part' || said === 'short-leg')
    return { at: 'line-part', small: said === 'short-leg' };
  const chosen = state.chosen;
  if (chosen?.type === 'turn') return { at: 'turn' };
  if (chosen?.type === 'pin') {
    const mark = markName(state, chosen.id);
    if (mark) return { at: 'mark', ...mark };
  }
  if (chosen?.type === 'point') {
    const points = partOf(state, chosen.part)?.points ?? [];
    const node = points[chosen.index]?.node;
    const middle = chosen.index > 0 && chosen.index < points.length - 1;
    const found = state.shownMap!.nodes.find((n) => n.id === node);
    return { at: 'point', station: found?.label ?? '', depth: found?.depth ?? null, middle };
  }
  if (chosen?.type === 'stretch') {
    const part = partOf(state, chosen.part);
    if (part)
      return {
        at: 'stretch',
        metres: metresOf(state, [pieceOf(part, chosen.from, chosen.to)]),
        kind: kindAt(part, chosen.from),
        off: state.cave && !part.legs?.length && isFree(state, part),
        station: chosen.at === 0 || chosen.at === 1,
      };
  }
  return { at: 'select-none' };
}

function actions(state: OverlayState): ToolAction[] {
  const chosen = state.chosen;
  if (!chosen) return [];
  const remove: ToolAction = {
    id: 'delete',
    label: 'Delete',
    icon: 'delete',
    run: () => removeChosen(state),
  };
  if (chosen.type === 'turn')
    return [{ id: 'not-here', label: 'Not here', main: true, run: () => notHere(state) }];
  if (chosen.type === 'pin')
    return [remove, { id: 'details', label: 'Details', icon: 'details', run: () => {} }];
  const turned: ToolAction = {
    id: 'turned',
    label: 'Turned here',
    main: true,
    run: () => turnHereChosen(state),
  };
  const part = partOf(state, chosen.part);
  const removable = chosen.type === 'point' || (!!part && isFree(state, part));
  return removable ? [turned, remove] : [turned];
}

/** Move the selected point or mark by one step of the grid. */
function nudge(state: OverlayState, dx: number, dy: number): boolean {
  const chosen = state.chosen;
  const step = Math.max(0.1, state.snap({ x: 4 * state.k, y: 0 }).x);
  const by = (p: MapPoint) => ({ x: p.x + dx * step, y: p.y + dy * step });
  if (chosen?.type === 'pin') {
    const pins = state.overlay.pins.map((pin) => {
      if (pin.id !== chosen.id) return pin;
      // Tied to a station or line it would be back there when the dive is shown.
      const { node, edge, on, ...rest } = pin;
      void [node, edge, on];
      return { ...rest, ...by(pin) };
    });
    state.commit({ ...state.overlay, pins }, `nudge:${chosen.id}`);
    return true;
  }
  if (chosen?.type === 'point') {
    const part = partOf(state, chosen.part);
    if (!part || (state.cave && onLine(state, part))) return false;
    const to = by(part.points[chosen.index]);
    state.commit(
      movePoint(state.shownMap!, state.overlay, part.id, chosen.index, to),
      `nudge:${part.id}`,
    );
    return true;
  }
  return false;
}

export const select: Tool = {
  join: false,
  empty: () => 'pan',
  act(act, state) {
    if (act.type === 'press') return false;
    if (act.type === 'tap') return tap(state, act);
    if (act.type === 'drag') return drag(state, act);
  },
  command(command, state) {
    if (command.type === 'delete') return removeChosen(state);
    if (command.type === 'escape' && state.chosen) {
      state.select(null);
      return true;
    }
    if (command.type === 'nudge') return nudge(state, command.dx, command.dy);
    if (command.type === 'letter' && command.letter === 't') {
      turnHereChosen(state);
      return true;
    }
    return false;
  },
  hint,
  actions,
};
