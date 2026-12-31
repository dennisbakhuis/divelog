/** What an editor hands to the frame around it (`Frame`). */

import type { Snippet } from 'svelte';

/** One button beside the hint; the right-click menu shows the same list. */
export interface FrameAction {
  id: string;
  label: string;
  /** A path of 24 × 24; without one the label is the button. */
  icon?: string;
  /** The one word button of the state; the others are icons. */
  main?: boolean;
  off?: boolean;
  /** Pressed, for a button that is a switch. */
  on?: boolean;
  onclick: () => void;
}

/** One message over the drawing, at a time. */
export interface FrameMessage {
  /** Another text or another `id` shows again after the cross. */
  id?: string;
  text: string;
  /** `alert` for what went wrong; a `status` without a button leaves after 6 s. */
  kind: 'alert' | 'status';
  actions?: {
    label: string;
    onclick?: () => void;
    href?: string;
    newTab?: boolean;
    /** Not bright, also as the first button: a choice that is there but not advised. */
    quiet?: boolean;
  }[];
}

/** A sheet from below, or a panel at the right on a wide screen. */
export interface FramePanel {
  title: string;
  content: Snippet;
  /** Buttons in the head of the panel, before its cross. */
  head?: Snippet;
  onclose: () => void;
}

/** One line of Find. The list comes in reading order: Find with no text shows all of it. */
export interface FindItem {
  id: string;
  /** What is shown: the name, or the kind when it has none. */
  name: string;
  /** Kind and depth, in words. */
  about: string;
  /** Other words it is found by, such as Dutch names. */
  words?: string[];
  /** One of many alike, without a name: listed only when it is looked for. */
  nameless?: boolean;
  sign?: Snippet;
}

export interface FrameFind {
  items: FindItem[];
  onpick: (item: FindItem, how: { enter: boolean }) => void;
}

/** What the view buttons and keys ask of the drawing; `SiteMapView` exports these. */
export interface FrameView {
  zoomIn: () => void;
  zoomOut: () => void;
  /** Whole map. */
  fit: () => void;
  /** Turn the view by so many degrees. */
  turnBy: (degrees: number) => void;
  /** Move the view by px. */
  panBy: (dx: number, dy: number) => void;
}
