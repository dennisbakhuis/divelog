/**
 * What a hand does on a drawn map, as both editors hear it from `SiteMapView`. Places are in map
 * metres; nothing here knows the page.
 */

import type { MapPoint } from '../dive/sitemap.js';

/** What lies under the pointer. `extra` is something only an editor draws, such as a route part. */
export type Hit =
  | { on: 'node' | 'pin' | 'area' | 'line'; id: string }
  | { on: 'edge'; from: string; to: string; at: number }
  | { on: 'point' | 'mid'; of: 'line' | 'area' | 'extra'; id: string; index: number }
  | { on: 'text'; of: Hit; part: 'name' | 'depth' | 'length' }
  /** `at` counts along the points: 2.3 is 30 % of the way from point 2 to point 3. */
  | { on: 'extra'; id: string; at?: number }
  | { on: 'nothing' };

type Base = {
  /**
   * Where the pointer is. During a drag of a station, object, mark or point: where that thing goes
   * itself, so it keeps its distance to the finger.
   */
  x: number;
  y: number;
  /**
   * The thing that wins, and what else lies there, nearest first. During a drag `hit` stays the
   * thing that is dragged and `under` is what it could join where it is now, nearest first.
   */
  hit: Hit;
  under: Hit[];
  pointer: 'touch' | 'mouse';
  shift: boolean;
};

/**
 * `press` (a finger held still) and the `start` of a `drag` can be refused by returning `false`
 * from `onact`: the lifted finger is then still a tap, and the drag pans. After `cancel` the
 * drawing is to be as it was before the drag, stroke or box.
 */
export type Act =
  | (Base & { type: 'tap' | 'press' | 'menu' | 'hover' })
  | (Base & { type: 'drag'; phase: 'start' | 'move' | 'end' | 'cancel'; dx: number; dy: number })
  | (Base & { type: 'stroke'; phase: 'move' | 'end' | 'cancel'; points: MapPoint[] })
  | (Base & { type: 'box'; phase: 'move' | 'end' | 'cancel'; to: MapPoint });

/** Something only an editor has: a route part, a shape being drawn, the handle of a group. */
export type Extra = {
  id: string;
  points: MapPoint[];
  closed?: boolean;
  /**
   * Points with a handle; every point when left out. They count while the extra is selected, and
   * always when `drag` is `at-once` or `never`. The view draws them; the lines are the editor's.
   */
  handles?: number[];
  /**
   * Legs with a dot in the middle to pull a bend from: the index of the point before it.
   * None when left out.
   */
  mids?: number[];
  /** How far beside it a tap still counts, in px. */
  reach?: { touch: number; mouse: number };
  /**
   * `selected` when left out. `at-once` moves without selecting it first, by its inside as well
   * when it is closed (a picture being placed); `never` takes taps only (a shape being drawn).
   */
  drag?: 'at-once' | 'selected' | 'never';
  /** A mouse bends a leg by about its middle, without selecting it first. */
  pull?: boolean;
};

/**
 * What a drag on nothing does. `hold`: a mouse draws at once, a finger pans and draws after it was
 * held still. `stroke`: a finger draws at once as well ("By hand").
 */
export type EmptyDrag = 'pan' | 'hold' | 'stroke' | 'box';

/** The view of the drawing, for snippets that draw under or over the stations. */
export type Layer = {
  place: 'under' | 'over';
  /** Map metres to the units of the drawing. */
  at: (point: MapPoint) => MapPoint;
  /** Units of the drawing per screen pixel, so a line can keep its width. */
  k: number;
  /** How far the view is turned, in degrees. */
  turn: number;
};
