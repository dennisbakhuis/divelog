/** Station, or Point on open water: every tap places one, on a cave joined to the one before. */

import { addNode, findNode, isObjectNode, toggleEdge } from '#lib/core/dive/sitemap.js';
import { splitEdge } from '#lib/core/dive/map-edit.js';
import type { Act } from '#lib/core/map/act.js';
import type { EditorCommand } from '#lib/core/ui/editor-keys.js';
import { stationHint } from '../hints.js';
import { legKey, type EditorState } from '../state.svelte.js';
import { dragThing } from './move.js';
import { under } from './object.js';
import { commonCommand, details, remove } from './select.js';
import type { Action, Tool } from './types.js';

/** How far beside the last point the space bar places the next, in pixels. */
const BESIDE = 30;
/** How far off the sign of an object a tap still means the object, in pixels. */
const ON_OBJECT = 4;

const joinedEnd = (state: EditorState) => !!state.note && 'joined' in state.note;

/** The station the next one is joined to: the ringed one of a cave line. */
function end(state: EditorState): string | null {
  if (state.water || joinedEnd(state)) return null;
  return state.station?.id ?? null;
}

function join(state: EditorState, from: string, to: string) {
  const there = state.map.edges.some(
    (e) => (e.from === from && e.to === to) || (e.from === to && e.to === from),
  );
  if (!there) {
    state.commit(toggleEdge(state.map, from, to));
    state.drew(from, to);
  }
}

/** The line has met an old station: the run ends there. */
function joined(state: EditorState, id: string) {
  state.run = [];
  state.legs = [];
  state.select({ on: 'node', id });
  state.note = { joined: id };
}

function tapStation(state: EditorState, id: string) {
  const from = end(state);
  state.closing = null;
  if (from === id) return;
  if (from && !state.run.includes(id)) {
    join(state, from, id);
    joined(state, id);
    return;
  }
  // The run starts here, or goes on from here as a branch.
  state.closing = from;
  state.note = null;
  state.select({ on: 'node', id });
}

function split(state: EditorState, hit: Extract<Act['hit'], { on: 'edge' }>) {
  const ringed = end(state);
  const { map, id } = splitEdge(state.map, hit, hit.at, state.newId('n'));
  if (!id) return;
  // The ringed station at an end of this very line is joined to it already.
  const from = ringed === hit.from || ringed === hit.to ? null : ringed;
  // One tap is one step for Undo.
  state.commit(from ? toggleEdge(map, from, id) : map);
  if (state.legs.includes(legKey(hit.from, hit.to))) {
    state.drew(hit.from, id);
    state.drew(id, hit.to);
  }
  if (from) {
    state.drew(from, id);
    joined(state, id);
  } else {
    state.run = [id];
    state.select({ on: 'node', id });
    state.note = { split: true };
  }
  state.followWith('station', id);
}

export function place(state: EditorState, at: { x: number; y: number }) {
  const from = end(state);
  const spot = state.snapped(at);
  const { map, id } = addNode(state.map, spot.x, spot.y, from, state.newId('n'));
  state.commit(map);
  if (from) state.drew(from, id);
  state.run = [...state.run, id];
  state.closing = null;
  state.note = null;
  state.select({ on: 'node', id });
  state.followWith('station', id);
}

function tap(act: Act, state: EditorState) {
  const { hit } = act;
  if (state.connecting) {
    if (hit.on === 'node') state.connect(hit.id);
    return;
  }
  if (hit.on === 'node') {
    const node = findNode(state.map, hit.id)!;
    // A spot just beside a wreck is a place of its own.
    if (isObjectNode(node) && !under(state, act, ON_OBJECT)) place(state, act);
    else if (isObjectNode(node) || state.water || state.numbers) state.select(hit);
    else tapStation(state, hit.id);
    return;
  }
  if (hit.on === 'edge') split(state, hit);
  else place(state, act);
}

/** The line is done: the next tap starts another one, at an old station or on an empty spot. */
function endLine(state: EditorState) {
  state.run = [];
  state.clearSelection();
}

function actions(state: EditorState): Action[] {
  if (state.numbers) {
    if (!state.numbers.added) return [];
    return [{ id: 'undo-last', label: 'Undo last', main: true, run: () => state.undo() }];
  }
  if (!state.node) return [];
  if (joinedEnd(state))
    return [
      {
        id: 'branch',
        label: 'Branch here',
        main: true,
        run: () => (state.note = null),
      },
    ];
  const closing = state.closing;
  return [
    ...(closing && state.station && closing !== state.station.id
      ? [
          {
            id: 'close-loop',
            label: 'Close the loop',
            main: true,
            run: () => {
              const to = state.station!.id;
              join(state, closing, to);
              state.closing = null;
              joined(state, to);
            },
          } as const,
        ]
      : []),
    ...(!state.water && !closing && drawing(state)
      ? [{ id: 'end-line', label: 'End line', run: () => endLine(state) } as const]
      : []),
    remove(state),
    details(state),
  ];
}

/** Whether a line is being drawn: a leg of it is there, also when it left an old station. */
function drawing(state: EditorState): boolean {
  const last = state.run.at(-1);
  return !!last && state.map.edges.some((edge) => edge.from === last || edge.to === last);
}

function command(key: EditorCommand, state: EditorState): boolean {
  if (key.type === 'space') {
    const last = state.node;
    if (!last) return false;
    place(state, { x: last.x + BESIDE * state.env.pixel(), y: last.y });
    return true;
  }
  if ((key.type === 'finish' || key.type === 'enter') && state.numbers) return state.shot();
  return commonCommand(key, state);
}

export const stationTool: Tool = {
  act: (act, state) => {
    if (act.type === 'tap') return tap(act, state);
    if (act.type === 'drag') return dragThing(act, state);
    if (act.type === 'press') return false;
  },
  command,
  hint: stationHint,
  actions,
  cursor: 'crosshair',
  empty: () => 'pan',
  join: () => true,
};
