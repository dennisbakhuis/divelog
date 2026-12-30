/** Select: tap a thing to see and change it, drag it to move it; several at once too. */

import { isObjectNode, moveNode } from '#lib/core/dive/sitemap.js';
import { splitEdge, thingsInside } from '#lib/core/dive/map-edit.js';
import { hasHit, nextUnder, sameHit } from '#lib/core/map/hit.js';
import type { Act, Hit } from '#lib/core/map/act.js';
import type { EditorCommand } from '#lib/core/ui/editor-keys.js';
import { selectHint } from '../hints.js';
import { thingOf, type EditorState, type Field } from '../state.svelte.js';
import { dragThing, moveSeveral } from './move.js';
import type { Action, Tool } from './types.js';

/** A tap this close to the last one is on the same spot, in pixels. */
const SAME_SPOT = 10;

/** The last tap and what it selected: after an Undo or another change the next tap is a first one. */
const lastTap = new WeakMap<EditorState, { x: number; y: number; selection: readonly Hit[] }>();

/** The field a text on the map is edited in. */
const fieldOfText = { name: 'name', depth: 'depth', length: 'length' } as const;

/** Add a thing to several, or take it away. */
export function toggle(state: EditorState, hit: Hit) {
  const thing = thingOf(hit);
  if (thing.on === 'nothing') return;
  state.several = true;
  state.selection = hasHit(state.selection, thing)
    ? state.selection.filter((h) => !sameHit(h, thing))
    : [...state.selection, thing];
}

function tap(act: Act, state: EditorState) {
  choose(act, state);
  const last = lastTap.get(state);
  if (last) last.selection = state.selection;
}

function choose(act: Act, state: EditorState) {
  if (state.several || act.shift) {
    if (!state.several) state.selection = state.selection.map(thingOf);
    toggle(state, act.hit);
    return;
  }
  if (state.connecting && act.hit.on === 'node') {
    lastTap.delete(state);
    state.connect(act.hit.id);
    return;
  }
  const before = lastTap.get(state);
  lastTap.set(state, { x: act.x, y: act.y, selection: [] });
  const again =
    !!before &&
    before.selection === state.selection &&
    Math.hypot(before.x - act.x, before.y - act.y) <= SAME_SPOT * state.env.pixel() &&
    act.hit.on !== 'point';
  const hit = again ? nextUnder(act, state.selection[0]) : act.hit;
  if (hit.on === 'nothing') {
    state.clearSelection();
    return;
  }
  state.connecting = null;
  state.note = null;
  if (hit.on === 'mid') {
    if (hit.of !== 'extra') state.select({ on: hit.of, id: hit.id });
    return;
  }
  state.select(hit);
  if (hit.on === 'text') state.env.focus(fieldOfText[hit.part]);
}

function box(act: Extract<Act, { type: 'box' }>, state: EditorState) {
  if (act.phase !== 'end') return;
  const { nodes, lines, areas } = thingsInside(state.map, act, act.to);
  const inside = (p: { x: number; y: number }) =>
    p.x >= Math.min(act.x, act.to.x) &&
    p.x <= Math.max(act.x, act.to.x) &&
    p.y >= Math.min(act.y, act.to.y) &&
    p.y <= Math.max(act.y, act.to.y);
  const found: Hit[] = [
    ...nodes.map((id): Hit => ({ on: 'node', id })),
    ...lines.map((id): Hit => ({ on: 'line', id })),
    ...areas.map((id): Hit => ({ on: 'area', id })),
    ...state.map.lines
      .filter((l) => !lines.includes(l.id))
      .flatMap((l) =>
        l.points.flatMap((p, index): Hit[] =>
          inside(p) ? [{ on: 'point', of: 'line', id: l.id, index }] : [],
        ),
      ),
  ];
  state.several = true;
  const kept = state.selection.map(thingOf);
  state.selection = [...kept, ...found.filter((hit) => !hasHit(kept, hit))];
}

export function selectAct(act: Act, state: EditorState): boolean | void {
  if (act.type === 'tap') return tap(act, state);
  if (act.type === 'drag') return dragThing(act, state);
  if (act.type === 'box') return box(act, state);
  if (act.type === 'press') {
    if (act.hit.on === 'nothing') return false;
    if (!state.several) state.selection = [];
    toggle(state, act.hit);
    return true;
  }
  if (act.type === 'menu') {
    const thing = thingOf(act.hit);
    if (thing.on !== 'nothing' && !hasHit(state.selection.map(thingOf), thing))
      state.select(act.hit);
  }
}

/** Move the selection by grid steps with the arrows; false when nothing is selected. */
function nudge(command: Extract<EditorCommand, { type: 'nudge' }>, state: EditorState): boolean {
  if (!state.selection.length) return false;
  const step = (state.grid || 0.1) * (command.large ? 10 : 1);
  const [dx, dy] = [command.dx * step, command.dy * step];
  const node = state.node;
  if (node) state.commit(moveNode(state.map, node.id, node.x + dx, node.y + dy), 'nudge');
  else state.commit(moveSeveral(state, state.map, dx, dy), 'nudge');
  return true;
}

/** The field digits go to: the main number of the selection. */
function numberField(state: EditorState): Field | null {
  if (state.edge) return 'length';
  return state.node || state.line || state.area ? 'depth' : null;
}

/** The keys every tool understands. */
export function commonCommand(command: EditorCommand, state: EditorState): boolean {
  switch (command.type) {
    case 'delete':
      if (!state.draft.length && !state.selection.length) return false;
      state.remove();
      return true;
    case 'duplicate':
      state.duplicate();
      return true;
    case 'select-all':
      state.selectAll();
      return true;
    case 'nudge':
      return nudge(command, state);
    case 'digit': {
      const field = numberField(state);
      if (field) state.env.type(field, command.digit);
      return !!field;
    }
    case 'letter':
      if (command.letter === 'c' && state.station) {
        state.connecting = state.station.id;
        return true;
      }
      if (command.letter === 's' && !state.water) {
        openNumbers(state);
        return true;
      }
      return false;
    case 'escape':
      return back(state);
    default:
      return false;
  }
}

/** One level back; false when there is none, so the frame goes to Select. */
function back(state: EditorState): boolean {
  if (state.panel) state.panel = null;
  else if (state.numbers) state.numbers = null;
  else if (state.endShape()) return true;
  else if (state.byHand) state.byHand = false;
  else if (state.connecting) state.connecting = null;
  else if (state.selection.length || state.several) state.clearSelection();
  else return false;
  return true;
}

export function openNumbers(state: EditorState) {
  if (state.tool !== 'station') state.setTool('station');
  state.numbers = { distance: '', azimuth: '', depth: '', added: 0 };
  if (state.station) state.env.focus('distance');
}

export const details = (state: EditorState): Action => ({
  id: 'details',
  label: 'Details',
  run: () => (state.panel = 'details'),
});

export const remove = (state: EditorState): Action => ({
  id: 'delete',
  label: 'Delete',
  run: () => state.remove(),
});

export const duplicate = (state: EditorState): Action => ({
  id: 'duplicate',
  label: 'Duplicate',
  run: () => state.duplicate(),
});

export const connect = (state: EditorState): Action => ({
  id: 'connect',
  label: 'Connect',
  main: true,
  run: () => (state.connecting = state.connecting ? null : state.station!.id),
});

export const stationHere = (state: EditorState): Action => ({
  id: 'station-here',
  label: 'Station here',
  main: true,
  run: () => {
    const hit = state.thing;
    if (hit.on !== 'edge') return;
    const { map, id } = splitEdge(
      state.map,
      hit,
      hit.at > 0 && hit.at < 1 ? hit.at : 0.5,
      state.newId('n'),
    );
    state.commit(map);
    state.select({ on: 'node', id });
  },
});

export const offer = (state: EditorState): Action | null => {
  const found = state.offer();
  return found && { id: 'offer', label: found.text, main: true, run: () => state.takeOffer() };
};

/** The actions for what is selected. */
export function selectedActions(state: EditorState): Action[] {
  if (state.several) {
    const { nodes } = state.picked;
    const stations =
      state.selection.length === 2 &&
      nodes.length === 2 &&
      !state.map.nodes.some((n) => nodes.includes(n.id) && isObjectNode(n));
    return [
      ...(stations
        ? [{ id: 'connect', label: 'Connect', main: true, run: () => state.connectBoth() } as const]
        : []),
      ...(state.left
        ? [
            {
              id: 'move-picture',
              label: 'Move the picture too',
              main: true,
              run: () => state.movePicture(),
            } as const,
          ]
        : []),
      { ...duplicate(state), off: !state.canDuplicate },
      { ...remove(state), off: !state.selection.length },
    ];
  }
  const hit = state.selection[0];
  if (!hit)
    return [
      {
        id: 'several',
        label: 'Several',
        main: true,
        run: () => (state.several = true),
      },
    ];
  if (hit.on === 'text' && hit.part === 'name')
    return [{ id: 'put-back', label: 'Put it back', main: true, run: () => state.putNameBack() }];
  const node = state.node;
  if (node && isObjectNode(node)) {
    const made = offer(state);
    return made
      ? [made, remove(state), details(state)]
      : [duplicate(state), remove(state), details(state)];
  }
  if (node) return [connect(state), remove(state), details(state)];
  if (state.edge)
    return [
      state.mismatch
        ? {
            id: 'use-length',
            label: 'Use for the whole map',
            main: true,
            run: () => state.useForMap(),
          }
        : stationHere(state),
      remove(state),
      details(state),
    ];
  if (state.point) return [remove(state)];
  if (state.line)
    return [
      ...(state.line.closed
        ? []
        : [
            {
              id: 'go-on',
              label: 'Go on',
              main: true,
              run: () => {
                const id = state.line!.id;
                state.setTool('line');
                state.going = id;
              },
            } as const,
          ]),
      remove(state),
      details(state),
    ];
  return state.area ? [remove(state), details(state)] : [];
}

export const selectTool: Tool = {
  act: selectAct,
  command: commonCommand,
  hint: selectHint,
  actions: selectedActions,
  cursor: 'grab',
  empty: (state) => (state.several ? 'box' : 'pan'),
  join: () => false,
};
