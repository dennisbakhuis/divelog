/** Object: each tap puts one of the chosen kind, with or without a sign. */

import { addNode, findNode, isObjectNode, updateNode } from '#lib/core/dive/sitemap.js';
import type { Act } from '#lib/core/map/act.js';
import type { EditorCommand } from '#lib/core/ui/editor-keys.js';
import { objectHint } from '../hints.js';
import type { EditorState } from '../state.svelte.js';
import { dragThing } from './move.js';
import { commonCommand, details, duplicate, offer, remove } from './select.js';
import type { Action, Tool } from './types.js';

/** Another object this close takes the tap instead of getting a neighbour, in pixels. */
const ON_ANOTHER = 12;
/** Half the sign of an object, in pixels. */
const SIGN = 13.5;
const BESIDE = 40;

export function placeObject(state: EditorState, at: { x: number; y: number }) {
  if (!state.objectKind) return;
  const spot = state.snapped(at);
  const added = addNode(state.map, spot.x, spot.y, null, state.newId('n'));
  state.commit(updateNode(added.map, added.id, { type: 'object', object_kind: state.objectKind }));
  state.select({ on: 'node', id: added.id });
  state.followWith('object', added.id);
}

/** The object a tap is on, rather than beside; `room` is how far off its sign that still is. */
export function under(state: EditorState, act: Act, room = ON_ANOTHER): string | null {
  if (act.hit.on !== 'node') return null;
  const node = findNode(state.map, act.hit.id);
  if (!node || !isObjectNode(node)) return null;
  const k = state.env.pixel();
  const reach = Math.max((room + SIGN) * k, (node.size ?? 0) / 2);
  return Math.hypot(node.x - act.x, node.y - act.y) <= reach ? node.id : null;
}

function actions(state: EditorState): Action[] {
  if (!state.node) return [];
  const made = offer(state);
  return [made ?? duplicate(state), remove(state), details(state)];
}

function command(key: EditorCommand, state: EditorState): boolean {
  if (key.type === 'space') {
    const last = state.node;
    if (!last) return false;
    placeObject(state, { x: last.x + BESIDE * state.env.pixel(), y: last.y });
    return true;
  }
  return commonCommand(key, state);
}

export const objectTool: Tool = {
  act: (act, state) => {
    if (act.type === 'tap') {
      const other = under(state, act);
      if (other) state.select({ on: 'node', id: other });
      else placeObject(state, act);
      return;
    }
    if (act.type === 'drag') return dragThing(act, state);
    if (act.type === 'press') return false;
  },
  command,
  hint: objectHint,
  actions,
  cursor: 'crosshair',
  empty: () => 'pan',
  join: () => true,
};
