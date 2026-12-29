/**
 * Two things that are not tools in the strip but take over the pointer: placing the traced
 * picture, and the ruler.
 */

import { rescaleUnderlay } from '#lib/core/map/trace.js';
import type { Act } from '#lib/core/map/act.js';
import { parseNumber } from '../../NumberField.svelte';
import { pictureHint, rulerHint } from '../hints.js';
import type { EditorState } from '../state.svelte.js';
import { dragThing } from './move.js';
import type { Tool } from './types.js';

export function startPicture(state: EditorState) {
  state.setTool('select');
  state.clearSelection();
  state.ruler = false;
  state.panel = null;
  state.picture = { spots: [], metres: '' };
}

/** Done: with two spots and a distance the picture gets its size. */
export function donePicture(state: EditorState) {
  const picture = state.picture;
  state.picture = null;
  const underlay = state.map.underlay;
  if (!picture || !underlay || picture.spots.length < 2) return;
  const metres = parseNumber(picture.metres);
  if (!metres || metres <= 0) return;
  const next = rescaleUnderlay(underlay, picture.spots[0], picture.spots[1], metres);
  if (!next) return;
  state.commit({ ...state.map, underlay: next });
  // The picture stays as large on the screen; the metres change under it.
  state.env.zoom(picture.spots[0], underlay.scale / next.scale);
}

function spot(act: Act, state: EditorState) {
  const picture = state.picture!;
  const at = { x: act.x, y: act.y };
  let spots = picture.spots;
  if (spots.length < 2) spots = [...spots, at];
  else {
    const [a, b] = spots.map((p) => Math.hypot(p.x - at.x, p.y - at.y));
    spots = a < b ? [at, spots[1]] : [spots[0], at];
  }
  state.picture = { ...picture, spots };
  if (spots.length === 2) state.env.focus('metres');
}

export const pictureTool: Tool = {
  act: (act, state) => {
    if (act.type === 'tap') return spot(act, state);
    if (act.type === 'drag') return dragThing(act, state);
    if (act.type === 'press') return false;
  },
  command: (key, state) => {
    if (key.type === 'finish' || key.type === 'enter') donePicture(state);
    else if (key.type === 'escape') state.picture = null;
    else if (key.type === 'delete') state.remove();
    else return false;
    return true;
  },
  hint: pictureHint,
  actions: (state) => [{ id: 'done', label: 'Done', main: true, run: () => donePicture(state) }],
  cursor: 'crosshair',
  empty: () => 'pan',
  join: () => false,
};

export const rulerTool: Tool = {
  act: (act, state) => {
    const at = { x: act.x, y: act.y };
    if (act.type === 'tap') {
      state.rule = state.rule.length === 1 ? [state.rule[0], at] : [at];
    } else if (act.type === 'stroke' && act.phase !== 'cancel' && act.points.length > 1) {
      state.rule = [act.points[0], act.points.at(-1)!];
    } else if (act.type === 'drag' || act.type === 'press') return false;
  },
  command: (key, state) => {
    if (key.type !== 'escape') return false;
    state.ruler = false;
    return true;
  },
  hint: rulerHint,
  actions: () => [],
  cursor: 'crosshair',
  empty: () => 'stroke',
  join: () => false,
};
