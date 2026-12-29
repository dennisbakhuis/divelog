/**
 * What a hand does on a drawing: pointer events in, taps, drags and changes of the view out. A
 * small state machine in screen pixels that knows neither the page nor the map.
 */

import type { EmptyDrag } from './act.js';
import type { Point } from './viewport.js';

/** One pointer as it goes down. */
export type Press = Point & {
  id: number;
  kind: 'touch' | 'mouse';
  /** As in `PointerEvent.button`: 0 left, 1 middle, 2 right. */
  button: number;
  shift: boolean;
  /** In the strip at the edge of the screen where Safari goes a page back. */
  edge?: boolean;
};

/** What a drag, a stroke by hand or a box around things tells. */
type Going = {
  phase: 'start' | 'move' | 'end' | 'cancel';
  /** Where the pointer went down, and where it is. */
  from: Press;
  to: Point;
  shift: boolean;
  /** Every place the pointer was since the last step, `to` included. */
  trail: Point[];
};

/** Something the drawing hears of. */
export type Step =
  | { type: 'tap' | 'press' | 'ready'; from: Press }
  | (Going & { type: 'drag' })
  | (Going & { type: 'stroke' | 'box' });

/** The view moves by `dx`, `dy` pixels, then grows and turns around `at`. */
export type ViewChange = { dx: number; dy: number; at: Point; factor: number; degrees: number };

export type GestureHost = {
  /** Whether a drag from here moves something. */
  takes: (press: Press) => boolean;
  empty: () => EmptyDrag;
  /** `false` refuses a `press` or the `start` of a `drag`. */
  step: (step: Step) => boolean | void;
  change: (change: ViewChange) => void;
};

export type Doing = 'nothing' | 'pressed' | 'pan' | 'drag' | 'stroke' | 'box' | 'pinch' | 'spent';

/** How far a press may wander and still be a tap; a finger needs more than a mouse. */
export const SLOP = { touch: 10, mouse: 4 };
/** How long a finger is held still before it draws, or picks several. */
export const HOLD_MS = 350;
/** Two fingers turn the view only after so many degrees, so a pinch stays level. */
export const TWIST = 12;
/** The strip along the left edge of a phone that belongs to Safari's back swipe. */
export const EDGE = 22;

type Pair = { a: number; b: number; twist: number; turning: boolean };

/** The part of a twist that turns the view, given what was twisted before it. */
export function twisted(
  state: { twist: number; turning: boolean },
  by: number,
): { twist: number; turning: boolean; degrees: number } {
  const twist = state.twist + by;
  if (state.turning) return { twist, turning: true, degrees: by };
  if (Math.abs(twist) < TWIST) return { twist, turning: false, degrees: 0 };
  return { twist, turning: true, degrees: twist - Math.sign(twist) * TWIST };
}

/** A machine for one drawing. Feed it every pointer that went down on it, until it is up. */
export function createGesture(host: GestureHost) {
  let doing: Doing = 'nothing';
  let press: Press | null = null;
  /** The finger was held still, and what came of it. */
  let held: 'no' | 'draws' | 'taken' = 'no';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let space = false;
  let pair: Pair | null = null;
  const down = new Map<number, Point>();

  function calm() {
    clearTimeout(timer);
    timer = undefined;
  }

  function change(next: Partial<ViewChange>) {
    host.change({ dx: 0, dy: 0, at: { x: 0, y: 0 }, factor: 1, degrees: 0, ...next });
  }

  function during(phase: 'move' | 'end' | 'cancel', to: Point, shift: boolean, trail = [to]) {
    if (press && (doing === 'drag' || doing === 'stroke' || doing === 'box'))
      host.step({ type: doing, phase, from: press, to, shift, trail });
  }

  function hold() {
    timer = undefined;
    if (!press || doing !== 'pressed') return;
    const from = press;
    // The finger rests on what it is about to drag.
    if (host.takes(from)) return;
    if (host.empty() === 'hold') {
      held = 'draws';
      host.step({ type: 'ready', from });
    } else if (host.step({ type: 'press', from }) !== false) held = 'taken';
  }

  function begin(from: Press, to: Point, shift: boolean) {
    calm();
    if (from.edge) {
      doing = 'spent';
      return;
    }
    const start = (type: 'drag' | 'stroke' | 'box') => {
      doing = type;
      const phase = 'start' as const;
      if (host.step({ type, phase, from, to: from, shift, trail: [from] }) !== false) return true;
      doing = 'pan';
      return false;
    };
    if (held !== 'draws' && host.takes(from) && start('drag')) return;
    if (doing === 'pan') return;
    const empty = host.empty();
    const mouse = from.kind === 'mouse';
    if (held === 'draws' || empty === 'stroke' || (empty === 'hold' && mouse)) start('stroke');
    else if (empty === 'box' || (mouse && from.shift)) start('box');
    else doing = 'pan';
  }

  function pinched(): [Point, Point] | null {
    const a = pair && down.get(pair.a);
    const b = pair && down.get(pair.b);
    return a && b ? [a, b] : null;
  }

  return {
    get doing() {
      return doing;
    },

    down(p: Press) {
      const others = down.size;
      if (p.kind === 'mouse' && others) return;
      down.set(p.id, { x: p.x, y: p.y });
      if (others) {
        calm();
        if (others > 1) return;
        during('cancel', press ?? p, false);
        const [a, b] = [...down.keys()];
        pair = { a, b, twist: 0, turning: false };
        doing = 'pinch';
        return;
      }
      press = p;
      held = 'no';
      doing = 'pressed';
      if (p.button === 1 || (space && p.button === 0)) doing = 'pan';
      else if (p.button !== 0) doing = 'spent';
      else if (p.kind === 'touch') timer = setTimeout(hold, HOLD_MS);
    },

    move(id: number, to: Point, shift = false, trail: Point[] = [to]) {
      const last = down.get(id);
      if (!last) return;
      if (doing === 'pinch') {
        const before = pinched();
        down.set(id, { x: to.x, y: to.y });
        const after = pinched();
        if (!pair || !before || !after || (id !== pair.a && id !== pair.b)) return;
        const middle = ([a, b]: [Point, Point]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        const long = ([a, b]: [Point, Point]) => Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
        const angle = ([a, b]: [Point, Point]) =>
          (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        const from = middle(before);
        const at = middle(after);
        const by = ((angle(after) - angle(before) + 540) % 360) - 180;
        const { degrees, ...twist } = twisted(pair, by);
        Object.assign(pair, twist);
        change({
          dx: at.x - from.x,
          dy: at.y - from.y,
          at,
          factor: long(after) / long(before),
          degrees,
        });
        return;
      }
      if (doing === 'pressed' && press) {
        if (Math.hypot(to.x - press.x, to.y - press.y) < SLOP[press.kind]) return;
        begin(press, to, shift);
      } else if (to.x === last.x && to.y === last.y) return;
      down.set(id, { x: to.x, y: to.y });
      if (doing === 'pan') change({ dx: to.x - last.x, dy: to.y - last.y });
      else during('move', to, shift, trail);
    },

    up(id: number, to: Point, shift = false) {
      if (!down.has(id)) return;
      this.move(id, to, shift);
      calm();
      const { doing: was, from } = { doing, from: press };
      down.delete(id);
      if (was === 'pinch') {
        const left = [...down.keys()];
        if (left.length > 1) pair = { a: left[0], b: left[1], twist: 0, turning: false };
        else {
          pair = null;
          doing = left.length ? 'pan' : 'nothing';
        }
        return;
      }
      during('end', to, shift);
      doing = 'nothing';
      press = null;
      if (was === 'pressed' && from && held !== 'taken') host.step({ type: 'tap', from });
    },

    /** The system took the pointer away. */
    lost(id: number) {
      if (!down.has(id)) return;
      if (doing === 'pinch') {
        down.delete(id);
        if (down.size > 1) return;
        pair = null;
        doing = down.size ? 'spent' : 'nothing';
        return;
      }
      this.cancel();
      down.delete(id);
      if (!down.size) doing = 'nothing';
    },

    /** Stop what is going on and put it back; what the pointer still does counts for nothing. */
    cancel(): boolean {
      const going = doing !== 'nothing' && doing !== 'spent';
      calm();
      if (press) during('cancel', press, false);
      if (going) doing = 'spent';
      press = null;
      return going;
    },

    /** With the space bar down a drag moves the view, in every tool. */
    space(on: boolean) {
      space = on;
    },

    /** Forget everything, without telling. */
    stop() {
      calm();
      down.clear();
      press = null;
      pair = null;
      doing = 'nothing';
    },
  };
}

export type Gesture = ReturnType<typeof createGesture>;
