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
  | { on: 'extra'; id: string; at?: number }
  | { on: 'nothing' };

type Base = {
  x: number;
  y: number;
  /** The thing that wins, and what else lies there, nearest first. */
  hit: Hit;
  under: Hit[];
  pointer: 'touch' | 'mouse';
  shift: boolean;
};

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
  /** Points with a handle; every point when left out. */
  handles?: number[];
  /** Legs with a dot in the middle to pull a bend from: the index of the point before it. */
  mids?: number[];
  /** How far beside it a tap still counts, in px. */
  reach?: { touch: number; mouse: number };
  drag?: 'at-once' | 'selected' | 'never';
};

/** What a drag on nothing does. */
export type EmptyDrag = 'pan' | 'stroke' | 'box';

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
