/**
 * Label placement for the drawn site maps: a greedy pass that keeps the most
 * important labels and drops the ones that would collide. Everything here is in
 * screen pixels; the caller decides where the origin is (the drawn map keeps it
 * fixed while the reader pans, and moves the frame and the map controls instead).
 */
import type { Point } from './viewport';

export type LabelBox = { x: number; y: number; w: number; h: number };

/** Where a label sits around its anchor; `centre` is for labels on a line or in an area. */
export type Slot = 'right' | 'left' | 'above' | 'below' | 'centre';

/** Importance, most important first: the order in which labels claim space. */
export const PRIORITY = {
  entry: 0,
  wreck: 0.4,
  feature: 1,
  object: 2,
  measure: 3,
  sublabel: 4,
} as const;

export type LabelCandidate = {
  id: string;
  priority: number;
  /** The spots to try, in order of preference. */
  options: { slot: Slot; box: LabelBox }[];
  /** A label that only shows under another one (a depth under a name) and goes when it goes. */
  parent?: string;
  /** Someone put it where it is: it gets its first spot, whatever is there. */
  fixed?: boolean;
  /** Too important to drop: without a free spot it may lie over symbols, never over a label. */
  must?: boolean;
  /** For a label with a parent: its options, made from the box the parent got. */
  follow?: (parent: LabelBox) => { slot: Slot; box: LabelBox }[];
};

/**
 * Something labels must not cover, such as a symbol; `owner` may touch it (its own label). Not
 * even a label that has to be there may cover a `hard` one, such as the zoom buttons.
 */
export type Obstacle = LabelBox & { owner?: string; hard?: boolean };

/**
 * A line labels should rather not cross, such as the dive route: a spot that crosses one costs its
 * `weight`, and a label takes the cheapest free spot. `owner` is the label that sits on it.
 * Segments of one `line` cost once between them, however often a spot crosses that line.
 */
export type Segment = { a: Point; b: Point; weight: number; owner?: string; line?: string };

export type PlaceOptions = {
  /** The least gap between two labels, in pixels. */
  pad?: number;
  /** The visible frame: a label sits wholly inside it or is dropped. */
  frame?: LabelBox;
  segments?: Segment[];
};

export type PlacedLabel = { id: string; slot: Slot; box: LabelBox };

/** Average advance of a character as a share of the font size, kept on the generous side. */
const CHAR_WIDTH = 0.56;

/** A label's width in pixels, estimated from its length (no DOM measuring, so it also runs in SSR). */
export function textWidth(text: string, size: number): number {
  let units = 0;
  for (const ch of text) {
    if (/[\s.,:;'’|!ilI1()[\]·]/.test(ch)) units += 0.55;
    else if (/[MWmw@%—]/.test(ch)) units += 1.55;
    else if (/[A-Z0-9↓]/.test(ch)) units += 1.15;
    else units += 1;
  }
  return units * CHAR_WIDTH * size;
}

/** The four spots around a symbol of radius `gap`: right, left, above, below. */
export function around(
  at: Point,
  w: number,
  h: number,
  gap: number,
): { slot: Slot; box: LabelBox }[] {
  return [
    { slot: 'right', box: { x: at.x + gap, y: at.y - h / 2, w, h } },
    { slot: 'left', box: { x: at.x - gap - w, y: at.y - h / 2, w, h } },
    { slot: 'above', box: { x: at.x - w / 2, y: at.y - gap - h, w, h } },
    { slot: 'below', box: { x: at.x - w / 2, y: at.y + gap, w, h } },
  ];
}

/**
 * Four more spots over and under a symbol of radius `gap`, along its left or right side: room for
 * a long name beside the edge of the view or another symbol.
 */
export function alongside(
  at: Point,
  w: number,
  h: number,
  gap: number,
): { slot: Slot; box: LabelBox }[] {
  return around(at, w, h, gap)
    .slice(2)
    .flatMap(({ slot, box }) =>
      [at.x - gap, at.x + gap - w].map((x) => ({ slot, box: { ...box, x } })),
    );
}

/** One spot centred on the anchor, as for a label along a line or inside an area. */
export function centred(at: Point, w: number, h: number): { slot: Slot; box: LabelBox }[] {
  return [{ slot: 'centre', box: { x: at.x - w / 2, y: at.y - h / 2, w, h } }];
}

/** The box a `w`×`h` rectangle turned by `degrees` about its centre takes up. */
export function rotatedBounds(at: Point, w: number, h: number, degrees: number): LabelBox {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const bw = w * cos + h * sin;
  const bh = w * sin + h * cos;
  return { x: at.x - bw / 2, y: at.y - bh / 2, w: bw, h: bh };
}

/** A sublabel directly under its parent, aligned the way the parent is. */
export function under(parent: LabelBox, slot: Slot, w: number, h: number): LabelBox {
  const x =
    slot === 'left'
      ? parent.x + parent.w - w
      : slot === 'right'
        ? parent.x
        : parent.x + (parent.w - w) / 2;
  return { x, y: parent.y + parent.h, w, h };
}

export function overlaps(a: LabelBox, b: LabelBox, pad = 0): boolean {
  return (
    a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad
  );
}

export function inside(box: LabelBox, frame: LabelBox): boolean {
  return (
    box.x >= frame.x &&
    box.y >= frame.y &&
    box.x + box.w <= frame.x + frame.w &&
    box.y + box.h <= frame.y + frame.h
  );
}

/** Whether a point lies inside a polygon (even-odd rule); false for fewer than three corners. */
export function withinPolygon(p: Point, polygon: Point[]): boolean {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      within = !within;
  }
  return within;
}

/** Whether the segment from `a` to `b` runs through the box (Liang–Barsky clipping). */
export function crosses(a: Point, b: Point, box: LabelBox): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, a.x - box.x],
    [dx, box.x + box.w - a.x],
    [-dy, a.y - box.y],
    [dy, box.y + box.h - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/** Far more labels than a screen can hold; the least important of a longer list are dropped. */
export const MAX_LABELS = 1500;
/** Labels times segments beyond which crossing lines is no longer weighed: it takes too long. */
export const MAX_CROSSING_CHECKS = 5_000_000;

/**
 * Greedy placement: candidates claim space by priority (ties keep their order). Each takes, of its
 * spots inside the frame that touch neither an obstacle nor a label placed before it, the one that
 * crosses the fewest segments (by weight), the earlier spot on a tie. A candidate with no free spot
 * is dropped, and so is every label that follows it; one that `must` be there takes the spot that
 * hides the fewest symbols.
 */
export function placeLabels(
  candidates: LabelCandidate[],
  obstacles: Obstacle[] = [],
  { pad = 2, frame, segments = [] }: PlaceOptions = {},
): Map<string, PlacedLabel> {
  const order = candidates
    .map((c, i) => ({ c, i }))
    .sort(
      (a, b) =>
        Number(!!b.c.fixed) - Number(!!a.c.fixed) || a.c.priority - b.c.priority || a.i - b.i,
    )
    .map(({ c }) => c)
    .slice(0, MAX_LABELS);
  const placed = new Map<string, PlacedLabel>();
  const taken: PlacedLabel[] = [];
  const weighed = order.length * segments.length <= MAX_CROSSING_CHECKS;
  const lines = (weighed ? segments : []).map((s) => ({
    ...s,
    bounds: {
      x: Math.min(s.a.x, s.b.x),
      y: Math.min(s.a.y, s.b.y),
      w: Math.abs(s.b.x - s.a.x),
      h: Math.abs(s.b.y - s.a.y),
    },
  }));
  const cost = (box: LabelBox, id: string) => {
    let sum = 0;
    const counted = new Set<string>();
    for (const s of lines) {
      if (s.owner === id || (s.line !== undefined && counted.has(s.line))) continue;
      if (!overlaps(box, s.bounds) || !crosses(s.a, s.b, box)) continue;
      sum += s.weight;
      if (s.line !== undefined) counted.add(s.line);
    }
    return sum;
  };
  const open = (box: LabelBox, parent?: string) =>
    (!frame || inside(box, frame)) &&
    !taken.some((t) => t.id !== parent && overlaps(box, t.box, pad));
  const under = (box: LabelBox, id: string, parent?: string) =>
    obstacles.filter(
      (o) =>
        (o.owner === undefined || (o.owner !== id && o.owner !== parent)) && overlaps(box, o, 0),
    );
  const free = (box: LabelBox, id: string, parent?: string) =>
    open(box, parent) && !under(box, id, parent).length;
  for (const c of order) {
    let options = c.options;
    if (c.parent !== undefined) {
      const host = placed.get(c.parent);
      if (!host) continue;
      options = c.follow ? c.follow(host.box) : options;
    }
    let pick: (typeof options)[number] | undefined = c.fixed ? options[0] : undefined;
    let least = Infinity;
    for (const o of c.fixed ? [] : options) {
      if (!free(o.box, c.id, c.parent)) continue;
      const price = lines.length ? cost(o.box, c.id) : 0;
      if (price < least) {
        pick = o;
        least = price;
        if (price === 0) break;
      }
    }
    if (!pick && c.must) {
      for (const o of options) {
        if (!open(o.box, c.parent)) continue;
        const hidden = under(o.box, c.id, c.parent);
        if (hidden.some((h) => h.hard)) continue;
        const price = hidden.length + cost(o.box, c.id) / 100;
        if (price < least) {
          pick = o;
          least = price;
        }
      }
    }
    if (!pick) continue;
    const label = { id: c.id, slot: pick.slot, box: pick.box };
    placed.set(c.id, label);
    taken.push(label);
  }
  return placed;
}
