/** An editor state without a screen, fed with the acts a drawing would send. */

import { vi, type Mock } from 'vitest';
import {
  addNode,
  emptySiteMap,
  findNode,
  type MapKind,
  type MapPoint,
  type SiteMap,
} from '#lib/core/dive/sitemap.js';
import type { Act, Hit } from '#lib/core/map/act.js';
import type { EditorCommand } from '#lib/core/ui/editor-keys.js';
import { EditorState, type Env } from '../state.svelte.js';
import { toolOf } from '../tools/index.js';

export const ORIGIN = { lat: 52.09, lon: 5.12 };

export function empty(kind: MapKind = 'stickmap'): SiteMap {
  return emptySiteMap(kind, ORIGIN);
}

/** Stations in a line at these places, the depths as given. */
export function cave(places: [number, number, number?][], kind: MapKind = 'stickmap'): SiteMap {
  let map = empty(kind);
  let from: string | null = null;
  for (const [x, y, depth] of places) {
    const added: { map: SiteMap; id: string } = addNode(map, x, y, from);
    map = added.map;
    from = added.id;
    if (depth !== undefined) findNode(map, added.id)!.depth = depth;
  }
  return map;
}

export function editor(
  value: SiteMap,
  options: {
    coarse?: boolean;
    fresh?: boolean;
    pixel?: number;
    stored?: SiteMap;
    shape?: ConstructorParameters<typeof EditorState>[3] extends infer S
      ? S extends { shape?: infer T }
        ? T
        : never
      : never;
  } = {},
) {
  const env: { [K in keyof Env]: Mock<Env[K]> } = {
    coarse: vi.fn(() => options.coarse ?? true),
    pixel: vi.fn(() => options.pixel ?? 0.25),
    focus: vi.fn(),
    type: vi.fn(),
    zoom: vi.fn(),
    show: vi.fn(),
    typing: vi.fn(() => false),
    leave: vi.fn(),
  };
  const changed: Mock = vi.fn();
  const state = new EditorState(value, env, changed, options);
  const base = () => ({
    pointer: (env.coarse() ? 'touch' : 'mouse') as 'touch' | 'mouse',
    shift: false,
    under: [] as Hit[],
  });
  const send = (act: Act) => toolOf(state).act(act, state);
  const tap = (x: number, y: number, hit: Hit = { on: 'nothing' }, shift = false) =>
    send({ ...base(), type: 'tap', x, y, hit, shift });
  const node = (id: string) => findNode(state.map, id)!;
  const tapNode = (id: string) => tap(node(id).x, node(id).y, { on: 'node', id });
  const drag = (hit: Hit, from: MapPoint, to: MapPoint, shift = false) => {
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const of = { ...base(), type: 'drag' as const, hit, shift };
    const took = send({ ...of, phase: 'start', x: from.x, y: from.y, dx: 0, dy: 0 });
    if (took !== false) send({ ...of, phase: 'end', x: to.x, y: to.y, dx, dy });
    return took;
  };
  const stroke = (points: MapPoint[]) =>
    send({ ...base(), type: 'stroke', phase: 'end', ...points[0], hit: { on: 'nothing' }, points });
  const box = (from: MapPoint, to: MapPoint) =>
    send({ ...base(), type: 'box', phase: 'end', ...from, hit: { on: 'nothing' }, to });
  const press = (hit: Hit) => send({ ...base(), type: 'press', x: 0, y: 0, hit });
  const command = (key: EditorCommand) => toolOf(state).command(key, state);
  const action = (label: string) => {
    const found = toolOf(state)
      .actions(state)
      .find((a) => a.label === label);
    if (!found) throw new Error(`No action ${label}`);
    found.run();
  };
  const actions = () =>
    toolOf(state)
      .actions(state)
      .map((a) => a.label);
  const hint = () => {
    const { strong, text } = toolOf(state).hint(state);
    return strong ? `${strong} ${text}` : text;
  };
  return {
    state,
    env,
    changed,
    tap,
    tapNode,
    node,
    drag,
    stroke,
    box,
    press,
    command,
    action,
    actions,
    hint,
  };
}
