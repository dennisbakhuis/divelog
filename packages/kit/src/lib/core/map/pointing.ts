/**
 * The pointer on a map: what the hand does (`gesture.ts`) on what lies there (`hit.ts`) becomes an
 * `Act` in map metres for the editor, and a change of the view for the drawing.
 */

import type { MapPoint } from '../dive/sitemap.js';
import type { Act, EmptyDrag, Hit } from './act.js';
import { createGesture, type Press, type Step, type ViewChange } from './gesture.js';
import { heldAt, hitsAt, joinsAt, middleOfText, placeOf, type Scene } from './hit.js';
import type { Point } from './viewport.js';

export const NOTHING: Hit = { on: 'nothing' };

/** What the drawing shows while a finger or mouse is down. */
export type Busy =
  | { type: 'idle' }
  | { type: 'pan' }
  /** A finger was held still and will draw. */
  | { type: 'ready'; at: MapPoint }
  | {
      type: 'drag';
      held: Hit;
      /** Where the thing was, for things with a place of their own. */
      from: MapPoint | null;
      to: MapPoint;
      joins: Hit[];
      finger: Point;
      pointer: 'touch' | 'mouse';
    }
  | { type: 'stroke'; points: MapPoint[] }
  | { type: 'box'; from: MapPoint; to: MapPoint };

export type PointingHost = {
  toMap: (point: Point) => MapPoint;
  scene: () => Scene;
  /** Metres in one screen pixel, the turn of the view and the part of the map in it. */
  view: () => {
    k: number;
    turn: number;
    visible: { minX: number; minY: number; maxX: number; maxY: number };
  };
  selection: () => Hit[];
  empty: () => EmptyDrag;
  join: () => boolean;
  act: (act: Act) => boolean | void;
  change: (change: ViewChange) => void;
  busy: (busy: Busy) => void;
};

/** Pointing at one drawing; `gesture` takes its pointer events. */
export function createPointing(host: PointingHost) {
  let held: Hit = NOTHING;
  let under: Hit[] = [];
  let start: MapPoint = { x: 0, y: 0 };
  let place: MapPoint | null = null;
  let points: MapPoint[] = [];

  function options(pointer: 'touch' | 'mouse') {
    const { k, turn } = host.view();
    return { k, turn, pointer, join: host.join(), selection: host.selection() };
  }

  /** What an act says of a place: the thing that wins, and the others. */
  function looking(at: Point, pointer: 'touch' | 'mouse', shift: boolean) {
    const { x, y } = host.toMap(at);
    const [hit = NOTHING, ...rest] = hitsAt(host.scene(), x, y, options(pointer));
    return { x, y, hit, under: rest, pointer, shift };
  }

  function taken({ x, y, kind }: Press): Hit | null {
    const at = host.toMap({ x, y });
    const drawing = host.empty() !== 'pan';
    const { visible } = host.view();
    return heldAt(host.scene(), at.x, at.y, { ...options(kind), drawing, visible });
  }

  function drag({ phase, from, to, shift }: Extract<Step, { type: 'drag' }>) {
    const pointer = from.kind;
    if (phase === 'start') {
      held = taken(from) ?? NOTHING;
      start = host.toMap(from);
      place = placeOf(host.scene(), held) ?? middleOfText(host.scene(), held);
    }
    const now = host.toMap(to);
    const [dx, dy] = phase === 'cancel' ? [0, 0] : [now.x - start.x, now.y - start.y];
    const origin = place ?? start;
    const at = { x: origin.x + dx, y: origin.y + dy };
    under = joinsAt(host.scene(), at, held, options(pointer));
    const going = phase === 'start' || phase === 'move';
    if (going)
      host.busy({ type: 'drag', held, from: place, to: at, joins: under, finger: to, pointer });
    const taking = host.act({
      type: 'drag',
      phase,
      dx,
      dy,
      ...at,
      hit: held,
      under,
      pointer,
      shift,
    });
    if (!going) host.busy({ type: 'idle' });
    else if (taking === false && phase === 'start') host.busy({ type: 'pan' });
    return taking;
  }

  function step(what: Step): boolean | void {
    const { from } = what;
    const pointer = from.kind;
    if (!('phase' in what)) {
      if (what.type !== 'ready')
        return host.act({ type: what.type, ...looking(from, pointer, from.shift) });
      host.busy({ type: 'ready', at: host.toMap(from) });
      return;
    }
    if (what.type === 'drag') return drag(what);
    const { phase, to, shift, trail } = what;
    if (phase === 'start') {
      points = [host.toMap(from)];
      start = points[0];
      return;
    }
    const base = { ...looking(from, pointer, shift), ...start };
    if (what.type === 'box') {
      const corner = host.toMap(to);
      if (phase === 'move') host.busy({ type: 'box', from: start, to: corner });
      else host.busy({ type: 'idle' });
      host.act({ type: 'box', phase, ...base, to: corner });
      return;
    }
    if (phase === 'move') points = [...points, ...trail.map(host.toMap)];
    host.busy(phase === 'move' ? { type: 'stroke', points } : { type: 'idle' });
    host.act({ type: 'stroke', phase, ...base, points });
  }

  const gesture = createGesture({
    takes: (press) => taken(press) !== null,
    empty: host.empty,
    step,
    change: (change) => {
      host.busy({ type: 'pan' });
      host.change(change);
    },
  });

  return {
    gesture,
    /** After a pointer went up: nothing is going on any more. */
    settle() {
      if (gesture.doing === 'nothing') host.busy({ type: 'idle' });
    },
    /** A mouse without a button down. */
    hover(at: Point, shift: boolean) {
      host.act({ type: 'hover', ...looking(at, 'mouse', shift) });
    },
    /** A right click; what the button started is off. */
    menu(at: Point, shift: boolean) {
      gesture.cancel();
      host.busy({ type: 'idle' });
      host.act({ type: 'menu', ...looking(at, 'mouse', shift) });
    },
  };
}

export type Pointing = ReturnType<typeof createPointing>;
