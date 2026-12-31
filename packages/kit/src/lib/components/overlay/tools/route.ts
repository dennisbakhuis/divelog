/** The Route tool: tap or draw the way of the dive, part by part. */

import { cleanStroke } from '#lib/core/dive/map-edit.js';
import {
  closePart,
  drawPoints,
  drawTo,
  followShape,
  newPart,
  removePart,
  removeRoutePoint,
  setTurned,
  shorten,
  spotAt,
  wayAlong,
} from '#lib/core/dive/overlay-edit.js';
import type { OverlayPoint } from '#lib/core/dive/overlay.js';
import type { DiveMapAnnotation, MapPoint } from '#lib/core/dive/sitemap.js';
import type { Act } from '#lib/core/map/act.js';
import type { HintState } from '../hints.js';
import type { OverlayState } from '../state.svelte.js';
import { distance, reachOf, spotFor, totalMetres } from './spot.js';
import type { Tool } from './types.js';

/** The part and the end that the next point goes on from. */
export function going(state: OverlayState) {
  const { resume } = state.flags;
  const part = resume ? state.parts.find((p) => p.id === resume.part) : state.parts.at(-1);
  return part ? { part, end: resume?.end ?? ('end' as const) } : null;
}

export function turnedHere(state: OverlayState): void {
  const on = going(state);
  if (!on || !on.part.points.length) return;
  const point = on.end === 'start' ? 0 : on.part.points.length - 1;
  state.commit(setTurned(state.overlay, { part: on.part.id, point }));
}

/** Whether the route has something that is not turned yet. */
function canTurn(state: OverlayState): boolean {
  const on = going(state);
  if (!on || on.part.points.length < 2) return false;
  const point = on.end === 'start' ? 0 : on.part.points.length - 1;
  const { turned } = state.overlay;
  return !(turned?.part === on.part.id && turned.point === point);
}

export function clearRoute(state: OverlayState): void {
  const { turned, ...rest } = state.overlay;
  void turned;
  state.commit({ ...rest, parts: [] });
  state.select(null);
  state.set({ lifted: false, begun: null, resume: null, free: false });
  state.use('route');
}

/** Start here: only what was tapped, without the way from the entrance. */
export function startHere(state: OverlayState): void {
  const { begun } = state.flags;
  if (!begun) return;
  const place = { part: begun.part, leg: begun.point - 1, at: 1 };
  state.commit(shorten(state.shownMap!, state.overlay, place, 'start'));
  state.set({ begun: null });
}

export function straightInstead(state: OverlayState): void {
  const { followed } = state.flags;
  if (!followed) return;
  state.commit(drawTo(state.shownMap!, followed.before, followed.spot, { free: true }));
}

/** The route ends at the point that was tapped, without the way back to it. */
export function endThere(state: OverlayState): void {
  const { wentBack } = state.flags;
  if (!wentBack) return;
  state.commit(shorten(state.shownMap!, wentBack.before, wentBack.place));
  state.set({ resume: null });
}

/** The way from the entrance to a first tap, when there is one along the line. */
function fromEntrance(state: OverlayState, spot: OverlayPoint): DiveMapAnnotation | null {
  const map = state.shownMap!;
  const entrance = map.nodes.find((n) => n.type === 'entrance' || n.type === 'entry');
  if (!entrance || (!spot.node && !spot.edge)) return null;
  const from: OverlayPoint = { x: entrance.x, y: entrance.y, node: entrance.id };
  if (!wayAlong(map, from, spot)?.length) return null;
  return drawTo(map, newPart(state.overlay, from).overlay, spot);
}

function place(state: OverlayState, spot: OverlayPoint): void {
  const map = state.shownMap!;
  const { free, lifted, resume } = state.flags;
  const loose = !state.cave || free;
  const on = going(state);
  if (!on || lifted) {
    const fresh = state.cave && !on && !free && !lifted;
    const drawn = fresh ? fromEntrance(state, spot) : null;
    state.commit(drawn ?? newPart(state.overlay, spot).overlay);
    const part = state.parts.at(-1)!;
    state.set({
      lifted: false,
      resume: null,
      begun: drawn ? { part: part.id, point: part.points.length - 1 } : null,
    });
    return;
  }
  const previous = on.part.points.at(on.end === 'end' ? -1 : 0)!;
  const shared = !state.cave && previous.on?.find((id) => spot.on?.includes(id));
  const line = shared ? map.lines.find((l) => l.id === shared) : undefined;
  const before = state.overlay;
  if (line && on.end === 'end') {
    const points = followShape(line, previous, spot).slice(1);
    state.commit(drawPoints(before, points, { part: on.part.id }));
    const what = line.kind === 'depth' ? 'contour' : line.kind === 'shoreline' ? 'shore' : 'line';
    state.set({ followed: { before, spot, what }, begun: null });
    return;
  }
  state.commit(drawTo(map, before, spot, { part: resume?.part, end: on.end, free: loose }));
  const passed = spot.node ? on.part.points.findLastIndex((p) => p.node === spot.node) : -1;
  // Not at the way in: a dive that swam home does end there.
  const back = !loose && on.end === 'end' && passed > 0 && passed < on.part.points.length - 1;
  state.set({
    begun: null,
    wentBack: back ? { before, place: { part: on.part.id, leg: passed - 1, at: 1 } } : null,
    ...(free && spot.node ? { free: false } : {}),
  });
}

/** A tap on the start of the last part closes it into a round. */
function closing(state: OverlayState, act: Act): boolean {
  if (state.cave || state.flags.lifted || state.flags.resume) return false;
  const part = state.parts.at(-1);
  if (!part || part.closed || part.points.length < 3) return false;
  if (distance(part.points[0], act) > Math.max(reachOf(state, act.pointer), 22 * state.k))
    return false;
  state.commit(closePart(state.shownMap!, state.overlay, part.id));
  return true;
}

/**
 * A new part that starts where the last one ended is the same way swum on. Two parts there would look
 * like one route and be two.
 */
function goesOn(state: OverlayState, spot: OverlayPoint, reach: number): boolean {
  const part = state.parts.at(-1);
  if (!state.flags.lifted || !part || part.closed || !part.points.length) return false;
  const last = part.points.at(-1)!;
  if (last.node && spot.node) return last.node === spot.node;
  return distance(last, spot) <= reach;
}

/** A line drawn by hand, as one step; it goes on where the route is. */
function stroke(state: OverlayState, raw: MapPoint[]): void {
  const map = state.shownMap!;
  const { points, closed } = cleanStroke(raw, 3 * state.k);
  if (points.length < 2) return;
  const spots = points.map((p) => spotAt(map, state.snap(p), 8 * state.k, true));
  if (goesOn(state, spots[0], 14 * state.k)) state.set({ lifted: false, resume: null });
  const on = state.flags.lifted ? null : going(state);
  if (on) {
    const last = on.part.points.at(on.end === 'end' ? -1 : 0)!;
    if (distance(last, spots[0]) <= 14 * state.k) spots.shift();
    state.commit(drawPoints(state.overlay, spots, { part: on.part.id, end: on.end }));
  } else {
    const started = newPart(state.overlay, spots[0]);
    let next = drawPoints(started.overlay, spots.slice(1), { part: started.id });
    if (closed) next = closePart(map, next, started.id);
    state.commit(next);
  }
  state.set({ lifted: false, byHand: false, begun: null });
}

function removeLast(state: OverlayState): boolean {
  const on = going(state);
  if (!on) return false;
  const { part, end } = on;
  const only = part.points.length < 2;
  state.commit(
    only
      ? removePart(state.overlay, part.id)
      : removeRoutePoint(state.overlay, part.id, end === 'end' ? part.points.length - 1 : 0),
  );
  if (only) state.set({ resume: null });
  return true;
}

function deepest(state: OverlayState): number | null {
  const map = state.shownMap!;
  const ids = new Set(state.parts.flatMap((p) => p.points.map((q) => q.node)));
  const depths = map.nodes.flatMap((n) => (ids.has(n.id) && n.depth !== null ? [n.depth] : []));
  return depths.length ? Math.max(...depths) : null;
}

function hint(state: OverlayState): HintState {
  const { free, followed, missed, wentOn, wentBack, begun, lifted } = state.flags;
  const last = state.parts.at(-1);
  if (wentOn) return { at: 'going-on' };
  if (free) return { at: 'route-free' };
  if (missed) return { at: 'route-missed' };
  if (!last) {
    if (state.overlay.map_id === 'locator') return { at: 'locator' };
    return { at: 'route-none', cave: state.cave };
  }
  if (lifted) return { at: 'route-lifted' };
  if (wentBack) return { at: 'route-back' };
  if (followed) return { at: 'route-followed', what: followed.what };
  const metres = totalMetres(state);
  if (last.closed) return { at: 'route-closed', metres };
  if (begun) return { at: 'route-first', metres, deepest: deepest(state), turned: !canTurn(state) };
  const round = last.points.length > 2;
  return { at: 'route-on', cave: state.cave, metres, turned: !!state.overlay.turned, round };
}

export const route: Tool = {
  join: true,
  empty(state) {
    if (state.flags.byHand) return 'stroke';
    return !state.cave || state.flags.free ? 'hold' : 'pan';
  },
  act(act, state) {
    if (act.type === 'press' || act.type === 'drag') return false;
    if (act.type === 'stroke') {
      if (act.phase === 'end') stroke(state, act.points);
      return;
    }
    if (act.type !== 'tap') return;
    if (closing(state, act)) return;
    const spot = spotFor(state, act, state.flags.free);
    state.set({ missed: !spot });
    if (!spot) return;
    if (goesOn(state, spot, Math.max(reachOf(state, act.pointer), 14 * state.k))) {
      state.set({ lifted: false, resume: null, begun: null });
    } else place(state, spot);
  },
  command(command, state) {
    if (command.type === 'delete') return removeLast(state);
    if (command.type !== 'letter') return false;
    if (command.letter === 't') turnedHere(state);
    else if (command.letter === 'p' && state.parts.length) state.set({ lifted: true });
    else if (command.letter === 'f' && state.cave) state.set({ free: !state.flags.free });
    else return false;
    return true;
  },
  hint,
  actions(state) {
    if (!state.parts.length) return [];
    return [
      {
        id: 'turned',
        label: 'Turned here',
        main: true,
        off: !canTurn(state),
        run: () => turnedHere(state),
      },
    ];
  },
};
