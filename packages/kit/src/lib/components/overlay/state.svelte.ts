/** The overlay being drawn: what is stored, the steps since, the tool and what is selected. */

import { knownMark, type MarkKind } from '#lib/core/dive/marks.js';
import {
  acceptPlaced,
  closeOverlay,
  freePoints,
  openOverlay,
} from '#lib/core/dive/overlay-edit.js';
import {
  LOCATOR_MAP,
  placeOverlay,
  type OldMap,
  type OverlayPart,
  type OverlayPoint,
} from '#lib/core/dive/overlay.js';
import {
  emptyAnnotation,
  type DiveMapAnnotation,
  type MapPoint,
  type SiteMapOut,
} from '#lib/core/dive/sitemap.js';
import { noSteps, record, redoStep, undoStep } from '#lib/core/ui/steps.js';
import { isEmptyAnnotation } from '#lib/core/admin/dive-input.js';

export type ToolName = 'select' | 'route' | 'mark';
export type End = 'start' | 'end';

/** The drawing and, after "Add to the map", the map that goes with it. */
export type Draw = {
  overlay: DiveMapAnnotation;
  map: SiteMapOut | null;
  /** Stations the map got for this drawing, not stored yet. */
  added: string[];
};

/** Where the next tap goes on, kept with every step: Undo gives it back with the drawing. */
type Pen = Pick<Flags, 'resume' | 'lifted'>;
type Step = { map: SiteMapOut; draw: Draw; pen: Pen };

export type Chosen =
  | { type: 'stretch'; part: string; from: number; to: number; leg: number; at: number }
  | { type: 'point'; part: string; index: number }
  | { type: 'turn' }
  | { type: 'pin'; id: string }
  | null;

export type Flags = {
  /** Every tap is a loose point, on a cave map. */
  free: boolean;
  byHand: boolean;
  /** "New part" was pressed: the next tap starts one. */
  lifted: boolean;
  /** Only one tap made this dive, and it can still start there. */
  begun: { part: string; point: number } | null;
  /** The last tap was beside every line of a cave, where a route cannot go. */
  missed: boolean;
  /** The last leg followed a drawn line; the way back to a straight one. */
  followed: { before: DiveMapAnnotation; spot: OverlayPoint; what: string } | null;
  /** The last tap swam back to a point of the route, which may be meant as its end. */
  wentBack: { before: DiveMapAnnotation; place: { part: string; leg: number; at: number } } | null;
  /** Going on from this end of a part. */
  resume: { part: string; end: End } | null;
  wentOn: boolean;
  /** Something was said that no state says: a mark was placed, a part cannot move. */
  said: 'line-part' | 'short-leg' | { mark: string } | null;
};

const NO_FLAGS: Flags = {
  free: false,
  byHand: false,
  lifted: false,
  begun: null,
  missed: false,
  followed: null,
  wentBack: null,
  resume: null,
  wentOn: false,
  said: null,
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class OverlayState {
  map = $state.raw<SiteMapOut | null>(null);
  stored = $state.raw<DiveMapAnnotation | null>(null);
  #opened = $state.raw<DiveMapAnnotation | null>(null);
  /** The dive form already holds a drawing that is not stored. */
  ahead = $state(false);
  draw = $state.raw<Draw | null>(null);
  previewed = $state.raw<DiveMapAnnotation | null>(null);
  steps = $state.raw(noSteps<Step>());
  tool = $state<ToolName>('route');
  chosen = $state.raw<Chosen>(null);
  flags = $state.raw<Flags>(NO_FLAGS);
  /** The tile picked for the next mark. */
  markKind = $state<MarkKind | 'scooter' | 'cylinder'>('note');
  /** Raised when a text field should take the keyboard, within the tap. */
  wantsText = 0;
  /** Metres in one screen pixel, set by the drawing before each act. */
  k = 1;

  /** The map as it is drawn on: with what was added to it. */
  get shownMap(): SiteMapOut | null {
    return this.draw?.map ?? this.map;
  }

  get cave(): boolean {
    return this.shownMap?.kind === 'stickmap';
  }

  get overlay(): DiveMapAnnotation {
    return this.previewed ?? this.draw!.overlay;
  }

  get parts(): OverlayPart[] {
    return this.draw ? (this.overlay.parts ?? []) : [];
  }

  get canUndo(): boolean {
    return this.steps.past.length > 0;
  }

  get canRedo(): boolean {
    return this.steps.future.length > 0;
  }

  /** An empty drawing on a map; on the locator map it says where that lies. */
  #blank(map: SiteMapOut): DiveMapAnnotation {
    const where = map.id === LOCATOR_MAP && map.origin ? { locator: map.origin } : {};
    return { ...emptyAnnotation(map), ...where, parts: [] };
  }

  #open(map: SiteMapOut, stored: DiveMapAnnotation | null, was?: OldMap | null) {
    return stored?.map_id === map.id ? openOverlay(map, stored, was) : this.#blank(map);
  }

  /**
   * Draw on a map. `stored` is what the dive has now, on this map or another; `kept` is a
   * drawing to go on with, such as one kept in the browser.
   */
  load(
    map: SiteMapOut,
    stored: DiveMapAnnotation | null,
    was?: OldMap | null,
    kept?: Draw | null,
  ): void {
    const opened = this.#open(map, stored, was);
    this.map = map;
    this.stored = stored;
    this.#opened = opened;
    this.ahead = false;
    this.draw = kept ?? { overlay: opened, map: null, added: [] };
    this.previewed = null;
    this.steps = noSteps<Step>();
    this.chosen = null;
    this.flags = NO_FLAGS;
    const { overlay } = this.draw;
    const drawn = !!overlay.parts?.some((p) => p.points.length) || !!overlay.pins.length;
    this.tool = drawn ? 'select' : 'route';
  }

  /** No map to draw on. */
  unload(stored: DiveMapAnnotation | null): void {
    this.map = null;
    this.stored = stored;
    this.#opened = null;
    this.draw = null;
    this.previewed = null;
    this.steps = noSteps<Step>();
    this.chosen = null;
    this.flags = NO_FLAGS;
  }

  set(patch: Partial<Flags>): void {
    this.flags = { ...this.flags, ...patch };
  }

  /** One undo step; typing on in one field (`tag`) stays one. */
  commit(overlay: DiveMapAnnotation, tag: string | null = null, rest: Partial<Draw> = {}): void {
    this.previewed = null;
    const draw = this.draw!;
    if (same(overlay, draw.overlay) && !rest.map) return;
    this.steps = record(this.steps, this.#step, tag);
    this.draw = { ...draw, ...rest, overlay };
    this.set({ missed: false, followed: null, wentBack: null, wentOn: false, said: null });
  }

  preview(overlay: DiveMapAnnotation | null): void {
    this.previewed = overlay;
  }

  undo(): void {
    const back = this.draw ? undoStep(this.steps, this.#step) : null;
    if (!back) return;
    this.#restore(back);
  }

  redo(): void {
    const again = this.draw ? redoStep(this.steps, this.#step) : null;
    if (!again) return;
    this.#restore(again);
  }

  get #step(): Step {
    const { resume, lifted } = this.flags;
    return { map: this.map!, draw: this.draw!, pen: { resume, lifted } };
  }

  #restore({ steps, value }: { steps: ReturnType<typeof noSteps<Step>>; value: Step }): void {
    const { lifted } = value.pen;
    const resume = this.tool === 'route' ? (value.pen.resume ?? this.flags.resume) : null;
    const there = value.draw.overlay.parts?.some((p) => p.id === resume?.part);
    this.steps = steps;
    this.map = value.map;
    this.draw = value.draw;
    this.previewed = null;
    this.chosen = null;
    this.flags = {
      ...NO_FLAGS,
      free: this.flags.free,
      lifted,
      resume: there && !lifted ? resume : null,
    };
  }

  /** Go on with what was drawn elsewhere, as one step: Undo gives back what was drawn here. */
  takeOver(map: SiteMapOut, theirs: DiveMapAnnotation | null, was?: OldMap | null): void {
    const mine = this.#step;
    this.load(map, theirs, was);
    this.steps = record(noSteps<Step>(), mine);
  }

  /** The drawing is right as it shows, so it is to be saved without another change. */
  accept(): void {
    const { overlay } = this.draw!;
    const map = this.shownMap!;
    if (placeOverlay(map, overlay).state === 'look')
      this.draw = { ...this.draw!, overlay: acceptPlaced(map, overlay) };
    this.#opened = null;
  }

  /** Put on a map that was drawn anew: to be saved, also when it needs no correction there. */
  place(overlay: DiveMapAnnotation): void {
    this.commit(overlay);
    this.#opened = null;
  }

  /** The map of `sent` was stored, its overlay was not: the next try has no map to save. */
  mapKept(sent: Draw, map: SiteMapOut): void {
    const draw = this.draw;
    if (!draw?.map) return;
    this.draw = {
      overlay: { ...draw.overlay, revision: map.revision },
      map: draw.map === sent.map ? map : { ...draw.map, revision: map.revision },
      added: draw.added.filter((id) => !sent.added.includes(id)),
    };
  }

  get #changed(): boolean {
    const draw = this.draw;
    return !!draw && (!!draw.map || !same(draw.overlay, this.#opened));
  }

  /** Whether something was changed since it was stored. */
  get dirty(): boolean {
    return this.ahead || this.#changed;
  }

  /** The overlay to store: what was stored when nothing changed, null when nothing is left. */
  get result(): DiveMapAnnotation | null {
    if (!this.draw || !this.#changed) return this.stored;
    const overlay = closeOverlay(this.shownMap!, this.draw.overlay);
    return isEmptyAnnotation(overlay) ? null : overlay;
  }

  /**
   * `sent` was stored as `saved`, after `map` when something was added to it; `failed` says
   * that map was not. What was drawn meanwhile is still to be saved.
   */
  kept(saved: DiveMapAnnotation | null, sent: Draw, map: SiteMapOut | null, failed = false): void {
    this.stored = saved;
    this.ahead = false;
    if (!map && !failed) {
      this.#opened = sent.overlay;
      return;
    }
    const on = map ?? this.map!;
    this.map = on;
    this.steps = noSteps<Step>();
    const stored = saved ? openOverlay(on, saved) : this.#blank(on);
    const untouched = this.draw === sent;
    const current = failed ? freePoints(this.draw!.overlay, sent.added) : this.draw!.overlay;
    this.#opened = stored;
    this.draw = {
      overlay: untouched ? stored : { ...current, revision: on.revision },
      map: null,
      added: [],
    };
    this.chosen = null;
  }

  select(chosen: Chosen): void {
    this.chosen = chosen;
    this.set({ said: null });
  }

  use(tool: ToolName): void {
    this.tool = tool;
    this.chosen = null;
    this.set({ said: null, resume: null, byHand: false, wentOn: false, missed: false });
  }

  /** The kind the next mark gets: after one that was left comes the one that was picked up. */
  get nextMark(): MarkKind {
    const tile = this.markKind;
    if (tile !== 'scooter' && tile !== 'cylinder') return tile;
    const kinds = this.draw?.overlay.pins.map((p) => knownMark(p.kind)) ?? [];
    const left = kinds.filter((k) => k === `${tile}_left`).length;
    const picked = kinds.filter((k) => k === `${tile}_picked_up`).length;
    return left > picked ? `${tile}_picked_up` : `${tile}_left`;
  }

  /** The place of a spot rounded to a grid that is at most four pixels. */
  snap(p: MapPoint): MapPoint {
    const grid = [5, 1, 0.5].find((g) => g <= 4 * this.k) ?? 0.1;
    const round = (v: number) => Math.round(Math.round(v / grid) * grid * 10) / 10;
    return { x: round(p.x), y: round(p.y) };
  }
}
