/** The Mark tool: a note, or what was left, laid and seen. */

import { markLabel } from '#lib/core/dive/marks.js';
import { orderMarks, spotAt } from '#lib/core/dive/overlay-edit.js';
import type { OverlayPoint } from '#lib/core/dive/overlay.js';
import { addPin, isObjectNode, updatePin } from '#lib/core/dive/sitemap.js';
import type { Act } from '#lib/core/map/act.js';
import type { HintState } from '../hints.js';
import type { OverlayState } from '../state.svelte.js';
import { markName, removeChosen, select } from './select.js';
import { distance, hitsOf, reachOf } from './spot.js';
import type { Tool } from './types.js';

/** Where a mark goes: on the station or line of a cave, on an object in open water. */
function anchorFor(state: OverlayState, act: Act): OverlayPoint {
  const map = state.shownMap!;
  const reach = reachOf(state, act.pointer);
  if (state.cave) return spotAt(map, state.snap(act), reach);
  // Only on the sign itself: a name, or the wide edge a finger may miss by, means the spot beside it.
  const hit = [act.hit, ...act.under].find((h) => h.on === 'node');
  const node = hit?.on === 'node' ? map.nodes.find((n) => n.id === hit.id) : undefined;
  if (node && isObjectNode(node) && distance(node, act) <= reach)
    return { x: node.x, y: node.y, on: [node.id] };
  return spotAt(map, state.snap(act), reach, true);
}

/** Marks that are a word of their own, or a choice, are selected to fill them in. */
const FILLED = ['note', 'seen', 'photo', 'careful'];

function placeMark(state: OverlayState, act: Act): void {
  const kind = state.nextMark;
  const anchor = anchorFor(state, act);
  const added = addPin(state.overlay, anchor.x, anchor.y);
  const marked = updatePin(added.annotation, added.id, {
    ...anchor,
    ...(kind === 'note' ? {} : { kind }),
  });
  state.commit(orderMarks(marked, reachOf(state, act.pointer)));
  if (FILLED.includes(kind)) {
    state.select({ type: 'pin', id: added.id });
    if (kind === 'note') state.wantsText++;
  } else {
    state.select(null);
    state.set({ said: { mark: markLabel(kind) } });
  }
}

function hint(state: OverlayState): HintState {
  const { said } = state.flags;
  if (said && typeof said === 'object')
    return { at: 'mark-placed', name: said.mark, typing: false };
  const chosen = state.chosen;
  if (chosen?.type === 'pin') {
    const mark = markName(state, chosen.id);
    const written = state.overlay.pins.some((p) => p.id === chosen.id && p.note.trim());
    if (mark) return { at: 'mark-placed', name: mark.name, typing: !written };
  }
  return { at: 'mark-none', name: state.nextMark === 'note' ? '' : markLabel(state.nextMark) };
}

export const mark: Tool = {
  join: false,
  empty: () => 'pan',
  act(act, state) {
    if (act.type === 'press') return false;
    if (act.type === 'drag') return act.hit.on === 'pin' ? select.act(act, state) : false;
    if (act.type !== 'tap') return;
    const pin = hitsOf(act).find((h) => h.on === 'pin');
    if (pin && pin.on === 'pin') return state.select({ type: 'pin', id: pin.id });
    placeMark(state, act);
  },
  command(command, state) {
    return command.type === 'delete' ? removeChosen(state) : false;
  },
  hint,
  actions(state) {
    return state.chosen ? select.actions(state) : [];
  },
};
