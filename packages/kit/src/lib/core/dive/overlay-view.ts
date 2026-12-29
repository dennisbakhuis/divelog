/** What the map view needs to draw a dive's overlay on the map as it is now. */

import {
  LOCATOR_MAP,
  placeOverlay,
  type LegKind,
  type OldMap,
  type PlacedOverlay,
  type PlaceMap,
} from './overlay.js';
import {
  edgeKey,
  emptySiteMap,
  fitAnnotation,
  legPhases,
  type DiveMapAnnotation,
  type LegPhase,
  type MapEdgeRef,
  type MapPoint,
  type SiteMap,
  type SiteMapOut,
} from './sitemap.js';

/** A stretch that is not a whole line of the map; one phase and one kind all along. */
export type RoutePiece = { points: MapPoint[]; phase: LegPhase; kind: LegKind | null };

export type OverlayView = {
  /** `route`, `turn`, `path`, `turn_at` and `pins` as the view takes them. */
  shown: DiveMapAnnotation;
  /** The way in or out per leg of `shown.route`; null leaves that to the turn. */
  phases: LegPhase[] | null;
  pieces: RoutePiece[];
  /** Where the dive turned, when that is not at a station. */
  turnAt: MapPoint | null;
  placed: PlacedOverlay;
};

/**
 * A dive's overlay as the map view draws it. One of before `parts` that still fits its map gives
 * the very fields it has, so it looks as it always did.
 */
export function overlayView(
  map: SiteMap & PlaceMap,
  annotation: DiveMapAnnotation,
  was?: OldMap | null,
): OverlayView {
  const placed = placeOverlay(map, annotation, was);
  const lines = new Set(map.edges.map((e) => edgeKey(e.from, e.to)));
  const stations = new Set(map.nodes.map((n) => n.id));
  const fits =
    !annotation.parts &&
    placed.state === 'as-drawn' &&
    annotation.route.every((leg) => lines.has(edgeKey(leg.from, leg.to))) &&
    (!annotation.turn || stations.has(annotation.turn));
  if (fits)
    return {
      shown: fitAnnotation(map, annotation),
      phases: null,
      pieces: [],
      turnAt: null,
      placed,
    };

  const { turn } = placed;
  const route: MapEdgeRef[] = [];
  const phases: LegPhase[] = [];
  const pieces: RoutePiece[] = [];
  const seen = new Set<string>();
  placed.parts.forEach((part, n) => {
    let piece: RoutePiece | null = null;
    part.legs.forEach((leg, i) => {
      const [a, b] = [part.points[i], part.points[i + 1]];
      const ends = [a, b].map((p) => p.node ?? `${p.x.toFixed(2)},${p.y.toFixed(2)}`);
      const key = edgeKey(ends[0], ends[1]);
      let phase: LegPhase = seen.has(key) ? 'out' : 'in';
      seen.add(key);
      if (turn && turn.part !== null && turn.point !== null)
        phase = n < turn.part || (n === turn.part && i < turn.point) ? 'in' : 'out';
      const kind = leg.kind ?? null;
      if (leg.how === 'follows' && !kind && a.node && b.node && lines.has(key)) {
        route.push({ from: a.node, to: b.node });
        phases.push(phase);
        piece = null;
        return;
      }
      if (!piece || piece.phase !== phase || piece.kind !== kind) {
        piece = { points: [{ x: a.x, y: a.y }], phase, kind };
        pieces.push(piece);
      }
      piece.points.push({ x: b.x, y: b.y });
    });
  });
  const station = turn?.node && stations.has(turn.node) ? turn.node : null;
  const same = legPhases(route, station).every((phase, i) => phase === phases[i]);
  return {
    shown: { ...annotation, route, turn: station, path: [], turn_at: null, pins: placed.pins },
    phases: same ? null : phases,
    pieces,
    turnAt: turn && !station ? { x: turn.x, y: turn.y } : null,
    placed,
  };
}

/** The empty sheet for an overlay without a map: on the locator map, or one whose map is gone. */
export function overlaySheet(annotation: DiveMapAnnotation, siteId: string): SiteMapOut | null {
  const onLocator = annotation.map_id === LOCATOR_MAP;
  if (!annotation.parts?.length && !(onLocator && annotation.pins?.length)) return null;
  return {
    ...emptySiteMap('sitemap', annotation.locator),
    id: annotation.map_id,
    site_id: siteId,
    sort: 0,
    revision: annotation.revision,
    title: onLocator ? 'Drawn where the site is' : '',
    changelog: [],
    updated_at: null,
    from_commons: false,
  };
}
