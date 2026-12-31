/** The one set of listeners of a drawing that is edited: pointer, wheel and trackpad. */

import type { Press } from '#lib/core/map/gesture.js';
import { EDGE, twisted } from '#lib/core/map/gesture.js';
import type { Pointing } from '#lib/core/map/pointing.js';
import type { Point } from '#lib/core/map/viewport.js';
import { inField } from '#lib/core/ui/editor-keys.js';

type Host = {
  pointing: Pointing;
  /** A place on the page in pixels of the drawing. */
  at: (clientX: number, clientY: number) => Point;
  /** Where the mouse is without a button down; null when it left. */
  hover: (at: Point | null) => void;
  pan: (dx: number, dy: number) => void;
  zoom: (at: Point, factor: number, degrees: number) => void;
  /** The space bar is held: a drag pans. */
  space: (on: boolean) => void;
};

/** Safari's own event for two fingers on a trackpad. */
type GestureLike = Event & { scale: number; rotation: number; clientX: number; clientY: number };

/** For so long after a finger was lifted the browser may still send its click. */
const GHOST_MS = 700;
/** Pixels of one line of a wheel that counts in lines. */
const LINE = 16;
/** A notch of a wheel is a hundred pixels; a trackpad pinch only a few. */
const NOTCH = 25;

function kindOf(e: PointerEvent): 'touch' | 'mouse' {
  return e.pointerType === 'mouse' || !e.pointerType ? 'mouse' : 'touch';
}

/** Listen to a drawing until the returned function is called. */
export function listen(svg: SVGSVGElement, host: Host): () => void {
  const { pointing } = host;
  const { gesture } = pointing;
  const off = new AbortController();
  const on = <E extends Event>(
    target: EventTarget,
    type: string,
    run: (e: E) => void,
    options: AddEventListenerOptions = {},
  ) =>
    target.addEventListener(type, run as EventListener, {
      passive: false,
      signal: off.signal,
      ...options,
    });
  const spot = (e: { clientX: number; clientY: number }) => host.at(e.clientX, e.clientY);

  const touches = new Set<number>();
  let last: { kind: 'touch' | 'mouse'; id: number; at: Point } | null = null;
  let ghost = 0;

  on(svg, 'pointerdown', (e: PointerEvent) => {
    const kind = kindOf(e);
    ghost = 0;
    host.hover(null);
    if (kind === 'touch') touches.add(e.pointerId);
    else svg.focus({ preventScroll: true });
    const press: Press = {
      ...spot(e),
      id: e.pointerId,
      kind,
      button: e.button,
      shift: e.shiftKey,
      edge: kind === 'touch' && e.clientX < EDGE,
    };
    last = { kind, id: e.pointerId, at: press };
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {
      // The window hears the pointer as well.
    }
    gesture.down(press);
  });

  on(window, 'pointermove', (e: PointerEvent) => {
    if (gesture.doing === 'nothing') return;
    const here = spot(e);
    if (last?.id === e.pointerId) {
      // The button came up outside the window.
      if (kindOf(e) === 'mouse' && e.buttons === 0) {
        gesture.up(e.pointerId, last.at, e.shiftKey);
        pointing.settle();
        return;
      }
      last.at = here;
    }
    const many = gesture.doing === 'stroke' ? (e.getCoalescedEvents?.() ?? []) : [];
    gesture.move(e.pointerId, here, e.shiftKey, many.length ? many.map(spot) : [here]);
  });

  on(svg, 'pointermove', (e: PointerEvent) => {
    if (kindOf(e) !== 'mouse' || gesture.doing !== 'nothing') return;
    host.hover(spot(e));
    pointing.hover(spot(e), e.shiftKey);
  });
  on(svg, 'pointerleave', () => host.hover(null));

  on(window, 'pointerup', (e: PointerEvent) => {
    if (touches.delete(e.pointerId)) ghost = performance.now() + GHOST_MS;
    gesture.up(e.pointerId, spot(e), e.shiftKey);
    pointing.settle();
  });
  on(window, 'pointercancel', (e: PointerEvent) => {
    touches.delete(e.pointerId);
    gesture.lost(e.pointerId);
    pointing.settle();
  });
  on(window, 'blur', () => {
    gesture.cancel();
    gesture.space(false);
    host.space(false);
    touches.clear();
    gesture.stop();
    pointing.settle();
  });

  // The mouse events a browser makes of a tap: Safari sends them to whatever can be clicked close
  // by, also when that came there because of the tap, and the first of them moves the focus.
  const swallow = (e: MouseEvent) => {
    // A click made by a script has no place and is meant.
    if (performance.now() > ghost || (e.type === 'click' && e.detail === 0)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'click') ghost = 0;
  };
  on(window, 'pointerdown', () => (ghost = 0), { capture: true });
  for (const type of ['mousedown', 'mouseup', 'click'])
    on(window, type, swallow, { capture: true });
  on(svg, 'mousedown', (e: MouseEvent) => e.preventDefault());
  on(svg, 'click', (e: MouseEvent) => e.stopPropagation());
  // Safari would scroll the page or zoom in on it; its back swipe stays.
  on(svg, 'touchmove', (e: Event) => e.cancelable && e.preventDefault());

  on(svg, 'contextmenu', (e: MouseEvent) => {
    e.preventDefault();
    if (last?.kind === 'touch' && (touches.size || performance.now() < ghost)) return;
    host.hover(null);
    pointing.menu(spot(e), e.shiftKey);
  });

  let trackpad = false;
  on(svg, 'wheel', (e: WheelEvent) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? LINE : e.deltaMode === 2 ? svg.clientHeight : 1;
    if (e.ctrlKey || e.metaKey) {
      if (trackpad) return;
      const by = Math.max(-NOTCH, Math.min(NOTCH, e.deltaY * unit));
      host.zoom(spot(e), Math.exp(-by * 0.01), 0);
      return;
    }
    const sideways = e.shiftKey && !e.deltaX;
    host.pan(-(sideways ? e.deltaY : e.deltaX) * unit || 0, sideways ? 0 : -e.deltaY * unit || 0);
  });

  let before = { scale: 1, rotation: 0 };
  let twist = { twist: 0, turning: false };
  on(svg, 'gesturestart', (e: Event) => {
    e.preventDefault();
    trackpad = true;
    before = { scale: 1, rotation: 0 };
    twist = { twist: 0, turning: false };
  });
  on(svg, 'gesturechange', (e: Event) => {
    e.preventDefault();
    const { scale, rotation, clientX, clientY } = e as GestureLike;
    // Two fingers on the screen come as pointers as well.
    if (!touches.size) {
      const { degrees, ...next } = twisted(twist, rotation - before.rotation);
      twist = next;
      host.zoom(host.at(clientX, clientY), scale / before.scale, degrees);
    }
    before = { scale, rotation };
  });
  on(svg, 'gestureend', (e: Event) => {
    e.preventDefault();
    trackpad = false;
  });

  let spaced = false;
  const isSpace = (e: KeyboardEvent) => e.key === ' ' || e.code === 'Space';
  on(window, 'keydown', (e: KeyboardEvent) => {
    if (!isSpace(e) || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as Element | null;
    if (inField(target) || target?.closest?.('button, a, summary, [role="button"]')) return;
    spaced = true;
    gesture.space(true);
    host.space(true);
  });
  on(
    window,
    'keyup',
    (e: KeyboardEvent) => {
      if (!isSpace(e) || !spaced) return;
      spaced = false;
      gesture.space(false);
      host.space(false);
    },
    { capture: true },
  );

  return () => {
    off.abort();
    gesture.stop();
  };
}
