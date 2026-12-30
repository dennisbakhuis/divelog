/** Dragging on the map: what a held thing does while the finger moves. */

import {
  findNode,
  moveAreaPoint,
  moveLinePoint,
  moveNode,
  type MapNode,
  type MapPoint,
  type SiteMap,
} from '#lib/core/dive/sitemap.js';
import { textWidth } from '#lib/core/map/labels.js';
import {
  changeThings,
  dragHandle,
  insertPoint,
  middleOfThings,
  labelAnchor,
  moveLabel,
  objectHandle,
  turnObject,
} from '#lib/core/dive/map-edit.js';
import { moveUnderlay, rotateUnderlay, underlayCentre } from '#lib/core/map/trace.js';
import { hasHit } from '#lib/core/map/hit.js';
import type { Act, Hit } from '#lib/core/map/act.js';
import { isEmptyMap, shapeHit, thingOf, type EditorState } from '../state.svelte.js';

type Drag = Extract<Act, { type: 'drag' }>;

/** A handle at least this many pixels from the middle of its object. */
export const HANDLE_REACH = 28;
/** The size of a name on the map and half the room of a handle, in pixels. */
const NAME = 13;
const HANDLE_ROOM = 11;
/** How far the handle of a group stands above its box, in pixels. */
const GROUP_REACH = 30;

/** Where the handle that turns a group is. */
export function groupHandle(state: EditorState): { about: MapPoint; handle: MapPoint } | null {
  const things = state.things;
  const about = middleOfThings(state.map, things);
  if (!about) return null;
  const tops = [
    ...state.map.nodes.filter((n) => things.nodes.includes(n.id)).map((n) => n.y),
    ...state.map.lines.filter((l) => things.lines.includes(l.id)).flatMap((l) => l.points),
    ...state.map.areas.filter((a) => things.areas.includes(a.id)).flatMap((a) => a.points),
  ].map((p) => (typeof p === 'number' ? p : p.y));
  const top = Math.min(...tops);
  return { about, handle: { x: about.x, y: top - GROUP_REACH * state.env.pixel() } };
}

/** Whether a name that was put somewhere by hand lies where the handle would be. */
function underName(node: MapNode, handle: MapPoint, pixel: number): boolean {
  if (node.label_dx == null && node.label_dy == null) return false;
  if (!node.label) return false;
  const beside = Math.abs(node.x + (node.label_dx ?? 0) - handle.x);
  const above = handle.y - node.y - (node.label_dy ?? 0);
  return (
    beside < (textWidth(node.label, NAME) / 2 + HANDLE_ROOM) * pixel &&
    above > -(HANDLE_ROOM + NAME) * pixel &&
    above < (HANDLE_ROOM + 2 * NAME) * pixel
  );
}

/** While a handle is pulled it stays on the side it was taken from. */
const side = new WeakMap<EditorState, boolean>();

const opposite = (about: MapPoint, p: MapPoint) => ({ x: 2 * about.x - p.x, y: 2 * about.y - p.y });

/** Whether the handle stands on the far side of its object, to leave the name free. */
function flipped(state: EditorState, node: MapNode): boolean {
  const pixel = state.env.pixel();
  return side.get(state) ?? underName(node, objectHandle(node, 2 * HANDLE_REACH * pixel), pixel);
}

/** The handle of the selected object, which turns and sizes it. */
export function turnHandle(state: EditorState): MapPoint | null {
  const node = state.node;
  if (!node || node.type === 'station' || state.picture) return null;
  // A selected name is what a finger drags; the handle would lie over it.
  if (state.selection[0]?.on === 'text') return null;
  if (node.type !== 'object' && node.type !== 'platform' && node.type !== 'wreck') return null;
  const handle = objectHandle(node, 2 * HANDLE_REACH * state.env.pixel());
  return flipped(state, node) ? opposite(node, handle) : handle;
}

const along = (state: EditorState, d: number) => {
  const step = state.grid;
  return step ? Math.round(d / step) * step : d;
};

const angle = (about: MapPoint, p: MapPoint) =>
  (Math.atan2(p.y - about.y, p.x - about.x) * 180) / Math.PI;

/** Everything selected, single points too, moved from where `start` has it. */
export function moveSeveral(state: EditorState, start: SiteMap, dx: number, dy: number) {
  const things = state.things;
  let next = changeThings(start, things, { dx, dy });
  for (const { of, id, index } of things.points) {
    const shapes = of === 'line' ? start.lines : start.areas;
    const point = shapes.find((s) => s.id === id)?.points[index];
    const move = of === 'line' ? moveLinePoint : moveAreaPoint;
    if (point) next = move(next, id, index, point.x + dx, point.y + dy);
  }
  return next;
}

/** Whether the selection is everything there is on the map. */
function everything(state: EditorState): boolean {
  const { nodes, lines, areas } = state.things;
  const map = state.map;
  return (
    !isEmptyMap(map) &&
    nodes.length === map.nodes.length &&
    lines.length === map.lines.length &&
    areas.length === map.areas.length
  );
}

/** Where the drag began, for turning by how far a handle went round. */
const began = new WeakMap<EditorState, MapPoint>();

function extraDrag(state: EditorState, act: Drag, id: string): boolean {
  if (id === 'picture' || id === 'turnpic') {
    state.dragTo((start) => {
      const underlay = start.underlay;
      if (!underlay) return start;
      if (id === 'picture') return { ...start, underlay: moveUnderlay(underlay, act.dx, act.dy) };
      if (!state.pictureSize) return start;
      const pivot = underlayCentre(underlay, state.pictureSize);
      const from = began.get(state)!;
      const by = angle(pivot, act) - angle(pivot, from);
      const rotation = Math.round(underlay.rotation + by);
      return { ...start, underlay: rotateUnderlay(underlay, rotation, pivot) };
    }, act.phase);
    return true;
  }
  if (id === 'handle') {
    const node = state.node;
    if (!node) return false;
    if (act.phase === 'start') side.set(state, flipped(state, node));
    const far = side.get(state);
    state.dragTo((start) => {
      const before = findNode(start, node.id)!;
      const to = far ? opposite(before, act) : act;
      if (act.shift) return turnObject(start, node.id, Math.round(angle(before, to) / 15) * 15);
      const from = began.get(state)!;
      return dragHandle(start, node.id, to, far ? opposite(before, from) : from);
    }, act.phase);
    if (act.phase === 'end' || act.phase === 'cancel') side.delete(state);
    return true;
  }
  if (id === 'group') {
    const from = began.get(state)!;
    state.dragTo((start) => {
      const about = middleOfThings(start, state.things)!;
      const step = act.shift ? 15 : 5;
      const turn = Math.round((angle(about, act) - angle(about, from)) / step) * step;
      return changeThings(start, state.things, { turn, about });
    }, act.phase);
    return true;
  }
  return false;
}

/** Whether a thing is part of what is selected, for a group that moves as one. */
function ofGroup(state: EditorState, hit: Hit): boolean {
  if (state.selection.length < 2) return false;
  if (hasHit(state.selection, hit)) return true;
  const shape = shapeHit(hit);
  return !!shape && hasHit(state.selection, { on: shape.of, id: shape.id });
}

/**
 * Move what is held. Returns false at the start when there is nothing to move, so the drag pans.
 */
export function dragThing(act: Drag, state: EditorState): boolean {
  const { hit, phase } = act;
  const at = state.snapped(act);
  const [dx, dy] = [along(state, act.dx), along(state, act.dy)];
  const done = phase === 'end';
  if (phase === 'start') {
    const handle =
      hit.on === 'point' && hit.of === 'extra'
        ? hit.id === 'handle'
          ? turnHandle(state)
          : hit.id === 'group'
            ? groupHandle(state)?.handle
            : null
        : null;
    began.set(state, handle ?? { x: act.x - act.dx, y: act.y - act.dy });
  }
  if (hit.on === 'nothing') return false;
  if ((hit.on === 'point' || hit.on === 'extra') && !shapeHit(hit)) {
    return 'id' in hit && extraDrag(state, act, hit.id);
  }

  if (ofGroup(state, thingOf(hit))) {
    state.dragTo((start) => moveSeveral(state, start, dx, dy), phase);
    if (done && state.map.underlay && everything(state)) state.left = { dx, dy };
    return true;
  }

  if (hit.on === 'text') {
    const thing = thingOf(hit);
    const shape = shapeHit(thing);
    const named =
      thing.on === 'node'
        ? { kind: 'node' as const, id: thing.id }
        : shape && { kind: shape.of, id: shape.id };
    if (!named) return false;
    state.dragTo((start) => {
      const items = named.kind === 'node' ? start.nodes : start[`${named.kind}s`];
      const item = items.find((i) => i.id === named.id);
      const placed = item?.label_dx != null || item?.label_dy != null;
      const from = placed ? null : labelAnchor(start, named);
      // A name not yet moved stands beside its thing, so it goes from there and not from the middle.
      return moveLabel(
        start,
        named,
        from
          ? { dx: act.x - from.x, dy: act.y - from.y }
          : { dx: (item?.label_dx ?? 0) + act.dx, dy: (item?.label_dy ?? 0) + act.dy },
      );
    }, phase);
    return true;
  }

  if (hit.on === 'node') {
    state.dragTo((start) => moveNode(start, hit.id, at.x, at.y), phase);
    if (done && !hasHit(state.selection, hit)) state.select(hit);
  } else if (hit.on === 'point') {
    const move = hit.of === 'line' ? moveLinePoint : moveAreaPoint;
    state.dragTo((start) => move(start, hit.id, hit.index, at.x, at.y), phase);
    if (done) state.select(hit);
  } else if (hit.on === 'mid') {
    if (hit.of === 'extra') return false;
    const of = hit.of;
    state.dragTo((start) => insertPoint(start, of, hit.id, hit.index, at), phase);
    if (done) state.select({ on: 'point', of, id: hit.id, index: hit.index + 1 });
  } else if (hit.on === 'edge') {
    state.dragTo((start) => changeThings(start, { nodes: [hit.from, hit.to] }, { dx, dy }), phase);
  } else if (hit.on === 'line' || hit.on === 'area') {
    const things = hit.on === 'line' ? { lines: [hit.id] } : { areas: [hit.id] };
    state.dragTo((start) => changeThings(start, things, { dx, dy }), phase);
  } else return false;
  return true;
}
