/** Line and Area: points tapped one after another, or one stroke by hand. */

import { findNode } from '#lib/core/dive/sitemap.js';
import { cleanStroke, type LineTap } from '#lib/core/dive/map-edit.js';
import type { Act } from '#lib/core/map/act.js';
import type { EditorCommand } from '#lib/core/ui/editor-keys.js';
import { shapeHint } from '../hints.js';
import type { EditorState } from '../state.svelte.js';
import { dragThing } from './move.js';
import { commonCommand, remove } from './select.js';
import type { Action, Tool } from './types.js';

/** A stroke that ends this close to its start closes, in pixels. */
const CLOSES = 14;
/** How far the clean line may keep from the stroke, in pixels. */
const STROKE_KEEPS = 3;

/** Lines that are tied to the objects they were tapped on; the others follow no one. */
const TIED = new Set(['line', 'pipe', 'path', 'wall']);

function tapped(state: EditorState, act: Act): LineTap {
  const on = state.tool === 'line' && act.hit.on === 'node' ? act.hit.id : null;
  if (on && !state.lineKindPicked && !state.draft.length && !state.going) state.lineKind = 'line';
  if (on && TIED.has(state.kindOfLine)) {
    const node = findNode(state.map, on)!;
    return { x: node.x, y: node.y, on };
  }
  return state.snapped(act);
}

/** A tap on the first point again closes the shape. */
function onFirst(state: EditorState, act: Act): boolean {
  const [first] = state.draft;
  if (!first || state.draft.length < 3) return false;
  const reach = (act.pointer === 'touch' ? 22 : 10) * state.env.pixel();
  return Math.hypot(first.x - act.x, first.y - act.y) <= Math.max(state.grid * 2, reach);
}

/** Open the field that is wanted after a shape is made. */
function finish(state: EditorState, closed = false, stroke?: LineTap[]) {
  const made = state.finishShape(closed, stroke);
  const hit = state.selection[0];
  if (made && (hit?.on === 'line' || hit?.on === 'area')) state.followWith(made, hit.id);
}

function tap(act: Act, state: EditorState) {
  if (onFirst(state, act)) finish(state, true);
  else if (state.going) state.goOn([tapped(state, act)]);
  else state.setDraft([...state.draft, tapped(state, act)]);
}

function stroke(act: Extract<Act, { type: 'stroke' }>, state: EditorState) {
  if (act.phase !== 'end' || act.points.length < 2) return;
  const clean = cleanStroke(act.points, STROKE_KEEPS * state.env.pixel());
  const [first, last] = [act.points[0], act.points.at(-1)!];
  const closed =
    Math.hypot(first.x - last.x, first.y - last.y) <= CLOSES * state.env.pixel() &&
    clean.points.length > 2;
  if (state.going) state.goOn(clean.points);
  else if (state.draft.length) state.setDraft([...state.draft, ...clean.points]);
  else if (state.tool === 'line' || clean.points.length >= 3) finish(state, closed, clean.points);
}

function actions(state: EditorState): Action[] {
  if (!state.draft.length) return [];
  return [
    {
      id: 'finish',
      label: 'Finish',
      main: true,
      off: !state.finishable,
      run: () => finish(state),
    },
    remove(state),
  ];
}

function command(key: EditorCommand, state: EditorState): boolean {
  if ((key.type === 'finish' || key.type === 'enter') && (state.draft.length || state.going)) {
    if (state.going) state.endShape();
    else finish(state);
    return true;
  }
  return commonCommand(key, state);
}

export const shapeTool: Tool = {
  act: (act, state) => {
    if (act.type === 'tap') return tap(act, state);
    if (act.type === 'stroke') return stroke(act, state);
    if (act.type === 'drag') return !state.draft.length && dragThing(act, state);
    if (act.type === 'press') return false;
  },
  command,
  hint: shapeHint,
  actions,
  cursor: 'crosshair',
  empty: (state) => (state.byHand ? 'stroke' : 'hold'),
  join: () => true,
};
