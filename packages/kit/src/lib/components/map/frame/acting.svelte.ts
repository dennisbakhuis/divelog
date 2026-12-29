/** The state of a drawing that is edited: what is under the mouse, and what the hand is doing. */

import type { DiveMapPin, MapPoint, SiteMap } from '#lib/core/dive/sitemap.js';
import type { Act, EmptyDrag, Extra, Hit } from '#lib/core/map/act.js';
import {
  handlesOf,
  hitsAt,
  indexMap,
  nextThing,
  placeOf,
  type Direction,
  type Scene,
  type TextBox,
} from '#lib/core/map/hit.js';
import { NOTHING, createPointing, type Busy } from '#lib/core/map/pointing.js';
import { describeHit } from '#lib/core/map/say.js';
import {
  apply,
  invert,
  pan,
  rotateAt,
  zoomAt,
  type Point,
  type View,
} from '#lib/core/map/viewport.js';
import { listen } from './listen.js';

/** The mouse rests this long before a tag names what it is on. */
const TAG_MS = 150;

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** What `SiteMapView` tells of itself; every member is read again when it is needed. */
export type ActingHost = {
  readonly map: SiteMap;
  /** In drawing order. */
  readonly areas: SiteMap['areas'];
  readonly pins: DiveMapPin[];
  readonly extras: Extra[];
  readonly texts: TextBox[];
  readonly selection: Hit[];
  readonly empty: EmptyDrag;
  readonly join: boolean;
  readonly coarse: boolean;
  readonly onact: ((act: Act) => boolean | void) | undefined;
  readonly label: ((thing: Hit) => string) | undefined;
  /** Metres per pixel, the turn, the matrix, and the part of the map in sight. */
  readonly k: number;
  readonly turn: number;
  readonly view: View;
  readonly visible: Box;
  /** The frame of the drawing: its box, units per pixel, and the empty band beside it. */
  readonly box: Box;
  readonly unit: number;
  readonly band: Point;
  readonly leastZoom: number;
  setView: (next: View) => void;
};

const POINTER_PLUS = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" fill="none" stroke-linecap="round">' +
    ['stroke="#fff" stroke-width="4"', 'stroke="#000" stroke-width="1.5"']
      .map((ink) => `<path ${ink} d="M12 3v18M3 12h18M22 19v7M18.5 22.5h7"/>`)
      .join('') +
    '</svg>',
)}") 12 12, copy`;

export function createActing(host: ActingHost) {
  let busy = $state.raw<Busy>({ type: 'idle' });
  let mouse = $state.raw<Point | null>(null);
  let space = $state(false);
  /** The place the mouse has rested at. */
  let rested = $state.raw<Point | null>(null);

  const index = $derived(indexMap(host.map, host.areas));
  const scene: Scene = $derived({
    index,
    pins: host.pins,
    extras: host.extras,
    texts: host.texts,
  });
  const pointer = $derived<'touch' | 'mouse'>(host.coarse ? 'touch' : 'mouse');
  const handles = $derived(handlesOf(scene, { k: host.k, pointer, selection: host.selection }));

  function toHome(at: Point): Point {
    return {
      x: host.box.minX + (at.x - host.band.x) * host.unit,
      y: host.box.minY + (at.y - host.band.y) * host.unit,
    };
  }
  const toMap = (at: Point): MapPoint => apply(invert(host.view), toHome(at));
  /** A place of the map in pixels from the corner of the drawing. */
  function toScreen(at: MapPoint): Point {
    const p = apply(host.view, at);
    return {
      x: (p.x - host.box.minX) / host.unit + host.band.x,
      y: (p.y - host.box.minY) / host.unit + host.band.y,
    };
  }

  function move(dx: number, dy: number, at?: Point, factor = 1, degrees = 0) {
    let next = pan(host.view, dx * host.unit, dy * host.unit);
    if (at && factor !== 1) next = zoomAt(next, toHome(at), factor, host.leastZoom);
    if (at && degrees) next = rotateAt(next, toHome(at), degrees);
    host.setView(next);
  }

  const pointing = createPointing({
    toMap,
    scene: () => scene,
    view: () => ({ k: host.k, turn: host.turn, visible: host.visible }),
    selection: () => host.selection,
    empty: () => host.empty,
    join: () => host.join,
    act: (act) => host.onact?.(act),
    change: ({ dx, dy, at, factor, degrees }) => move(dx, dy, at, factor, degrees),
    busy: (next) => {
      if (next.type !== busy.type || (next.type !== 'idle' && next.type !== 'pan')) busy = next;
    },
  });

  /** What a click would take now. */
  const light = $derived.by((): Hit | null => {
    if (!mouse || busy.type !== 'idle' || space) return null;
    const { x, y } = toMap(mouse);
    const { k, turn, join, selection } = host;
    return hitsAt(scene, x, y, { k, turn, pointer: 'mouse', join, selection })[0] ?? null;
  });

  const say = (hit: Hit) => host.label?.(hit) ?? describeHit(host.map, host.pins, hit);
  const tag = $derived.by(() => {
    if (!rested || rested !== mouse || !light) return null;
    const text = say(light);
    return text ? { text, ...rested } : null;
  });
  const spoken = $derived.by(() => {
    const { selection } = host;
    if (selection.length > 1) return `${selection.length} selected`;
    return selection.length ? say(selection[0]) : '';
  });

  const cursor = $derived.by(() => {
    if (busy.type === 'pan' || busy.type === 'drag') return 'grabbing';
    if (space) return 'grab';
    if (busy.type === 'stroke' || busy.type === 'box') return 'crosshair';
    if (host.join && light?.on === 'edge') return POINTER_PLUS;
    if (host.join) return 'crosshair';
    if (light && light.on !== 'area') return 'default';
    if (host.empty !== 'pan') return 'crosshair';
    return light ? 'default' : 'grab';
  });

  let resting: ReturnType<typeof setTimeout> | undefined;
  function hover(at: Point | null) {
    clearTimeout(resting);
    mouse = at;
    if (at) resting = setTimeout(() => (rested = at), TAG_MS);
  }

  return {
    get busy() {
      return busy;
    },
    get scene() {
      return scene;
    },
    get handles() {
      return handles;
    },
    get light() {
      return light;
    },
    get tag() {
      return tag;
    },
    get spoken() {
      return spoken;
    },
    get cursor() {
      return cursor;
    },
    toScreen,
    pan: move,

    listen(svg: SVGSVGElement): () => void {
      const stop = listen(svg, {
        pointing,
        at(clientX, clientY) {
          const { left, top } = svg.getBoundingClientRect();
          return { x: clientX - left - svg.clientLeft, y: clientY - top - svg.clientTop };
        },
        hover,
        pan: move,
        zoom: (at, factor, degrees) => move(0, 0, at, factor, degrees),
        space: (on) => (space = on),
      });
      return () => {
        clearTimeout(resting);
        stop();
      };
    },

    /** Stop a drag, stroke or box that is going on, for Escape; false when there was none. */
    cancel(): boolean {
      const going = pointing.gesture.cancel();
      if (going) busy = { type: 'idle' };
      return going;
    },

    /** The next thing in a direction from the selected one, or from the middle of the view. */
    next(direction: Direction): Hit | null {
      const { visible, selection, turn } = host;
      const from = selection.length ? selection[selection.length - 1] : NOTHING;
      const middle = {
        x: (visible.minX + visible.maxX) / 2,
        y: (visible.minY + visible.maxY) / 2,
      };
      return nextThing(scene, placeOf(scene, from) ?? middle, direction, { turn, except: from });
    },
    place: (hit: Hit) => placeOf(scene, hit),
  };
}

export type Acting = ReturnType<typeof createActing>;
