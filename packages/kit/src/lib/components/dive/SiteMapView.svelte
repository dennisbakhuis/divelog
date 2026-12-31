<script lang="ts">
  import { untrack, type Snippet } from 'svelte';
  import MapGlyph from './MapGlyph.svelte';
  import MarkFlag from './MarkFlag.svelte';
  import { markText } from '#lib/core/dive/marks.js';
  import {
    arrowPath,
    arrowsAlong,
    arrowShift,
    flagPlate,
    LEG_WITH_LENGTH,
  } from '#lib/core/dive/signs.js';
  import { objectLabel } from '#lib/core/dive/objects.js';
  import EditLayer from '#lib/components/map/frame/EditLayer.svelte';
  import Loupe from '#lib/components/map/frame/Loupe.svelte';
  import { createActing } from '#lib/components/map/frame/acting.svelte.js';
  import type { Act, EmptyDrag, Extra, Hit, Layer } from '#lib/core/map/act.js';
  import type { TextBox } from '#lib/core/map/hit.js';
  import RoutePieces from './RoutePieces.svelte';
  import type { RoutePiece } from '#lib/core/dive/overlay-view.js';
  import {
    depthLabel,
    edgeEndpoints,
    edgeKey,
    edgeLength,
    extentOf,
    isTextNode,
    mapBounds,
    maxDepth,
    orderedAreas,
    lineLength,
    type DiveMapPin,
    type MapArea,
    type MapEdge,
    type MapEdgeRef,
    type LabelPlace,
    type LegPhase,
    legPhases,
    type MapLine,
    type MapNode,
    type MapPoint,
    type SiteMap,
  } from '#lib/core/dive/sitemap.js';
  import {
    IDENTITY,
    apply as applyView,
    angleOf,
    fitView,
    invert,
    isIdentity,
    multiply,
    pan,
    pinch,
    rotateAt,
    toSvgTransform,
    MIN_ZOOM,
    visibleBox,
    zoomAt,
    zoomOf,
    type Point,
    type View,
  } from '#lib/core/map/viewport.js';
  import { screenAngle, underlayCentre, underlayPoint } from '#lib/core/map/trace.js';
  import {
    PRIORITY,
    alongside,
    around,
    centred,
    placeLabels,
    rotatedBounds,
    textWidth,
    under,
    type LabelBox,
    type LabelCandidate,
    type Obstacle,
    type PlacedLabel,
    type Segment,
    withinPolygon,
  } from '#lib/core/map/labels.js';

  type Selection = {
    node?: string;
    edge?: { from: string; to: string };
    area?: string;
    line?: string;
    pin?: string;
  } | null;

  /** A picture under the drawing, placed like `SiteMap['underlay']` (pixels → metres). */
  type TraceImage = {
    href: string;
    scale: number;
    dx: number;
    dy: number;
    rotation: number;
    opacity: number;
    width?: number;
    height?: number;
  };

  /** What a long press landed on. */
  type PressTarget = { kind: 'node' | 'line' | 'area' | 'edge' | 'canvas'; id?: string };

  let {
    map,
    title = 'Site map',
    selection: given = null,
    editable: drawn = false,
    draft = [],
    route = null,
    legs = [],
    legPhase = null,
    pieces = [],
    turnAt = null,
    endAt = null,
    path = [],
    pathTurn = null,
    tracks = [],
    turn = null,
    pins = [],
    onCanvasClick,
    onNodeClick,
    onEdgeClick,
    onAreaClick,
    onLineClick,
    onPinClick,
    onNodeMove,
    onLinePointMove,
    onAreaPointMove,
    onPinMove,
    steady = false,
    opening = null,
    placing = false,
    underlayHref = null,
    showUnderlay = false,
    locator = null,
    alignUnderlay = false,
    underlaySize = null,
    onUnderlayMove,
    onUnderlayRotate,
    onLongPress,
    fill = false,
    zoomControls = true,
    onact,
    extras = [],
    empty = 'pan',
    join = false,
    layers,
    label,
    frame: framed = null,
    readerView: user = $bindable(IDENTITY),
  }: {
    map: SiteMap;
    title?: string;
    /** With `onact` a list of what is selected; the old editors give one thing. */
    selection?: Selection | Hit[];
    editable?: boolean;
    draft?: MapPoint[];
    /** Resolved image URL for `map.underlay.ref`; shown only while editing. */
    underlayHref?: string | null;
    showUnderlay?: boolean;
    /** Edge keys of the legs a dive covered; when set, everything else is dimmed. */
    route?: Set<string> | null;
    /** The legs in swim order, for direction arrows; a leg swum both ways gets two. */
    legs?: MapEdgeRef[];
    /** The way in or out per leg, when the turn station alone does not tell. */
    legPhase?: LegPhase[] | null;
    /** Stretches of the dive that are not a whole line of the map. */
    pieces?: RoutePiece[];
    /** Where the dive turned, when that is not at a station. */
    turnAt?: MapPoint | null;
    /** Where the dive ended, when that is not where it began. */
    endAt?: MapPoint | null;
    /** A free-drawn track (site maps), and the index of the point where the dive turned. */
    path?: MapPoint[];
    pathTurn?: number | null;
    /** More free-drawn tracks drawn under `path`, e.g. every dive logged on the map. */
    tracks?: { path: MapPoint[]; turn: number | null }[];
    turn?: string | null;
    pins?: DiveMapPin[];
    onCanvasClick?: (x: number, y: number) => void;
    onNodeClick?: (id: string, shift: boolean) => void;
    onEdgeClick?: (edge: MapEdge) => void;
    onAreaClick?: (area: MapArea) => void;
    onLineClick?: (line: MapLine) => void;
    onPinClick?: (pin: DiveMapPin) => void;
    onNodeMove?: (id: string, x: number, y: number, done: boolean) => void;
    onLinePointMove?: (id: string, index: number, x: number, y: number, done: boolean) => void;
    onAreaPointMove?: (id: string, index: number, x: number, y: number, done: boolean) => void;
    onPinMove?: (id: string, x: number, y: number, done: boolean) => void;
    /**
     * Keep the scale and the place of the drawing while it changes or the frame gets lower (a
     * keyboard, a strip of fields), instead of fitting it again; for editing.
     */
    steady?: boolean;
    /** A tap is for a new point: names and depths beside a station let it through. */
    placing?: boolean;
    /** With `steady`: the part of the map to open on; "Reset view" shows all of it. */
    opening?: { minX: number; minY: number; maxX: number; maxY: number } | null;
    /** A rendered locator basemap under everything, placed at the map's origin; editing only. */
    locator?: TraceImage | null;
    /** Drags move the underlay instead of panning or editing; a handle turns it. */
    alignUnderlay?: boolean;
    /** Natural size of the underlay image, for the rotation handle. */
    underlaySize?: { w: number; h: number } | null;
    /** The underlay was dragged by `dx`, `dy` metres since the press. */
    onUnderlayMove?: (dx: number, dy: number, done: boolean) => void;
    /** The rotation handle was turned to `rotation` degrees. */
    onUnderlayRotate?: (rotation: number, done: boolean) => void;
    /** A touch or pen held still for half a second, on a thing or the bare canvas. */
    onLongPress?: (target: PressTarget, at: Point, client: { x: number; y: number }) => void;
    /** Fill the parent's height instead of keeping the drawing's aspect ratio. */
    fill?: boolean;
    /** Show the zoom buttons; off when the page offers its own. */
    zoomControls?: boolean;
    /**
     * Everything the pointer does, in map metres, called from within the event, so a field that is
     * focused then opens the keyboard. With it the drawing is one tab stop, moves by wheel and
     * trackpad, never scrolls the page, and shows no buttons of its own; the `on…` callbacks,
     * `draft` and `alignUnderlay` are for editors without it.
     */
    onact?: (act: Act) => boolean | void;
    /** Things only the editor has. They are tapped and dragged; `layers` draws their lines. */
    extras?: Extra[];
    /** What a drag on nothing does. */
    empty?: EmptyDrag;
    /** A placing tool: only stations and lines close by take a tap, texts and areas let it pass. */
    join?: boolean;
    /** Drawn twice, under the stations and over them, in map metres. */
    layers?: Snippet<[Layer]>;
    /** A thing in words, for the tag beside the mouse and read aloud when it is selected. */
    label?: (thing: Hit) => string;
    /** Frame this part of the map, not one chosen from what is drawn: two views then match. */
    frame?: { minX: number; minY: number; maxX: number; maxY: number } | null;
    /** The reader's own pan, zoom and turn; bound by two views that move as one. */
    readerView?: View;
  } = $props();

  const editable = $derived(drawn || !!onact);
  const picked = $derived(Array.isArray(given) ? given : []);
  const selection = $derived(Array.isArray(given) ? onlyOne(given) : given);
  /** Only the old editors make every mark a button; with `onact` the drawing is one stop. */
  const stops = $derived(editable && !onact);

  /** One selected thing, as the drawing marks it. Several are marked by the edit layer. */
  function onlyOne(hits: Hit[]): Selection {
    const [hit] = hits;
    if (hits.length !== 1) return null;
    if (hit.on === 'node') return { node: hit.id };
    if (hit.on === 'pin') return { pin: hit.id };
    if (hit.on === 'edge') return { edge: hit };
    // The depth or the name of a station or a mark: the ring shows whose it is.
    if (hit.on === 'text')
      return hit.of.on === 'node' || hit.of.on === 'pin' ? onlyOne([hit.of]) : null;
    const shape = hit.on === 'point' || hit.on === 'mid' ? hit.of : hit.on;
    if (!('id' in hit)) return null;
    return shape === 'line' ? { line: hit.id } : shape === 'area' ? { area: hit.id } : null;
  }

  /** Lines of the map that the dive went along by scooter or at the surface: drawn as pieces. */
  const ridden = $derived(new Set(pieces.flatMap((piece) => piece.lines ?? [])));
  // An empty set (a free-drawn track, or a dive without legs) dims nothing.
  const routed = $derived(!!route && (route.size > 0 || ridden.size > 0));
  // Fingers get larger hit areas than a mouse.
  let coarse = $state(false);
  $effect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(pointer: coarse)');
    coarse = query.matches;
    const sync = (e: MediaQueryListEvent) => (coarse = e.matches);
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  });

  let clientWidth = $state(0);
  let clientHeight = $state(0);
  let frame = $state<HTMLDivElement>();
  let fullscreen = $state(false);
  let canFullscreen = $state(false);
  const extent = $derived(mapBounds(map, 0));
  /** The picture being traced belongs to what the editor frames. */
  const picture = $derived.by(() => {
    const under = map.underlay;
    if (!editable || !showUnderlay || !under || !underlayHref || !underlaySize) return [];
    const { w, h } = underlaySize;
    return [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: 0, y: h },
      { x: w, y: h },
    ].map((corner) => underlayPoint(under, corner));
  });
  /** Width to height of the frame around a drawing. */
  const frameShape = (w: number, h: number) => Math.min(2.2, Math.max(1.1, w / h));

  /** At the opening a dive takes at least some two fifths of the view. */
  const CLOSE = 1.5;
  /** Coming this much closer is not worth cutting a reef or a shore at the edge of the view. */
  const WHOLE = 1.3;

  /** The frame grown by what the dive has beyond the map; most dives lie within it. */
  function withDive(drawn: { minX: number; minY: number; maxX: number; maxY: number }) {
    const across = drawn.maxX - drawn.minX;
    const down = drawn.maxY - drawn.minY;
    // Metres per pixel on a phone, near enough: a flag and its number have their size in pixels.
    // Not from the size of the frame: turning the phone would then take the zoom away.
    const px = Math.max(across, down * frameShape(across, down)) / 360;
    const grown = { ...drawn };
    const take = (p: MapPoint, side = 6, above = 6) => {
      grown.minX = Math.min(grown.minX, p.x - side * px);
      grown.maxX = Math.max(grown.maxX, p.x + side * px);
      grown.minY = Math.min(grown.minY, p.y - above * px);
      grown.maxY = Math.max(grown.maxY, p.y + 6 * px);
    };
    const beyond = (p: MapPoint) =>
      p.x < drawn.minX || p.x > drawn.maxX || p.y < drawn.minY || p.y > drawn.maxY;
    for (const piece of pieces) for (const p of piece.points) if (beyond(p)) take(p);
    // The drop of a note needs less than a flag, and its words fit beside it.
    for (const pin of pins) take(pin, 30, pin.kind || beyond(pin) ? 50 : 28);
    return grown;
  }
  const fitted = $derived.by(() => {
    if (framed) return framed;
    const drawn = mapBounds(map, Math.max(10, Math.min(30, (extent.maxX - extent.minX) * 0.12)));
    const empty = !map.nodes.length && !map.areas.length && !map.lines.length;
    if (!picture.length) return empty && opening ? opening : acts ? drawn : withDive(drawn);
    const xs = [...picture.map((p) => p.x), ...(empty ? [] : [drawn.minX, drawn.maxX])];
    const ys = [...picture.map((p) => p.y), ...(empty ? [] : [drawn.minY, drawn.maxY])];
    return {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
    };
  });
  // A steady view: its top left corner and metres per pixel, set once per frame width.
  let held = $state.raw<{ minX: number; minY: number; scale: number; width: number } | null>(null);
  const box = $derived(
    steady && held && clientHeight > 0
      ? {
          minX: held.minX,
          minY: held.minY,
          maxX: held.minX + clientWidth * held.scale,
          maxY: held.minY + clientHeight * held.scale,
        }
      : fitted,
  );
  function hold() {
    const w = fitted.maxX - fitted.minX;
    const h = fitted.maxY - fitted.minY;
    const scale = Math.max(w / clientWidth, h / clientHeight);
    held = {
      minX: fitted.minX - (clientWidth * scale - w) / 2,
      minY: fitted.minY - (clientHeight * scale - h) / 2,
      scale,
      width: clientWidth,
    };
  }
  $effect(() => {
    if (!steady || clientWidth <= 0 || clientHeight <= 0) return;
    if (untrack(() => held?.width === clientWidth)) return;
    untrack(() => {
      hold();
      user = opening ? fitView(box, opening, undefined, leastZoom) : IDENTITY;
    });
  });
  /** Where the one selected thing is; the middle of a line or an area. */
  function chosenPlace(): MapPoint | undefined {
    const text = picked.length === 1 && picked[0].on === 'text' ? picked[0].of : null;
    const chosen = text ? onlyOne([text]) : selection;
    const place =
      map.nodes.find((n) => n.id === chosen?.node) ?? pins.find((p) => p.id === chosen?.pin);
    if (place || !chosen) return place;
    const { edge } = chosen;
    const points = edge
      ? map.nodes.filter((n) => n.id === edge.from || n.id === edge.to)
      : (map.areas.find((a) => a.id === chosen.area) ?? map.lines.find((l) => l.id === chosen.line))
          ?.points;
    if (!points?.length) return undefined;
    const { minX, minY, maxX, maxY } = extentOf(points);
    return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }
  // The frame got lower: what is selected stays in sight. With the height back, so is the view.
  let nudged: { from: View; to: View; height: number } | null = null;
  $effect(() => {
    if (!steady || clientHeight <= 0) return;
    untrack(() => {
      // Nearly: the hint under the map may be a line longer than before.
      if (nudged && clientHeight >= nudged.height - 40) {
        if (user === nudged.to) user = nudged.from;
        nudged = null;
      }
      const before = user;
      const height = shownHeight;
      shownHeight = clientHeight;
      const at = chosenPlace();
      if (at && held) show(at);
      if (user !== before && height > clientHeight)
        nudged =
          nudged?.to === before ? { ...nudged, to: user } : { from: before, to: user, height };
    });
  });
  const width = $derived(box.maxX - box.minX);
  const height = $derived(box.maxY - box.minY);
  // Map units per CSS pixel before any zoom: the tighter of the two axes sets the scale.
  const unit = $derived(
    clientWidth > 0
      ? Math.max(width / clientWidth, clientHeight > 0 ? height / clientHeight : 0)
      : width / 800,
  );
  // The drawing is letterboxed into the frame: the empty band on each side, in pixels.
  const letterbox = $derived({
    x: (clientWidth - width / unit) / 2,
    y: (clientHeight - height / unit) / 2,
  });
  /** Where the zoom buttons lie over the opening view, in pixels of the frame. */
  let buttons = $state.raw<(LabelBox & { width: number }) | null>(null);
  /**
   * Where the dive happened, in map units: the route and track of one dive, or else the drawn
   * features without the long shoreline and the depth bands, so a lake opens on its objects
   * rather than on the whole shore. Null frames the whole drawing (the editor, a bare outline).
   */
  const zone = $derived.by(() => {
    if (editable || framed) return null;
    const single = legs.length > 0 || path.length > 1 || pieces.length > 0;
    const points: MapPoint[] = single
      ? [
          ...legs.flatMap((l) => map.nodes.filter((n) => n.id === l.from || n.id === l.to)),
          ...path,
          ...pieces.flatMap((p) => p.points),
          ...pins,
        ]
      : [
          ...map.nodes,
          ...pins,
          ...tracks.flatMap((t) => t.path),
          ...map.lines
            .filter((l) => l.kind !== 'shoreline' && l.kind !== 'depth')
            .flatMap((l) => l.points),
          ...map.areas
            .filter((a) => a.kind === 'wreck' || a.kind === 'other' || a.kind === 'wall')
            .flatMap((a) => a.points),
        ];
    if (!points.length) return null;
    const found = extentOf(points);
    const span = Math.max(extent.maxX - extent.minX, extent.maxY - extent.minY);
    // Never closer than a fifth of the site (or 25 m), so one object still shows its setting. A
    // short dive in a long cave comes closer, or its route would be a dot under its own marks.
    const swum = Math.max(found.maxX - found.minX, found.maxY - found.minY);
    const least = Math.max(25, Math.min(span * 0.2, single ? swum * CLOSE : Infinity));
    const cx = (found.minX + found.maxX) / 2;
    const cy = (found.minY + found.maxY) / 2;
    const half = (size: number, part = 1) => Math.max(least * part, size) / 2 + least * 0.3 * part;
    const w = half(found.maxX - found.minX);
    // The frame is wider than high, so a short dive needs less of the setting above and below.
    const lower = least < span * 0.2 ? 0.5 : 1;
    const h = half(found.maxY - found.minY, lower);
    // Metres per pixel on a phone, near enough, as in `withDive`: a mark is more than its point.
    const px = (2 * Math.max(w, 1.1 * h)) / 300;
    const above = (pin: DiveMapPin) => pin.y - (pin.kind ? 50 : 28) * px;
    return {
      minX: Math.min(cx - w, ...pins.map((pin) => pin.x - 14 * px)),
      minY: Math.min(cy - h, ...pins.map(above)),
      maxX: Math.max(cx + w, ...pins.map((pin) => pin.x + 14 * px)),
      maxY: cy + h,
      dive: single || pins.length ? found : null,
      single,
      points,
    };
  });
  /** The box with the empty bands beside a long, thin drawing: the whole frame. */
  const room = $derived.by(() => {
    const shape = frameShape(width, height);
    const x = Math.max(0, height * shape - width) / 2;
    const y = Math.max(0, width / shape - height) / 2;
    return { minX: box.minX - x, minY: box.minY - y, maxX: box.maxX + x, maxY: box.maxY + y };
  });
  /** A dive too small to read in the drawing's own box gets the whole frame. */
  const roomy = $derived.by(() => {
    if (!zone?.dive || !zone.single) return false;
    const { minX, minY, maxX, maxY } = zone.dive;
    const across = Math.max(maxX - minX, maxY - minY) * fitView(box, zone, 8).a;
    return across < width / 4;
  });
  // The opening view, framing the dive zone; reset returns here.
  const home = $derived.by(() => {
    if (!zone) return IDENTITY;
    const frame = roomy ? room : box;
    const most = roomy ? 20 : 8;
    const near = fitView(frame, zone, most);
    // A dive that goes past the drawing is shown whole, smaller than the drawing alone would be.
    const seen = (x: number, y: number) => {
      const at = { x: near.a * x + near.e, y: near.d * y + near.f };
      return at.x >= frame.minX && at.x <= frame.maxX && at.y >= frame.minY && at.y <= frame.maxY;
    };
    const { dive } = zone;
    const whole = !dive || (seen(dive.minX, dive.minY) && seen(dive.maxX, dive.maxY));
    const fitted = whole ? near : fitView(frame, zone, most, 0);
    // With little to come closer to, a map without a dive is shown whole, in the middle.
    const best = !dive && fitted.a <= WHOLE ? IDENTITY : fitted;
    if (buttons?.width !== clientWidth) return best;
    // A route or a place under the zoom buttons: the view is made beside them.
    const { x, y, w, h } = buttons;
    const under = zone.points.some((point) => {
      const px = (best.a * point.x + best.e - box.minX) / unit + letterbox.x;
      const py = (best.d * point.y + best.f - box.minY) / unit + letterbox.y;
      return px > x - 8 && px < x + w + 8 && py > y - 8 && py < y + h + 8;
    });
    if (!under) return best;
    const low = w > h;
    // The bands beside a long, thin drawing are room as well.
    const full = roomy ? room : corners;
    const beside = {
      ...full,
      minX: low ? full.minX : Math.max(full.minX, box.minX + (x + w + 8 - letterbox.x) * unit),
      maxY: low ? box.minY + (y - 8 - letterbox.y) * unit : full.maxY,
    };
    // In a frame that is hardly higher than the buttons there is no room beside them.
    const left = beside.maxX - beside.minX > width / 3 && beside.maxY - beside.minY > height / 3;
    return left ? fitView(beside, zone, most, 0) : best;
  });
  /** The corners of the whole frame, so with the empty bands beside the drawing. */
  const corners = $derived.by(() => {
    const laid = clientWidth > 0 && clientHeight > 0;
    const x = laid ? letterbox.x * unit : 0;
    const y = laid ? letterbox.y * unit : 0;
    return { minX: box.minX - x, minY: box.minY - y, maxX: box.maxX + x, maxY: box.maxY + y };
  });
  /** The north arrow stands top right, or top left when the opening view has something there. */
  const compassX = $derived.by(() => {
    // On a map that lies on its side the N stands beside the arrow, and needs room too.
    const inset = 24 + 10 * Math.abs(Math.sin(((rotation - map.north) * Math.PI) / 180));
    const right = corners.maxX - inset * unit;
    const left = corners.minX + inset * unit;
    if (!zone || (buttons && buttons.y < 90 && buttons.x < 90)) return right;
    const taken = (x: number) =>
      zone.points.some((point) => {
        const px = (home.a * point.x + home.e - x) / unit;
        const py = (home.d * point.y + home.f - corners.minY) / unit - 34;
        return Math.abs(px) < 26 && Math.abs(py) < 40;
      });
    return taken(right) && !taken(left) ? left : right;
  });
  /** An editor starts small and may need room: it zooms out until some 2 km are in view. */
  const leastZoom = $derived(Math.min(MIN_ZOOM, steady ? width / 2000 : home.a));
  let shownHeight = 0;
  const view = $derived(multiply(user, home));
  function setView(next: View) {
    user = multiply(next, invert(home));
  }
  // Another map, or another dive on it, starts again from its own opening view.
  let homeKey = '';
  $effect(() => {
    const key = `${home.a}|${home.e}|${home.f}`;
    if (key !== homeKey) {
      if (homeKey) user = IDENTITY;
      homeKey = key;
    }
  });
  const zoom = $derived(zoomOf(view));
  const rotation = $derived(angleOf(view));
  const moved = $derived(!isIdentity(user));
  // One CSS pixel in map units, so glyphs and text keep a fixed on-screen size
  // however large the site is and however far in the reader zooms. The drawing is
  // letterboxed into the frame, so the tighter of the two axes sets the scale.
  const k = $derived(unit / zoom);
  const aspect = $derived(frameShape(width, height));
  // Compass and scale bar live in the home frame, outside the zoomed group.
  const hk = $derived(unit);
  const visible = $derived(visibleBox(view, roomy ? room : box));
  const visibleWidth = $derived(Math.min(visible.maxX - visible.minX, visible.maxY - visible.minY));
  /** The grid runs on through the empty bands beside a drawing of another shape than its frame. */
  const gridBox = $derived.by(() => {
    if (!(clientWidth > 0 && clientHeight > 0)) return visible;
    return visibleBox(view, corners);
  });
  const MAX_GRID_LINES = 1000;
  const gridStep = $derived(
    visibleWidth > 3000
      ? 500
      : visibleWidth > 800
        ? 100
        : visibleWidth > 400
          ? 50
          : visibleWidth > 150
            ? 20
            : visibleWidth > 60
              ? 10
              : visibleWidth > 25
                ? 5
                : visibleWidth > 10
                  ? 2
                  : 1,
  );
  const gridLines = $derived.by(() => {
    const longer = Math.max(gridBox.maxX - gridBox.minX, gridBox.maxY - gridBox.minY);
    // A frame far longer than it is wide would take more lines than a page can hold.
    if (!(longer / gridStep <= MAX_GRID_LINES)) return '';
    // Counted, not added up: far from zero a step can be too small to change the number.
    const steps = (min: number, max: number) => {
      const first = Math.ceil(min / gridStep);
      const count = Math.max(0, Math.floor(max / gridStep) - first + 1);
      return Array.from({ length: count }, (_, i) => (first + i) * gridStep);
    };
    const { minX, minY, maxX, maxY } = gridBox;
    return [
      ...steps(minX, maxX).map((x) => `M${x} ${minY}V${maxY}`),
      ...steps(minY, maxY).map((y) => `M${minX} ${y}H${maxX}`),
    ].join('');
  });

  let svg = $state<SVGSVGElement>();
  let content = $state<SVGGElement>();
  let active = $state(false);
  let hint = $state('');
  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  function showHint(text: string) {
    hint = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => (hint = ''), 1400);
  }

  /** A client position in the SVG's own (home frame) coordinates. */
  function toView(clientX: number, clientY: number): Point {
    if (!svg) return { x: 0, y: 0 };
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }

  const typicalLeg = $derived.by(() => {
    const at = new Map(map.nodes.map((n) => [n.id, n]));
    const legs = map.edges
      .map((e) => [at.get(e.from), at.get(e.to)])
      .map(([a, b]) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0))
      .sort((a, b) => a - b);
    return legs.length ? legs[Math.floor(legs.length / 2)] : Infinity;
  });
  /** Stations closer together than their own dots would hide the line, so those get smaller. */
  const dotScale = $derived(Math.min(1, Math.max(0.35, typicalLeg / k / 12)));
  const SMALLER = new Set(['t', 'end', 'jump', 'restriction']);
  function glyph(node: MapNode): number {
    // An object with a size is drawn as large as it is, and never smaller than its sign.
    if (node.size && isObject(node)) return Math.max(k, node.size / SIGN_WIDTH);
    if (selection?.node === node.id) return k;
    if (node.type === 'station') return k * dotScale;
    return SMALLER.has(node.type) ? k * Math.max(0.6, dotScale) : k;
  }

  /** What zooming and turning keep in place: the selected station when in sight, else the middle. */
  function centre(): Point {
    const id = steady ? selection?.node : undefined;
    const chosen = id ? map.nodes.find((n) => n.id === id) : undefined;
    if (chosen) {
      const p = applyView(view, chosen);
      if (p.x > box.minX && p.x < box.maxX && p.y > box.minY && p.y < box.maxY) return p;
    }
    return { x: box.minX + width / 2, y: box.minY + height / 2 };
  }

  export function zoomIn(by?: number) {
    const factor = typeof by === 'number' ? by : 1.5;
    setView(zoomAt(view, centre(), factor, leastZoom));
  }
  export function zoomOut(by?: number) {
    const factor = typeof by === 'number' ? by : 1.5;
    setView(zoomAt(view, centre(), 1 / factor, leastZoom));
  }
  export function rotate(degrees: number) {
    setView(rotateAt(view, centre(), degrees));
  }
  export function resetView() {
    if (steady && clientWidth > 0 && clientHeight > 0) hold();
    user = IDENTITY;
  }

  /** The whole map. */
  export function fit() {
    resetView();
  }
  /** Turn the view, clockwise, around the selected station or the middle. */
  export function turnBy(degrees: number) {
    rotate(degrees);
  }
  /** Look `dx` pixels further to the right and `dy` further down: the drawing goes the other way. */
  export function panBy(dx: number, dy: number) {
    setView(pan(view, -dx * hk, -dy * hk));
  }
  /** The next station, object or mark that way on the screen, for the command `go`; brought in view. */
  export function nextThing(dx: number, dy: number): Hit | null {
    const hit = acting.next({ dx, dy });
    const at = hit && acting.place(hit);
    if (at) show(at);
    return hit;
  }
  /** Let go of a drag, stroke or box that is going on, for Escape; false when there was none. */
  export function cancelDrag(): boolean {
    return acting.cancel();
  }

  /** Pan just far enough that a place of the map is clear of the edges. */
  export function show(at: MapPoint) {
    const p = applyView(view, at);
    const margin = 36 * hk;
    const dx = Math.max(0, box.minX + margin - p.x) - Math.max(0, p.x - (box.maxX - margin));
    // The buttons to zoom lie over the lower edge.
    const low = 72 * hk;
    const dy = Math.max(0, box.minY + margin - p.y) - Math.max(0, p.y - (box.maxY - low));
    if (dx || dy) setView(pan(view, dx, dy));
  }

  /** One pixel of the screen in map units. */
  export function pixel(): number {
    return k;
  }

  /** Zoom by `factor` while the place `at` of the map stays where it is on the screen. */
  export function zoomAbout(at: MapPoint, factor: number): void {
    setView(zoomAt(view, applyView(view, at), factor, leastZoom));
  }

  /** The part of the map in view, in map units. */
  export function visibleBounds() {
    return visible;
  }

  /** Zoom by `factor` with a place of the map staying where it is on the screen. */
  export function zoomAround(at: MapPoint, factor: number) {
    setView(zoomAt(view, applyView(view, at), factor, leastZoom));
  }

  /** Bring a place of the map to the middle, with `span` metres across. */
  export function focusOn(at: MapPoint, span: number) {
    const half = span / 2;
    const next = fitView(box, {
      minX: at.x - half,
      minY: at.y - half,
      maxX: at.x + half,
      maxY: at.y + half,
    });
    // The view stays turned as the diver turned it.
    setView(onact ? rotateAt(next, applyView(next, at), rotation) : next);
  }

  $effect(() => {
    const el = frame;
    if (!el) return;
    canFullscreen =
      typeof el.requestFullscreen === 'function' && document.fullscreenEnabled !== false;
    const sync = () => (fullscreen = document.fullscreenElement === el);
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  });

  function toggleFullscreen() {
    if (!frame) return;
    const request = fullscreen ? document.exitFullscreen() : frame.requestFullscreen();
    request?.catch(() => {});
  }

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

  function onWheel(e: WheelEvent) {
    // A trackpad pinch arrives as a wheel event with ctrlKey set. A plain scroll
    // only zooms once the reader has clicked the map, so the page keeps scrolling.
    const pinching = e.ctrlKey || e.metaKey;
    if (!pinching && !active) {
      showHint(
        isMac
          ? 'Click the map, then scroll or pinch to zoom'
          : 'Click the map, then scroll to zoom',
      );
      return;
    }
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const factor = Math.exp(-delta * (pinching ? 0.01 : 0.002));
    setView(zoomAt(view, toView(e.clientX, e.clientY), factor, leastZoom));
  }

  /** Screen pixels a press may wander and still be a tap; a finger needs more than a mouse. */
  function slopOf(e: PointerEvent): number {
    return e.pointerType === 'touch' ? 10 : 4;
  }

  const pointers: Record<number, Point> = {};
  let panning: { moved: boolean; from: Point; client: Point; slop: number } | null = null;
  let panned = false;
  // A press on a station that only clicks (no `onNodeMove`): it pans like the canvas and
  // counts as a click on the station when it ends without moving.
  let nodeTap: (Drag & { id: string; edge: MapEdge | null }) | null = null;

  function viewDown(e: PointerEvent) {
    // Stop the browser starting a text selection or moving focus on a drag;
    // keyboard users still reach the map with Tab.
    if (e.button === 0) e.preventDefault();
    pointers[e.pointerId] = toView(e.clientX, e.clientY);
    if (Object.keys(pointers).length > 1) {
      nodeTap = null;
      if (panning) panning.moved = true;
      // A second finger means the view, not the picture under the first one.
      if (underlayDrag?.moved) onUnderlayMove?.(underlayDrag.last.x, underlayDrag.last.y, true);
      underlayDrag = null;
    }
    if (
      alignUnderlay &&
      editable &&
      e.button === 0 &&
      Object.keys(pointers).length === 1 &&
      map.underlay
    ) {
      const at = toMap(e);
      underlayDrag = {
        moved: false,
        pointerId: e.pointerId,
        start: { x: e.clientX, y: e.clientY },
        from: at,
        last: { x: 0, y: 0 },
        slop: slopOf(e),
      };
      return;
    }
    if (Object.keys(pointers).length === 1 && (e.button === 0 || e.button === 1)) {
      panning = {
        moved: false,
        from: pointers[e.pointerId],
        client: { x: e.clientX, y: e.clientY },
        slop: slopOf(e),
      };
      panned = false;
    }
  }

  /** Where the pointer was last: a cancelled drag ends there, its own event may say 0,0. */
  let lastMove: PointerEvent | null = null;

  function viewMove(e: PointerEvent) {
    lastMove = e;
    if (press && e.pointerId === press.pointerId) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) pressCancel();
    }
    if (rotating) {
      rotateMove(e);
      return;
    }
    if (underlayDrag) {
      pointers[e.pointerId] = toView(e.clientX, e.clientY);
      underlayMove(e);
      return;
    }
    if (drag) {
      nodeMove(e);
      return;
    }
    if (pointDrag) {
      pointMove(e);
      return;
    }
    if (pinDrag) {
      pinMove(e, false);
      return;
    }
    const previous = pointers[e.pointerId];
    if (!previous) return;
    const next = toView(e.clientX, e.clientY);
    const ids = Object.keys(pointers).map(Number);
    if (ids.length >= 2) {
      const [idA, idB] = ids;
      const before: [Point, Point] = [pointers[idA], pointers[idB]];
      pointers[e.pointerId] = next;
      const after: [Point, Point] = [pointers[idA], pointers[idB]];
      setView(pinch(view, before, after));
      panned = true;
      return;
    }
    pointers[e.pointerId] = next;
    if (!panning) return;
    if (!panning.moved) {
      // Measured from the press, so a slow drag of many tiny steps still pans.
      const far = Math.hypot(e.clientX - panning.client.x, e.clientY - panning.client.y);
      if (far < panning.slop) return;
      capture(e);
      panning.moved = true;
      nodeTap = null;
      panned = true;
      setView(pan(view, next.x - panning.from.x, next.y - panning.from.y));
      return;
    }
    panned = true;
    setView(pan(view, next.x - previous.x, next.y - previous.y));
  }

  function viewUp(e: PointerEvent) {
    if (press && e.pointerId === press.pointerId) pressCancel();
    if (rotating) rotateUp(e);
    const end = e.type === 'pointercancel' && lastMove?.pointerId === e.pointerId ? lastMove : e;
    if (underlayDrag) underlayUp(end);
    if (drag) nodeUp(end);
    if (pointDrag) pointUp(end);
    if (pinDrag) pinMove(end, true);
    const tapped =
      e.type === 'pointerup' &&
      !!panning &&
      !panning.moved &&
      Object.keys(pointers).length === 1 &&
      e.pointerId in pointers;
    if (nodeTap && e.pointerId === nodeTap.pointerId) {
      const current = nodeTap;
      nodeTap = null;
      if (tapped) {
        // The click that follows is the station's, not the canvas's.
        panned = true;
        if (current.edge) onEdgeClick?.(current.edge);
        else onNodeClick?.(current.id, e.shiftKey);
      }
    }
    // Only a deliberate tap hands wheel and touch gestures to the map; a press that
    // scrolled the page or panned the map leaves the page scrolling.
    if (tapped) active = true;
    delete pointers[e.pointerId];
    if (Object.keys(pointers).length === 0) panning = null;
  }

  function viewDoubleClick(e: MouseEvent) {
    if (editable) return;
    e.preventDefault();
    setView(zoomAt(view, toView(e.clientX, e.clientY), 2));
  }

  function viewKey(e: KeyboardEvent) {
    if (e.target !== svg) return;
    const step = 40 * k;
    const handled: Record<string, () => void> = {
      '+': () => zoomIn(),
      '=': () => zoomIn(),
      '-': () => zoomOut(),
      '[': () => rotate(-15),
      ']': () => rotate(15),
      '0': () => resetView(),
      Home: () => resetView(),
      ArrowLeft: () => setView(pan(view, step, 0)),
      ArrowRight: () => setView(pan(view, -step, 0)),
      ArrowUp: () => setView(pan(view, 0, step)),
      ArrowDown: () => setView(pan(view, 0, -step)),
    };
    const action = handled[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  }

  // A click anywhere else hands scrolling back to the page.
  $effect(() => {
    const frame = svg?.parentElement;
    if (!frame) return;
    const outside = (e: PointerEvent) => {
      if (!frame.contains(e.target as Node)) active = false;
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  });

  // Safari reports trackpad rotation and pinch as gesture events.
  type GestureLike = Event & { scale: number; rotation: number; clientX: number; clientY: number };
  $effect(() => {
    const el = svg;
    if (!el || onact) return;
    let last = { scale: 1, rotation: 0 };
    const start = (e: Event) => {
      e.preventDefault();
      last = { scale: 1, rotation: 0 };
    };
    const change = (e: Event) => {
      e.preventDefault();
      const g = e as GestureLike;
      // A touch pinch in Safari also arrives as two pointers, which already zoom.
      if (Object.keys(pointers).length < 2) {
        const at = toView(g.clientX, g.clientY);
        setView(rotateAt(zoomAt(view, at, g.scale / last.scale), at, g.rotation - last.rotation));
      }
      last = { scale: g.scale, rotation: g.rotation };
    };
    el.addEventListener('gesturestart', start);
    el.addEventListener('gesturechange', change);
    return () => {
      el.removeEventListener('gesturestart', start);
      el.removeEventListener('gesturechange', change);
    };
  });
  type Drag = { moved: boolean; pointerId: number; start: Point; slop: number };
  let drag: (Drag & { id: string; edge: MapEdge | null; dx: number; dy: number }) | null = null;
  let pointDrag:
    (Drag & { id: string; index: number; shape: 'line' | 'area'; dx: number; dy: number }) | null =
    null;
  let pinDrag: (Drag & { id: string; dx: number; dy: number }) | null = null;
  let underlayDrag: (Drag & { from: Point; last: Point }) | null = null;
  let rotating: { pointerId: number; centre: Point } | null = null;

  /** A press only becomes a drag after a few screen pixels; a click may jitter, a tap more. */
  function stillAClick(d: Drag, e: PointerEvent): boolean {
    return !d.moved && Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) < d.slop;
  }

  function toMap(e: PointerEvent | MouseEvent): { x: number; y: number } {
    if (!content) return { x: 0, y: 0 };
    const ctm = content.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }

  // A drag starts on the station or vertex and is then followed on the svg, so
  // it does not depend on pointer capture (which Safari does not honour on
  // SVG children). Capture is taken only once the pointer has really moved:
  // it keeps a fast drag alive outside the map, while a plain click keeps
  // its target (a captured pointer would make every click land on the svg).
  function capture(e: PointerEvent) {
    try {
      svg?.setPointerCapture(e.pointerId);
    } catch {
      // Capture is optional.
    }
  }

  /** How far from its centre a finger still picks a station, in pixels. */
  const REACH = 22;

  /** Where stations are closer together than a finger is wide, the nearest one is meant. */
  function nearestNode(e: PointerEvent, pressed: MapNode): MapNode {
    const at = toMap(e);
    let best = pressed;
    let least = Math.hypot(pressed.x - at.x, pressed.y - at.y);
    for (const node of map.nodes) {
      const far = Math.hypot(node.x - at.x, node.y - at.y);
      if (far < least) {
        best = node;
        least = far;
      }
    }
    return best;
  }

  /**
   * The short line a finger meant, though it landed within reach of a station: on the line's
   * middle third and clear of both ends.
   */
  function edgeUnder(e: PointerEvent): MapEdge | null {
    if (!editable || !onEdgeClick) return null;
    const at = toMap(e);
    for (const edge of map.edges) {
      const a = map.nodes.find((n) => n.id === edge.from);
      const b = map.nodes.find((n) => n.id === edge.to);
      if (!a || !b) continue;
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      if (long < 36 * k) continue;
      const along = ((at.x - a.x) * (b.x - a.x) + (at.y - a.y) * (b.y - a.y)) / (long * long);
      const aside = Math.abs((at.x - a.x) * (b.y - a.y) - (at.y - a.y) * (b.x - a.x)) / long;
      if (along > 1 / 3 && along < 2 / 3 && aside < 10 * k) return edge;
    }
    return null;
  }

  function nodeDown(e: PointerEvent, pressed: MapNode) {
    if (!editable || alignUnderlay || !(onNodeMove || onNodeClick)) return;
    const touch = e.pointerType === 'touch';
    const node = touch ? nearestNode(e, pressed) : pressed;
    const press = {
      id: node.id,
      moved: false,
      pointerId: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      slop: slopOf(e),
      edge: touch ? edgeUnder(e) : null,
    };
    // A finger moves only the station it selected before, so a pan that happens to start on a
    // station never changes the map.
    if (!onNodeMove || (touch && selection?.node !== node.id)) {
      nodeTap = press;
      return;
    }
    e.stopPropagation();
    if (e.button === 0) e.preventDefault();
    // Held where it was taken, so it does not jump to the finger.
    const at = toMap(e);
    drag = { ...press, dx: node.x - at.x, dy: node.y - at.y };
  }

  function pinDown(e: PointerEvent, pin: DiveMapPin) {
    panned = false;
    if (!editable || !onPinMove || e.button !== 0) return;
    if (e.pointerType === 'touch' && selection?.pin !== pin.id) return;
    e.stopPropagation();
    e.preventDefault();
    const at = toMap(e);
    pinDrag = {
      id: pin.id,
      moved: false,
      pointerId: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      slop: slopOf(e),
      dx: pin.x - at.x,
      dy: pin.y - at.y,
    };
  }

  /** While stations are being picked, a pin does not cover the one under it. */
  function tapPin(e: MouseEvent, pin: DiveMapPin) {
    const at = toMap(e);
    const near = (n: MapPoint) => Math.hypot(n.x - at.x, n.y - at.y);
    // The number stands above the tip, upright however the map is turned.
    const turned = (-rotation * Math.PI) / 180;
    const head = {
      x: pin.x + 15.5 * k * Math.sin(turned),
      y: pin.y - 15.5 * k * Math.cos(turned),
    };
    const under =
      onNodeClick && selection?.pin !== pin.id
        ? map.nodes
            .filter((n) => near(n) < Math.min(REACH * k, near(head)))
            .sort((a, b) => near(a) - near(b))[0]
        : undefined;
    if (under) onNodeClick?.(under.id, e.shiftKey);
    else onPinClick?.(pin);
  }

  /** Follow a pin, held where it was taken: its tip is what counts, not the finger. */
  function pinMove(e: PointerEvent, done: boolean) {
    if (!pinDrag || e.pointerId !== pinDrag.pointerId) return;
    if (stillAClick(pinDrag, e)) {
      if (done) pinDrag = null;
      return;
    }
    if (!pinDrag.moved) capture(e);
    pinDrag.moved = true;
    const { id, dx, dy } = pinDrag;
    const at = toMap(e);
    onPinMove?.(id, at.x + dx, at.y + dy, done);
    if (!done) return;
    pinDrag = null;
    panned = true;
  }

  function nodeMove(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId || stillAClick(drag, e)) return;
    const { x, y } = toMap(e);
    if (!drag.moved) capture(e);
    drag.moved = true;
    onNodeMove?.(drag.id, x + drag.dx, y + drag.dy, false);
  }

  function nodeUp(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const current = drag;
    drag = null;
    // The click that follows lands wherever the pointer is; it is not a canvas click.
    panned = true;
    if (current.moved) {
      const { x, y } = toMap(e);
      onNodeMove?.(current.id, x + current.dx, y + current.dy, true);
    } else if (current.edge) {
      onEdgeClick?.(current.edge);
    } else {
      onNodeClick?.(current.id, e.shiftKey);
    }
  }

  function pointDown(
    e: PointerEvent,
    shape: MapLine | MapArea,
    index: number,
    kind: 'line' | 'area' = 'line',
  ) {
    if (!editable || alignUnderlay) return;
    e.stopPropagation();
    if (e.button === 0) e.preventDefault();
    const at = toMap(e);
    const held = shape.points[index];
    pointDrag = {
      dx: held.x - at.x,
      dy: held.y - at.y,
      id: shape.id,
      index,
      shape: kind,
      moved: false,
      pointerId: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      slop: slopOf(e),
    };
  }

  function pointMove(e: PointerEvent) {
    if (!pointDrag || e.pointerId !== pointDrag.pointerId || stillAClick(pointDrag, e)) return;
    const { x, y } = toMap(e);
    if (!pointDrag.moved) capture(e);
    pointDrag.moved = true;
    const move = pointDrag.shape === 'area' ? onAreaPointMove : onLinePointMove;
    move?.(pointDrag.id, pointDrag.index, x + pointDrag.dx, y + pointDrag.dy, false);
  }

  function pointUp(e: PointerEvent) {
    if (!pointDrag || e.pointerId !== pointDrag.pointerId) return;
    const current = pointDrag;
    pointDrag = null;
    panned = true;
    if (current.shape === 'area') {
      const area = map.areas.find((a) => a.id === current.id);
      if (current.moved) {
        const { x, y } = toMap(e);
        onAreaPointMove?.(current.id, current.index, x + current.dx, y + current.dy, true);
      } else if (area) {
        onAreaClick?.(area);
      }
      return;
    }
    const line = map.lines.find((l) => l.id === current.id);
    if (current.moved) {
      const { x, y } = toMap(e);
      onLinePointMove?.(current.id, current.index, x + current.dx, y + current.dy, true);
    } else if (line) {
      onLineClick?.(line);
    }
  }

  function underlayMove(e: PointerEvent) {
    if (!underlayDrag || e.pointerId !== underlayDrag.pointerId) return;
    if (stillAClick(underlayDrag, e)) return;
    if (!underlayDrag.moved) capture(e);
    underlayDrag.moved = true;
    const at = toMap(e);
    underlayDrag.last = { x: at.x - underlayDrag.from.x, y: at.y - underlayDrag.from.y };
    onUnderlayMove?.(underlayDrag.last.x, underlayDrag.last.y, false);
  }

  function underlayUp(e: PointerEvent) {
    if (!underlayDrag || e.pointerId !== underlayDrag.pointerId) return;
    const current = underlayDrag;
    underlayDrag = null;
    panned = true;
    if (!current.moved) return;
    const at = toMap(e);
    onUnderlayMove?.(at.x - current.from.x, at.y - current.from.y, true);
  }

  function rotateDown(e: PointerEvent, centre: Point) {
    e.stopPropagation();
    e.preventDefault();
    rotating = { pointerId: e.pointerId, centre };
    capture(e);
  }

  function rotateMove(e: PointerEvent) {
    if (!rotating || e.pointerId !== rotating.pointerId) return;
    onUnderlayRotate?.(screenAngle(rotating.centre, toMap(e)), false);
  }

  function rotateUp(e: PointerEvent) {
    if (!rotating || e.pointerId !== rotating.pointerId) return;
    const current = rotating;
    rotating = null;
    panned = true;
    onUnderlayRotate?.(screenAngle(current.centre, toMap(e)), true);
  }

  // A long press (touch or pen) stands in for a right click: it lands on whatever carries
  // `data-hit`, or on the canvas, and the click that follows it is swallowed.
  let press: {
    pointerId: number;
    x: number;
    y: number;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  /** Where the last finger went down. */
  let touched: { target: Element; x: number; y: number } | null = null;

  /**
   * Safari moves the click of a finger to something clickable close by, though the press landed
   * beside it. The click goes back to where the finger was, or the tap would do nothing.
   */
  function clickWhereTouched(e: MouseEvent) {
    const down = touched;
    touched = null;
    if (!down || e.target === down.target) return;
    e.stopPropagation();
    e.preventDefault();
    const target = down.target.isConnected ? down.target : svg;
    target?.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX: down.x,
        clientY: down.y,
        shiftKey: e.shiftKey,
      }),
    );
  }

  function pressStart(e: PointerEvent) {
    touched =
      editable && e.pointerType === 'touch'
        ? { target: e.target as Element, x: e.clientX, y: e.clientY }
        : null;
    const already = press !== null || Object.keys(pointers).length > 0;
    pressCancel();
    if (already || !editable || !onLongPress || e.pointerType === 'mouse') return;
    const hit = (e.target as Element | null)?.closest?.('[data-hit]') as SVGElement | null;
    const target: PressTarget = hit
      ? { kind: hit.dataset.hit as PressTarget['kind'], id: hit.dataset.id }
      : { kind: 'canvas' };
    const at = toMap(e);
    const client = { x: e.clientX, y: e.clientY };
    press = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        press = null;
        drag = null;
        nodeTap = null;
        pointDrag = null;
        pinDrag = null;
        underlayDrag = null;
        panning = null;
        panned = true;
        onLongPress?.(target, at, client);
      }, 550),
    };
  }

  function pressCancel() {
    if (press) clearTimeout(press.timer);
    press = null;
  }

  function lineLabelAt(line: MapLine): { x: number; y: number; angle: number } {
    const i = Math.floor((line.points.length - 1) / 2);
    const a = line.points[i];
    const b = line.points[Math.min(i + 1, line.points.length - 1)];
    let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    if (angle > 90 || angle < -90) angle += 180;
    return {
      x: (a.x + b.x) / 2 + (line.label_dx ?? 0),
      y: (a.y + b.y) / 2 + (line.label_dy ?? 0),
      angle,
    };
  }

  /** Direction of the line through a station, for drawing its passage width. */
  function passageAngle(node: MapNode): number {
    const edge = map.edges.find((e) => e.from === node.id || e.to === node.id);
    const other = edge ? (edge.from === node.id ? edge.to : edge.from) : null;
    const b = other ? map.nodes.find((n) => n.id === other) : undefined;
    if (!b) return 0;
    return Math.atan2(b.y - node.y, b.x - node.x);
  }

  function canvasClick(e: MouseEvent) {
    if (panned) {
      panned = false;
      return;
    }
    if (!editable || !onCanvasClick) return;
    const { x, y } = toMap(e);
    onCanvasClick(x, y);
  }

  function isSelectedEdge(edge: MapEdge): boolean {
    const s = selection?.edge;
    return (
      !!s &&
      ((s.from === edge.from && s.to === edge.to) || (s.from === edge.to && s.to === edge.from))
    );
  }

  /** The line or area whose points can be dragged. */
  const chosenShape = $derived.by(() => {
    const area = map.areas.find((a) => a.id === selection?.area);
    if (area) return { kind: 'area' as const, shape: area };
    const line = map.lines.find((l) => l.id === selection?.line);
    return line ? { kind: 'line' as const, shape: line } : null;
  });

  const phases = $derived(legPhase ?? legPhases(legs, turn));

  type WayArrow = { key: string; phase: LegPhase; back: boolean; off: number };

  /** The lines of the route with room for arrows beside them, or else the longest one. */
  const arrowed = $derived.by(() => {
    const used = new Set(legs.map((l) => edgeKey(l.from, l.to)));
    const long = map.edges
      .filter((e) => used.has(edgeKey(e.from, e.to)))
      .map((e) => {
        const ends = edgeEndpoints(map, e);
        const metres = ends ? Math.hypot(ends.b.x - ends.a.x, ends.b.y - ends.a.y) : 0;
        return { key: edgeKey(e.from, e.to), metres };
      })
      .sort((a, b) => b.metres - a.metres);
    const roomy = long.filter((e) => e.metres > 20 * k);
    return new Set((roomy.length ? roomy : long.slice(0, 1)).map((e) => e.key));
  });

  /** How the dive used an edge: on the way in, out, or both, and one arrow per way and phase. */
  function travel(edge: MapEdge): {
    in: boolean;
    out: boolean;
    arrows: WayArrow[];
  } {
    const arrows: WayArrow[] = [];
    let goingIn = false;
    let goingOut = false;
    legs.forEach((l, i) => {
      const forward = l.from === edge.from && l.to === edge.to;
      const back = l.from === edge.to && l.to === edge.from;
      if (!forward && !back) return;
      const phase = phases[i];
      if (phase === 'in') goingIn = true;
      else goingOut = true;
      const key = `${phase}-${back ? 'back' : 'fwd'}`;
      if (arrows.some((a) => a.key === key)) return;
      // Beside the line; a second one of the same side goes further out.
      const off = arrows.some((a) => a.back === back) ? 19 : 9;
      arrows.push({ key, phase, back, off });
    });
    return { in: goingIn, out: goingOut, arrows };
  }

  function heading(a: MapPoint, b: MapPoint): number {
    return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  }

  function midpoint(edge: MapEdge): { x: number; y: number; angle: number } | null {
    const ends = edgeEndpoints(map, edge);
    if (!ends) return null;
    const dx = ends.b.x - ends.a.x;
    const dy = ends.b.y - ends.a.y;
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle > 90 || angle < -90) angle += 180;
    return { x: (ends.a.x + ends.b.x) / 2, y: (ends.a.y + ends.b.y) / 2, angle };
  }

  /**
   * A surveyed distance or a note is always worth showing; a drawn length only
   * where the edge is long enough on screen to carry the text, so a traced
   * survey with hundreds of short shots reads as a line, not as numbers.
   */
  // A dive's route reads best with only its own lengths; the toggle adds the rest.
  const focused = $derived(routed && !editable);
  let distanceChoice = $state<boolean | null>(null);
  const showDistances = $derived(distanceChoice ?? !focused);

  function showDistance(edge: MapEdge): boolean {
    if (edge.distance !== null || edge.note) return true;
    const metres = edgeLength(map, edge);
    return metres > `${metres} m`.length * 9 * k;
  }

  function polygon(points: MapPoint[]): string {
    return points.map((p) => `${p.x},${p.y}`).join(' ');
  }

  function centroid(points: MapPoint[]): MapPoint {
    const n = points.length || 1;
    return {
      x: points.reduce((s, p) => s + p.x, 0) / n,
      y: points.reduce((s, p) => s + p.y, 0) / n,
    };
  }

  const scaleBar = $derived(gridStep);
  // A name-only object without a name is nothing to a reader; an editor still shows it.
  const shownNodes = $derived(
    editable ? map.nodes : map.nodes.filter((n) => !isTextNode(n) || n.label),
  );
  // A shape without points has no place for its name.
  const areas = $derived(orderedAreas(map).filter((a) => a.points.length));
  const lines = $derived(map.lines.filter((l) => l.points.length));
  const deepest = $derived(maxDepth(map) ?? 0);
  const underlay = $derived(showUnderlay && underlayHref && map.underlay ? map.underlay : null);

  /**
   * Depth bands in the chart's bathymetric steps: the shallowest in the light band
   * (`surface-2`), the deepest in the abyss, mixed from the zone's own tokens.
   */
  function areaFill(area: MapArea): string | undefined {
    if (area.kind !== 'depth') return undefined;
    const t = deepest > 0 ? Math.min(1, Math.max(0, (area.depth ?? 0) / deepest)) : 0;
    const share = Math.round(t * 100);
    return `color-mix(in oklab, var(--dl-c-abyss) ${share}%, var(--dl-color-surface-2))`;
  }

  // A depth band is drawn contour first, so its opening corner sits on the
  // contour itself — the one spot a nested band is never covered by a deeper one.
  function bandLabelAt(area: MapArea): MapPoint {
    return area.points[0];
  }

  function onRoute(edge: MapEdge): boolean {
    const key = edgeKey(edge.from, edge.to);
    return !!route && (route.has(key) || ridden.has(key));
  }

  /** What an object is, for a screen reader; null for a station or an object without a kind. */
  function kindOf(node: MapNode): string | null {
    return node.type === 'object' && node.object_kind && !isTextNode(node)
      ? objectLabel(node.object_kind)
      : null;
  }

  function nodeOnRoute(id: string): boolean {
    if (!route || !routed) return true;
    for (const key of [...route, ...ridden]) if (key.split('|').includes(id)) return true;
    return false;
  }

  // Label sizes in screen pixels; the SVG text is set at size × k, so it never drops below them.
  const NAME = 14;
  const SOUNDING = 13;
  const NOTE = 12;
  const LEADING = 1.3;
  // What an editor shows for a name-only object that has none yet, so it can be found again.
  const UNNAMED = 'Text';
  // Depths under the names appear once the reader has zoomed in this far past the opening view.
  const SOUNDING_ZOOM = 1.4;
  const soundings = $derived(editable || zoom / zoomOf(home) >= SOUNDING_ZOOM - 1e-6);

  const LAND_TYPES = new Set(['poi', 'entry']);
  const isObject = (node: MapNode) =>
    node.type === 'object' || node.type === 'platform' || node.type === 'wreck';

  /** How wide the sign of an object is, in pixels. */
  const SIGN_WIDTH = 27;

  /** Half the on-screen size of a node's symbol, in pixels. */
  function glyphRadius(node: MapNode, unit: number): number {
    if (node.size && isObject(node)) return Math.max(16, node.size / 2 / unit);
    return isObject(node) ? 16 : 9;
  }

  // The scale and turn of the view, in a key that ignores the pan: panning moves every label alike.
  const shape = $derived(`${view.a}|${view.b}|${view.c}|${view.d}|${k * zoom}`);

  // Least gap between two labels, and between a label and the frame or the controls, in pixels.
  const LABEL_GAP = 3;
  const EDGE_GAP = 4;
  /** Half the room a handle of an editor keeps free of names. */
  const HANDLE_ROOM = 11;
  /** How far the name of a selected thing keeps: outside its ring, else past its handle. */
  const PAST_RING = 21;
  const PAST_HANDLE = 40;

  /**
   * Where an editor may put the name of a thing of radius `r`, which has to stay in sight to be
   * tapped: `below` px of its depth hang under a name above it.
   */
  function clearOf(at: Point, w: number, h: number, r: number, below: number, held: boolean) {
    const near = r + 3;
    const spots = held
      ? [PAST_RING, PAST_HANDLE].flatMap((gap) => around(at, w, h, Math.max(gap, near)))
      : [...around(at, w, h, near), ...alongside(at, w, h, near)];
    return spots.map(({ slot, box }) => ({
      slot,
      box: slot === 'above' ? { ...box, y: box.y - below } : box,
    }));
  }
  // What crossing the dive's own route costs a label, against 1 for any other line.
  const ROUTE_WEIGHT = 8;
  // A drawn route (a path) counts half as much; depth contours, which fill whole slopes, least.
  const LINE_WEIGHT: Partial<Record<MapLine['kind'], number>> = { path: 4, depth: 0.5 };
  // A pan or zoom has settled once no change came for this long; only then do labels re-flow.
  const SETTLE_MS = 120;
  // Other spots for an area's name, nearest first: steps of a quarter of its width and of a line.
  const AREA_SHIFTS: [number, number][] = [-3, -2, -1, 0, 1, 2, 3]
    .flatMap((y) => [-2, -1, 0, 1, 2].map((x): [number, number] => [x, y]))
    .filter(([x, y]) => x !== 0 || y !== 0)
    .sort((p, q) => Math.hypot(p[0], p[1] * 1.5) - Math.hypot(q[0], q[1] * 1.5));

  /**
   * The frame's size and where the view controls sit on it, in pixels from the SVG's top-left
   * corner. Measured once the view settles; null until then, and where nothing is laid out
   * (server rendering, tests without layout).
   */
  let chrome = $state.raw<{ width: number; height: number; controls: LabelBox | null } | null>(
    null,
  );
  let controls = $state<HTMLDivElement>();
  // How far the scale bar sits from the frame's left edge, in pixels: clear of the control column.
  const scaleInset = $derived.by(() => {
    const group = chrome?.controls;
    if (!group) return 14;
    const covered =
      group.x < 104 && group.y + group.h > clientHeight - 40 && group.y < clientHeight;
    return covered ? Math.round(group.x + group.w + 10) : 14;
  });

  /** Where the pan-free label pixels sit on the SVG: the pan plus any letterboxing. */
  function screenOffset(): Point {
    return {
      x: (view.e - box.minX) / hk + letterbox.x,
      y: (view.f - box.minY) / hk + letterbox.y,
    };
  }

  function grow(r: LabelBox, by: number): LabelBox {
    return { x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by };
  }

  function boundsOf(points: Point[]): LabelBox {
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }

  /** The controls, compass and scale bar, in pixels from the SVG's corner, with a margin. */
  function overlays(controlBox: LabelBox | null): LabelBox[] {
    const blocks: LabelBox[] = controlBox ? [controlBox] : [];
    const bottom = clientHeight;
    const turn = ((rotation - map.north) * Math.PI) / 180;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const centre = { x: letterbox.x + (compassX - box.minX) / hk, y: 36 };
    const spin = ([x, y]: [number, number]) => ({
      x: centre.x + x * cos - y * sin,
      y: centre.y + x * sin + y * cos,
    });
    // The needle, its head and the N (about 8 by 12 pixels round its centre).
    const needle: [number, number][] = [
      [0, 12],
      [0, -16],
      [5, -4],
      [-5, -4],
    ];
    const north = spin([0, -24]);
    blocks.push(
      boundsOf([
        ...needle.map(spin),
        { x: north.x - 5, y: north.y - 7 },
        { x: north.x + 5, y: north.y + 7 },
      ]),
    );
    const left = scaleInset;
    const base = bottom - 14;
    if (map.to_scale) {
      const bar = scaleBar / k;
      const text = textWidth(`${scaleBar} m`, 12);
      const from = Math.min(0, (bar - text) / 2);
      const to = Math.max(bar, (bar + text) / 2);
      blocks.push({ x: left + from, y: base - 22, w: to - from, h: 26 });
    } else {
      blocks.push({ x: left, y: base - 13, w: textWidth('not to scale', 12), h: 17 });
    }
    return blocks.map((b) => grow(b, EDGE_GAP));
  }

  function measure() {
    if (!svg || !clientWidth || !clientHeight) {
      chrome = null;
      return;
    }
    const frameRect = svg.getBoundingClientRect();
    const r = controls?.getBoundingClientRect();
    const x0 = frameRect.left + svg.clientLeft;
    const y0 = frameRect.top + svg.clientTop;
    chrome = {
      width: clientWidth,
      height: clientHeight,
      controls: r && r.width ? { x: r.left - x0, y: r.top - y0, w: r.width, h: r.height } : null,
    };
    // Once per width: with the view moved there is a button more, and the opening view stays.
    if (!editable && !moved && chrome.controls && buttons?.width !== clientWidth)
      buttons = { ...chrome.controls, width: clientWidth };
  }

  // Everything that moves the frame, the controls, the compass or the scale bar on screen.
  const chromeKey = $derived(
    [
      view.a,
      view.b,
      view.c,
      view.d,
      view.e,
      view.f,
      clientWidth,
      clientHeight,
      coarse,
      moved,
      fullscreen,
      canFullscreen,
      zoomControls,
    ].join('|'),
  );
  $effect(() => {
    void chromeKey;
    const timer = setTimeout(measure, untrack(() => chrome) ? SETTLE_MS : 0);
    return () => clearTimeout(timer);
  });

  /** Keep a label along a line readable: never upside down on screen. */
  function upright(angle: number): number {
    let a = angle + rotation;
    while (a > 90) a -= 180;
    while (a < -90) a += 180;
    return a - rotation;
  }

  /**
   * The labels, the symbols they keep off and the lines they would rather not cross, in pixels
   * that ignore the pan.
   */
  const labelSet = $derived.by(() => {
    const [a, b, c, d, unit] = shape.split('|').map(Number);
    const screen = (p: MapPoint) => ({
      x: (a * p.x + c * p.y) / unit,
      y: (b * p.x + d * p.y) / unit,
    });
    const turn = (Math.atan2(b, a) * 180) / Math.PI;
    const zoomed = Math.hypot(a, b);
    /** The one spot of a name that was dragged, centred there; null for one that was not. */
    const put = (thing: LabelPlace, from: MapPoint, w: number, h: number) => {
      if (thing.label_dx == null && thing.label_dy == null) return null;
      const x = from.x + (thing.label_dx ?? 0);
      const y = from.y + (thing.label_dy ?? 0);
      return { fixed: true, options: centred(screen({ x, y }), w, h) };
    };
    const candidates: LabelCandidate[] = [];
    const obstacles: Obstacle[] = [];
    const segments: Segment[] = [];
    const lineH = (size: number) => size * LEADING;
    // A line's own label (an edge's length, a drawn line's name) may sit on it.
    const trace = (
      id: string,
      points: MapPoint[],
      weight: number,
      owned: boolean,
      closed = false,
    ) => {
      const ring = closed && points.length > 2 ? [...points, points[0]] : points;
      const owner = owned ? id : undefined;
      for (let i = 1; i < ring.length; i++)
        segments.push({ a: screen(ring[i - 1]), b: screen(ring[i]), weight, owner, line: id });
    };

    // The handles an editor adds are pulled with a finger, so no name lies over them.
    for (const extra of extras)
      if (extra.drag === 'at-once' && extra.points.length === 1) {
        const at = screen(extra.points[0]);
        obstacles.push({
          x: at.x - HANDLE_ROOM,
          y: at.y - HANDLE_ROOM,
          w: 2 * HANDLE_ROOM,
          h: 2 * HANDLE_ROOM,
        });
      }

    map.nodes.forEach((node) => {
      const at = screen(node);
      const r = glyphRadius(node, unit / zoomed);
      const id = `n:${node.id}`;
      if (isTextNode(node)) {
        const words = node.label || (editable ? UNNAMED : '');
        if (!words) return;
        const w = textWidth(words, NAME);
        const h = lineH(NAME);
        const spot = put(node, node, w, h) ?? { fixed: true, options: centred(at, w, h) };
        candidates.push({ id, priority: PRIORITY.object, ...spot });
        obstacles.push({ ...spot.options[0].box, owner: id });
        return;
      }
      // In an editor it is tapped, so not even its own texts may lie on it.
      obstacles.push({
        x: at.x - r,
        y: at.y - r,
        w: 2 * r,
        h: 2 * r,
        owner: acts ? undefined : id,
      });
      // What is being edited is always readable, however crowded the map is.
      const held = picked.length === 1 && picked[0].on === 'node' && picked[0].id === node.id;
      const chosen = held || (stops && selection?.node === node.id);
      const off = chosen ? -10 : routed && !nodeOnRoute(node.id) ? 0.5 : 0;
      const depth = depthLabel(node.depth);
      if (node.label) {
        const priority =
          (node.type === 'entry' || node.type === 'entrance'
            ? PRIORITY.entry
            : isObject(node)
              ? node.object_kind === 'wreck'
                ? PRIORITY.wreck
                : PRIORITY.object
              : PRIORITY.feature) + off;
        const w = textWidth(node.label, NAME);
        // Where to get in and the wreck to see: these names are worth a sign or a dot half hidden.
        const must = !acts && priority - off <= PRIORITY.wreck;
        candidates.push({
          id,
          priority,
          options: acts
            ? clearOf(at, w, lineH(NAME), r, depth ? lineH(SOUNDING) : 0, held)
            : [
                ...around(at, w, lineH(NAME), r + 3),
                ...(must ? alongside(at, w, lineH(NAME), r + 3) : []),
              ],
          must,
          ...put(node, node, w, lineH(NAME)),
        });
        if (depth && (soundings || chosen)) {
          const dw = textWidth(depth, SOUNDING);
          candidates.push({
            id: `d:${node.id}`,
            priority: PRIORITY.sublabel + off,
            parent: id,
            options: [],
            follow: (box) => {
              const slot = layoutSlot(box, at);
              const below = under(box, slot, dw, lineH(SOUNDING));
              const above = { ...below, y: box.y - below.h };
              // Over a name that was dragged to just above its own station.
              return (acts ? [below, above] : [below]).map((spot) => ({ slot, box: spot }));
            },
          });
        }
      } else if (depth) {
        const w = textWidth(depth, SOUNDING);
        candidates.push({
          id,
          priority: PRIORITY.measure + off,
          options: acts
            ? clearOf(at, w, lineH(SOUNDING), r, 0, false)
            : around(at, w, lineH(SOUNDING), r + 3),
          ...put(node, node, w, lineH(SOUNDING)),
        });
      }
    });

    pins.forEach((pin, i) => {
      const at = screen(pin);
      const id = `p:${pin.id}`;
      // A mark has a flag with its sign, wider and higher than the drop of a note.
      const [half, high] = pin.kind ? [13, 31] : [9, 24];
      obstacles.push({ x: at.x - half, y: at.y - high, w: 2 * half, h: high, owner: id });
      // Outside the editors a flag has its number on a corner; a note above it keeps clear of that.
      const plate = pin.kind && !acts ? flagPlate(i + 1) : null;
      if (plate) obstacles.push({ ...plate, x: at.x + plate.x, y: at.y + plate.y, owner: id });
      if (!pin.note) return;
      const head = { x: at.x, y: at.y - (pin.kind ? 19 : 15) };
      const w = textWidth(pin.note, NOTE);
      candidates.push({
        id,
        priority: PRIORITY.feature - 0.5 + i * 1e-3,
        options: around(head, w, lineH(NOTE), pin.kind ? 16 : 12).map(({ slot, box }) => ({
          slot,
          box: plate && slot === 'above' ? { ...box, y: at.y + plate.y - box.h - 2 } : box,
        })),
      });
    });

    for (const area of areas) {
      const text = area.label || depthLabel(area.depth);
      if (!text) continue;
      const size = area.label ? NAME : SOUNDING;
      const at = screen(area.kind === 'depth' ? bandLabelAt(area) : centroid(area.points));
      const w = textWidth(text, size);
      const h = lineH(size);
      const anchor = area.kind === 'depth' ? { x: at.x, y: at.y - h / 2 } : at;
      // A name may slide off a line that runs through the middle, as long as it stays in its area.
      const outline = area.kind === 'depth' ? [] : area.points.map(screen);
      const spots = [
        anchor,
        ...AREA_SHIFTS.map(([x, y]) => ({
          x: anchor.x + (x * w) / 4,
          y: anchor.y + y * (h + LABEL_GAP),
        })).filter((p) => withinPolygon(p, outline)),
      ];
      candidates.push({
        id: `a:${area.id}`,
        priority: area.label ? PRIORITY.feature + 0.2 : PRIORITY.measure,
        options: spots.flatMap((p) => centred(p, w, h)),
        ...put(area, area.kind === 'depth' ? bandLabelAt(area) : centroid(area.points), w, h),
      });
    }

    for (const line of lines) {
      const text = lineText(line);
      if (!text) continue;
      const size = line.label ? NAME - 1 : SOUNDING;
      const mid = lineLabelAt(line);
      const angle = upright(mid.angle) + turn;
      const box = rotatedBounds(screen(mid), textWidth(text, size), lineH(size), angle);
      candidates.push({
        id: `l:${line.id}`,
        priority: line.label ? PRIORITY.feature + 0.2 : PRIORITY.measure,
        options: [{ slot: 'centre', box }],
        fixed: line.label_dx != null || line.label_dy != null,
      });
    }

    if (map.to_scale) {
      for (const edge of map.edges) {
        if (!(showDistances || (focused && onRoute(edge))) || !showDistance(edge)) continue;
        const mid = midpoint(edge);
        if (!mid) continue;
        // On a short leg of the dive the arrows say more than the length, unless it is asked for.
        const room = distanceChoice || acts || !routed || !onRoute(edge);
        if (!room && edgeLength(map, edge) < LEG_WITH_LENGTH * k) continue;
        const text = distanceText(edge);
        const angle = upright(mid.angle) + turn;
        const box = rotatedBounds(screen(mid), textWidth(text, SOUNDING), lineH(SOUNDING), angle);
        candidates.push({
          id: `e:${edge.from}|${edge.to}`,
          // In an editor the lengths are the first to go: names and depths tell stations apart.
          priority: acts ? PRIORITY.sublabel + 1 : PRIORITY.measure + (onRoute(edge) ? -0.5 : 0.25),
          options: [{ slot: 'centre', box }],
        });
      }
    }

    // The dive's own route weighs most; other survey lines, tracks and drawn lines a little.
    for (const edge of map.edges) {
      const ends = edgeEndpoints(map, edge);
      if (!ends) continue;
      const weight = routed && onRoute(edge) ? ROUTE_WEIGHT : 1;
      trace(`e:${edge.from}|${edge.to}`, [ends.a, ends.b], weight, true);
    }
    if (path.length > 1) trace('path', path, ROUTE_WEIGHT, false);
    pieces.forEach((p, i) => trace(`p:${i}`, p.points, ROUTE_WEIGHT, false));
    tracks.forEach((t, i) => trace(`t:${i}`, t.path, 1, false));
    for (const line of map.lines)
      trace(`l:${line.id}`, line.points, LINE_WEIGHT[line.kind] ?? 1, true, line.closed);
    return { candidates, obstacles, segments };
  });

  /** Where each label goes, or no entry for a label that would collide with a more important one. */
  const layout = $derived.by((): Map<string, PlacedLabel> => {
    const { candidates, obstacles, segments } = labelSet;
    const seen = chrome;
    if (!seen) return placeLabels(candidates, obstacles, { pad: LABEL_GAP, segments });
    // Read without tracking: a pan alone moves every label alike, and only re-runs once it settles.
    const at = untrack(screenOffset);
    const shift = (r: LabelBox): LabelBox => ({ x: r.x - at.x, y: r.y - at.y, w: r.w, h: r.h });
    return placeLabels(
      candidates,
      [...obstacles, ...overlays(seen.controls).map((o) => ({ ...shift(o), hard: true }))],
      {
        pad: LABEL_GAP,
        segments,
        frame: shift({
          x: EDGE_GAP,
          y: EDGE_GAP,
          w: seen.width - 2 * EDGE_GAP,
          h: seen.height - 2 * EDGE_GAP,
        }),
      },
    );
  });

  /** Which side of its anchor a placed box ended up on. */
  function layoutSlot(box: { x: number; y: number; w: number; h: number }, at: Point) {
    if (box.x >= at.x) return 'right' as const;
    if (box.x + box.w <= at.x) return 'left' as const;
    return box.y + box.h <= at.y ? ('above' as const) : ('below' as const);
  }

  /** How far a text on a line steps aside for the dot that bends it there. */
  function offDot(at: MapPoint): number {
    const dotted = acts && acting.handles.some((h) => apartOn(h, at) < 6 && h.hit.on === 'mid');
    return dotted ? 14 * k : 0;
  }

  const apartOn = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y) / k;

  function lineText(line: MapLine): string {
    const base = line.label || depthLabel(line.depth);
    if (!base) return '';
    return line.kind === 'path' && line.label
      ? `${base} · ${Math.round(lineLength(line))} m`
      : base;
  }

  function distanceText(edge: MapEdge): string {
    return `${edgeLength(map, edge)} m${edge.note ? ` · ${edge.note}` : ''}`;
  }

  /** Where an area's label sits from its anchor, in the label's upright frame; null when dropped. */
  function areaShift(key: string, p: MapPoint) {
    const placed = layout.get(key);
    if (!placed) return null;
    const unit = k * zoom;
    const at = { x: (view.a * p.x + view.c * p.y) / unit, y: (view.b * p.x + view.d * p.y) / unit };
    const { box } = placed;
    return { dx: (box.x + box.w / 2 - at.x) * k, dy: (box.y + box.h / 2 - at.y) * k };
  }

  /**
   * A node label in its node's upright frame: offsets in map units from the anchor, and how
   * the text hangs off that point. Null when the label lost its place.
   */
  function nodeText(key: string, p: MapPoint, size: number) {
    const placed = layout.get(key);
    if (!placed) return null;
    const unit = k * zoom;
    const at = { x: (view.a * p.x + view.c * p.y) / unit, y: (view.b * p.x + view.d * p.y) / unit };
    const { box, slot } = placed;
    const anchor = slot === 'left' ? 'end' : slot === 'right' ? 'start' : 'middle';
    const x = slot === 'left' ? box.x + box.w : slot === 'right' ? box.x : box.x + box.w / 2;
    const y = box.y + (box.h - size * LEADING) / 2 + size * 0.95;
    return { x: (x - at.x) * k, y: (y - at.y) * k, anchor };
  }

  /** The texts as they stand on the screen, so a tap on one edits it. */
  const texts = $derived.by((): TextBox[] => {
    if (!onact) return [];
    const back = invert({ ...view, e: 0, f: 0 });
    const boxes: TextBox[] = [];
    const add = (key: string, of: Hit, part: TextBox['part'], size = 0, text = '', turn = 0) => {
      const { x, y, w, h } = layout.get(key)?.box ?? { x: 0, y: 0, w: 0, h: 0 };
      if (!w) return;
      const middle = applyView(back, { x: (x + w / 2) * hk, y: (y + h / 2) * hk });
      const own = text ? { w: textWidth(text, size), h: size * LEADING } : { w, h };
      boxes.push({ of, part, ...middle, ...own, angle: turn });
    };
    for (const { id, label: name } of map.nodes) {
      add(`n:${id}`, { on: 'node', id }, name ? 'name' : 'depth');
      add(`d:${id}`, { on: 'node', id }, 'depth');
    }
    for (const { id } of pins) add(`p:${id}`, { on: 'pin', id }, 'name');
    for (const { id, label: name } of areas)
      add(`a:${id}`, { on: 'area', id }, name ? 'name' : 'depth');
    for (const line of lines) {
      const angle = upright(lineLabelAt(line).angle) + rotation;
      const size = line.label ? NAME - 1 : SOUNDING;
      const part = line.label ? 'name' : 'depth';
      add(`l:${line.id}`, { on: 'line', id: line.id }, part, size, lineText(line), angle);
    }
    for (const edge of map.edges) {
      const key = `e:${edge.from}|${edge.to}`;
      const mid = layout.has(key) ? midpoint(edge) : null;
      if (!mid) continue;
      const of: Hit = { on: 'edge', from: edge.from, to: edge.to, at: 0.5 };
      add(key, of, 'length', SOUNDING, distanceText(edge), upright(mid.angle) + rotation);
    }
    return boxes;
  });

  const acting = createActing({
    get map() {
      return map;
    },
    get areas() {
      return areas;
    },
    get pins() {
      return pins;
    },
    get extras() {
      return extras;
    },
    get texts() {
      return texts;
    },
    get selection() {
      return picked;
    },
    get empty() {
      return empty;
    },
    get join() {
      return join;
    },
    get coarse() {
      return coarse;
    },
    get onact() {
      return onact;
    },
    get label() {
      return label;
    },
    get k() {
      return k;
    },
    get turn() {
      return rotation;
    },
    get view() {
      return view;
    },
    get visible() {
      return visible;
    },
    get box() {
      return box;
    },
    get unit() {
      return hk;
    },
    get band() {
      return clientWidth > 0 && clientHeight > 0 ? letterbox : { x: 0, y: 0 };
    },
    get leastZoom() {
      return leastZoom;
    },
    setView,
  });
  const acts = $derived(!!onact);
  $effect(() => {
    if (acts && svg) return untrack(() => acting.listen(svg!));
  });
  const layer = $derived({ at: (p: MapPoint) => p, k, turn: rotation });
  /** Pieces of a route that keep their own shape lie over the lines, their arrows over the lengths. */
  const covered = $derived(!acts && pieces.length > 0);

  /** Whether lengths are written along the lines. */
  const lengths = $derived([...layout.keys()].some((id) => id.startsWith('e:')));

  /** A selected station whose own texts found no room still says what it is. */
  const untold = $derived.by(() => {
    const [hit] = picked;
    if (picked.length !== 1 || hit.on !== 'node' || layout.has(`n:${hit.id}`)) return null;
    const node = map.nodes.find((n) => n.id === hit.id);
    const text = node && [node.label, depthLabel(node.depth)].filter(Boolean).join(' ');
    return text ? { ...node, text } : null;
  });
</script>

{#snippet measured(edge: MapEdge)}
  {const mid = $derived(midpoint(edge))}
  {#if mid && layout.has(`e:${edge.from}|${edge.to}`)}
    <text
      class="distance"
      x={mid.x}
      y={mid.y - offDot(mid)}
      font-size={SOUNDING * k}
      dominant-baseline="central"
      text-anchor="middle"
      transform="rotate({upright(mid.angle)} {mid.x} {mid.y})"
    >
      {distanceText(edge)}
    </text>
  {/if}
{/snippet}

<!-- Over what is drawn along the lines, so a length stays readable. -->
{#snippet distances()}
  <g class="distances">
    {#each map.edges as edge (`${edge.from}-${edge.to}`)}
      {#if edgeEndpoints(map, edge)}
        <g class={['edge', { 'on-route': onRoute(edge) }]}>{@render measured(edge)}</g>
      {/if}
    {/each}
  </g>
{/snippet}

<!-- In the full-screen editors under the stations, so it does not cross out their names. -->
{#snippet ways()}
  {#if tracks.length}
    <g class="track tracks" role="img" aria-label="Tracks of the dives">
      {#each tracks as t, n (n)}
        {#each t.path.slice(1) as p, i (i)}
          {const a = $derived(t.path[i])}
          <line class="track-leg all" x1={a.x} y1={a.y} x2={p.x} y2={p.y} />
        {/each}
      {/each}
    </g>
  {/if}

  {#if path.length > 1 || (editable && path.length)}
    <g class="track" role="img" aria-label="Track of the dive">
      {#if editable}
        <circle class="track-start" cx={path[0].x} cy={path[0].y} r={5 * k} />
        {#each path.slice(1) as p, i (i)}
          <circle class="track-point" cx={p.x} cy={p.y} r={3 * k} />
        {/each}
      {/if}
      {#each path.slice(1) as p, i (i)}
        {const a = $derived(path[i])}
        {const phase = $derived(pathTurn !== null && i >= pathTurn ? 'out' : 'in')}
        <line class="track-leg {phase}" x1={a.x} y1={a.y} x2={p.x} y2={p.y} />
        <path
          class="route-arrow {phase}"
          d={arrowPath(k)}
          transform="translate({(a.x + p.x) / 2} {(a.y + p.y) / 2}) rotate({heading(a, p)})"
        />
      {/each}
      {#if pathTurn !== null && path[pathTurn]}
        <circle class="turn-ring" cx={path[pathTurn].x} cy={path[pathTurn].y} r={9 * k} />
      {/if}
    </g>
  {/if}

  <RoutePieces {pieces} {turnAt} {endAt} {k} lengths={covered && lengths} />
{/snippet}

{#snippet icon(d: string)}
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path {d} /></svg>
{/snippet}

<div
  class={['frame', { fill }]}
  bind:this={frame}
  style:aspect-ratio={fullscreen || fill ? undefined : aspect}
>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <svg
    bind:this={svg}
    bind:clientWidth
    bind:clientHeight
    class={['sitemap', { editable, acts, aligning: stops && alignUnderlay, active, routed }]}
    style:cursor={acts ? acting.cursor : undefined}
    viewBox="{box.minX} {box.minY} {width} {height}"
    role={editable ? 'application' : 'img'}
    aria-label={acts ? `${title}. Option and an arrow go from thing to thing` : title}
    tabindex="0"
    onclick={acts ? undefined : canvasClick}
    onclickcapture={acts ? undefined : clickWhereTouched}
    ondblclick={acts ? undefined : viewDoubleClick}
    onwheel={acts ? undefined : onWheel}
    onpointerdowncapture={acts ? undefined : pressStart}
    onpointerdown={acts ? undefined : viewDown}
    onpointermove={acts ? undefined : viewMove}
    onpointerup={acts ? undefined : viewUp}
    onpointercancel={acts ? undefined : viewUp}
    onkeydown={acts ? undefined : viewKey}
    onblur={() => (active = false)}
    onfocus={() => (active = true)}
  >
    <defs>
      <marker
        id="path-arrow"
        viewBox="0 0 10 10"
        refX="6"
        refY="5"
        markerWidth="7"
        markerHeight="7"
        orient="auto"
        markerUnits="strokeWidth"
      >
        <path d="M0 0 L10 5 L0 10 Z" class="arrow" />
      </marker>
    </defs>
    <g
      class="view"
      bind:this={content}
      transform={toSvgTransform(view)}
      aria-hidden={acts ? 'true' : undefined}
    >
      {#if locator && editable}
        <g class="underlay locator" opacity={locator.opacity}>
          <image
            href={locator.href}
            x="0"
            y="0"
            width={locator.width}
            height={locator.height}
            transform="translate({locator.dx} {locator.dy}) rotate({locator.rotation}) scale({locator.scale})"
            preserveAspectRatio="xMinYMin"
          />
        </g>
      {/if}
      {#if underlay && underlayHref}
        <g class="underlay" opacity={underlay.opacity}>
          <image
            href={underlayHref}
            x="0"
            y="0"
            transform="translate({underlay.dx} {underlay.dy}) rotate({underlay.rotation}) scale({underlay.scale})"
            preserveAspectRatio="xMinYMin"
          />
        </g>
      {/if}
      <g class="grid">
        <path d={gridLines} />
      </g>

      <g class="areas">
        {#each areas as area (area.id)}
          {const c = $derived(area.kind === 'depth' ? bandLabelAt(area) : centroid(area.points))}
          {const shift = $derived(areaShift(`a:${area.id}`, c))}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <g
            class={[`area ${area.kind ?? ''}`, { selected: selection?.area === area.id }]}
            data-hit="area"
            data-id={area.id}
            aria-label={editable
              ? [area.label || `area, ${area.kind}`, depthLabel(area.depth)]
                  .filter(Boolean)
                  .join(', ')
              : undefined}
            role={stops ? 'button' : undefined}
            tabindex={stops ? 0 : undefined}
            onclick={(e) => {
              if (!editable || !onAreaClick) return;
              e.stopPropagation();
              onAreaClick?.(area);
            }}
            onkeydown={(e) => {
              if (editable && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onAreaClick?.(area);
              }
            }}
          >
            <polygon points={polygon(area.points)} style:fill={areaFill(area)} />
            {#if shift}
              {const size = $derived(area.label ? NAME : SOUNDING)}
              <text
                class={[
                  'area-label',
                  { band: area.kind === 'depth', land: area.kind === 'outline' },
                ]}
                x={c.x}
                y={c.y}
                dx={shift.dx}
                dy={shift.dy}
                font-size={size * k}
                dominant-baseline="central"
                text-anchor="middle"
                transform="rotate({-rotation} {c.x} {c.y})"
              >
                {area.label || depthLabel(area.depth)}
              </text>
            {/if}
          </g>
        {/each}
        {#if draft.length}
          <polyline class="draft" points={polygon(draft)} />
          {#each draft as p, i (i)}
            <circle class={['draft-point', { first: i === 0 }]} cx={p.x} cy={p.y} r={4 * k} />
          {/each}
        {/if}
      </g>

      <g class="lines">
        {#each lines as line (line.id)}
          {const at = $derived(lineLabelAt(line))}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <g
            class={[`line ${line.kind ?? ''}`, { selected: selection?.line === line.id }]}
            data-hit="line"
            data-id={line.id}
            aria-label={editable
              ? [line.label || line.kind, depthLabel(line.depth)].filter(Boolean).join(', ')
              : undefined}
            role={stops ? 'button' : undefined}
            tabindex={stops ? 0 : undefined}
            onclick={(e) => {
              if (!editable || !onLineClick) return;
              e.stopPropagation();
              onLineClick?.(line);
            }}
            onkeydown={(e) => {
              if (editable && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onLineClick?.(line);
              }
            }}
          >
            {#if line.closed}
              <polygon class="hit" points={polygon(line.points)} />
              {#if line.kind === 'shoreline'}
                <polygon class="shore-band" points={polygon(line.points)} />
              {/if}
              <polygon class="stroke" points={polygon(line.points)} />
            {:else}
              <polyline class="hit" points={polygon(line.points)} />
              {#if line.kind === 'shoreline'}
                <polyline class="shore-band" points={polygon(line.points)} />
              {/if}
              <polyline
                class="stroke"
                points={polygon(line.points)}
                marker-end={line.kind === 'path' ? 'url(#path-arrow)' : undefined}
              />
              {#if line.kind === 'path'}
                {#each arrowsAlong(line.points, k) as arrow, i (i)}
                  <path
                    class="arrow"
                    d={arrowPath(k)}
                    transform="translate({arrow.x} {arrow.y}) rotate({arrow.angle})"
                  />
                {/each}
              {/if}
            {/if}
            {#if layout.has(`l:${line.id}`)}
              <text
                class={['line-label', { land: line.kind === 'shoreline' }]}
                x={at.x}
                y={at.y - offDot(at)}
                font-size={(line.label ? NAME - 1 : SOUNDING) * k}
                dominant-baseline="central"
                text-anchor="middle"
                transform="rotate({upright(at.angle)} {at.x} {at.y})"
              >
                {lineText(line)}
              </text>
            {/if}
          </g>
        {/each}
      </g>

      <!-- Beside the shape, not in it: a button cannot hold other buttons. -->
      {#if stops && chosenShape}
        {const { kind, shape } = $derived(chosenShape)}
        <g class="vertices">
          {#each shape.points as p, i (i)}
            <g
              class="vertex"
              data-hit={kind}
              data-id={shape.id}
              role="button"
              tabindex="-1"
              aria-label="{kind === 'area' ? 'Corner' : 'Point'} {i + 1} of {shape.label ||
                shape.kind}"
              onpointerdown={(e) => pointDown(e, shape, i, kind)}
            >
              <circle class="hit" cx={p.x} cy={p.y} r={(coarse ? 18 : 6) * k} />
              <circle class="handle" cx={p.x} cy={p.y} r={(coarse ? 7 : 4.5) * k} />
            </g>
          {/each}
        </g>
      {/if}

      <g class="edges">
        {#each map.edges as edge (`${edge.from}-${edge.to}`)}
          {const ends = $derived(edgeEndpoints(map, edge))}
          {#if ends}
            {const way = $derived(travel(edge))}
            <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
            <g
              class={[
                `edge ${edge.style ?? ''}`,
                {
                  selected: isSelectedEdge(edge),
                  'on-route': route?.has(edgeKey(edge.from, edge.to)),
                },
              ]}
              data-hit="edge"
              data-id="{edge.from}|{edge.to}"
              aria-label={editable
                ? `line from ${edge.from} to ${edge.to}, ${distanceText(edge)}`
                : undefined}
              role={stops ? 'button' : undefined}
              tabindex={stops ? 0 : undefined}
              onclick={(e) => {
                if (!editable || !onEdgeClick) return;
                e.stopPropagation();
                onEdgeClick?.(edge);
              }}
              onkeydown={(e) => {
                if (editable && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onEdgeClick?.(edge);
                }
              }}
            >
              <line class="hit" x1={ends.a.x} y1={ends.a.y} x2={ends.b.x} y2={ends.b.y} />
              <line
                class={[
                  'line',
                  {
                    'way-in': way.in && !way.out,
                    'way-out': way.out && !way.in,
                    'way-both': way.in && way.out,
                  },
                ]}
                x1={ends.a.x}
                y1={ends.a.y}
                x2={ends.b.x}
                y2={ends.b.y}
              />
              {#if way.in && way.out}
                <line class="way-dash" x1={ends.a.x} y1={ends.a.y} x2={ends.b.x} y2={ends.b.y} />
              {/if}
              {const shift = $derived(
                layout.has(`e:${edge.from}|${edge.to}`)
                  ? -arrowShift(Math.hypot(ends.b.x - ends.a.x, ends.b.y - ends.a.y) / k) * k
                  : 0,
              )}
              {#each arrowed.has(edgeKey(edge.from, edge.to)) ? way.arrows : [] as arrow (arrow.key)}
                <path
                  class="route-arrow {arrow.phase}"
                  d={arrowPath(k)}
                  transform="translate({(ends.a.x + ends.b.x) / 2} {(ends.a.y + ends.b.y) /
                    2}) rotate({heading(ends.a, ends.b) +
                    (arrow.back ? 180 : 0)}) translate({shift} {-arrow.off * k})"
                />
              {/each}
              {#if !acts && !covered}{@render measured(edge)}{/if}
            </g>
          {/if}
        {/each}
      </g>

      {#if steady}{@render ways()}{/if}
      {@render layers?.({ place: 'under', ...layer })}
      {#if acts}{@render distances()}{/if}

      <g class="nodes">
        {#each shownNodes as node (node.id)}
          {const text = $derived(isTextNode(node))}
          {const name = $derived(nodeText(`n:${node.id}`, node, node.label ? NAME : SOUNDING))}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <g
            class={[
              `node ${node.type ?? ''}`,
              {
                selected: selection?.node === node.id,
                'off-route': !nodeOnRoute(node.id),
                turn: turn === node.id,
                'name-only': text,
              },
            ]}
            data-hit="node"
            data-id={node.id}
            transform="translate({node.x} {node.y})"
            role={stops ? 'button' : 'img'}
            tabindex={stops ? 0 : undefined}
            aria-roledescription={node.label ? (kindOf(node) ?? undefined) : undefined}
            aria-label={text
              ? node.label || UNNAMED
              : [node.label || (kindOf(node) ?? node.type), depthLabel(node.depth)]
                  .filter(Boolean)
                  .join(', ')}
            onpointerdown={(e) => nodeDown(e, node)}
            onclick={(e) => {
              if (editable && (onNodeClick || onNodeMove)) e.stopPropagation();
            }}
            onkeydown={(e) => {
              if (editable && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onNodeClick?.(node.id, e.shiftKey);
              }
            }}
          >
            <circle
              class="hit"
              r={Math.max((coarse ? REACH : 14) * k, isObject(node) ? (node.size ?? 0) / 4 : 0)}
            />
            {#if stops && selection?.node === node.id && !text}
              <circle class="chosen-ring" r={12 * k} />
            {/if}
            {#if turn === node.id}
              <circle class="turn-ring" r={13 * k} />
            {/if}
            {#if node.left !== null || node.right !== null}
              {const a = $derived(passageAngle(node) + Math.PI / 2)}
              <line
                class="passage"
                x1={Math.cos(a) * (node.left ?? 0)}
                y1={Math.sin(a) * (node.left ?? 0)}
                x2={-Math.cos(a) * (node.right ?? 0)}
                y2={-Math.sin(a) * (node.right ?? 0)}
              />
            {/if}
            <g class="upright" transform="rotate({-rotation})">
              <g
                transform={node.turn != null && isObject(node)
                  ? `rotate(${node.turn + rotation})`
                  : undefined}
              >
                {#if !text}
                  <MapGlyph
                    type={node.type}
                    objectKind={node.object_kind}
                    color={node.color}
                    k={glyph(node)}
                  />
                {/if}
              </g>
              {#if name}
                {const sounding = $derived(
                  node.label ? nodeText(`d:${node.id}`, node, SOUNDING) : null,
                )}
                <text
                  pointer-events={placing ? 'none' : undefined}
                  class={[
                    node.label ? 'label' : text ? 'unnamed' : 'depth',
                    { land: LAND_TYPES.has(node.type) },
                  ]}
                  style:fill={text && node.label ? node.color : undefined}
                  x={name.x}
                  y={name.y}
                  text-anchor={name.anchor}
                  font-size={(node.label || text ? NAME : SOUNDING) * k}
                >
                  {node.label || (text ? UNNAMED : depthLabel(node.depth))}
                </text>
                {#if sounding}
                  <text
                    pointer-events={placing ? 'none' : undefined}
                    class="depth"
                    x={sounding.x}
                    y={sounding.y}
                    text-anchor={sounding.anchor}
                    font-size={SOUNDING * k}
                  >
                    {depthLabel(node.depth)}
                  </text>
                {/if}
              {/if}
            </g>
          </g>
        {/each}
      </g>

      {#if !steady}{@render ways()}{/if}
      {#if covered}{@render distances()}{/if}

      <g class="pins">
        {#each pins as pin, i (pin.id)}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <g
            class={['pin', { selected: selection?.pin === pin.id }]}
            transform="translate({pin.x} {pin.y})"
            role={stops ? 'button' : 'img'}
            tabindex={stops ? 0 : undefined}
            aria-label={pin.kind
              ? `${i + 1} ${markText(pin)}`.trim()
              : pin.note
                ? `${i + 1} ${pin.note}`
                : `Note ${i + 1}`}
            data-id={pin.id}
            onpointerdown={(e) => pinDown(e, pin)}
            onclick={(e) => {
              if (!editable) return;
              e.stopPropagation();
              if (panned) panned = false;
              else tapPin(e, pin);
            }}
            onkeydown={(e) => {
              if (editable && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onPinClick?.(pin);
              }
            }}
          >
            <g class="upright" transform="rotate({-rotation})">
              {#if editable}
                <circle class="hit" cy={-12 * k} r={(coarse ? REACH : 12) * k} />
              {/if}
              {#if pin.kind && !acts}
                <MarkFlag kind={pin.kind} {k} number={i + 1} />
              {:else}
                <path
                  class="pin-shape"
                  d="M0 0 L{-7.5 * k} {-14 * k} A{9 * k} {9 * k} 0 1 1 {7.5 * k} {-14 * k} Z"
                />
                <text
                  class="pin-number"
                  y={-15.5 * k}
                  font-size={11 * k}
                  dominant-baseline="central"
                  text-anchor="middle"
                >
                  <!-- The space keeps number and note apart where they are read as one name. -->
                  {`${i + 1} `}
                </text>
              {/if}
              {#if pin.note}
                {const note = $derived(nodeText(`p:${pin.id}`, pin, NOTE))}
                {#if note}
                  <text
                    class="pin-note"
                    x={note.x}
                    y={note.y}
                    text-anchor={note.anchor}
                    font-size={NOTE * k}
                  >
                    {pin.note}
                  </text>
                {/if}
              {/if}
            </g>
          </g>
        {/each}
      </g>

      {#if acts}
        {@render layers?.({ place: 'over', ...layer })}
        <EditLayer
          {map}
          {pins}
          {extras}
          selection={picked}
          {texts}
          handles={acting.handles}
          light={acting.light}
          busy={acting.busy}
          {k}
          turn={rotation}
          {coarse}
        />
        {#if untold}
          <text
            class="label"
            x={untold.x + 19 * k}
            y={untold.y}
            font-size={NAME * k}
            dominant-baseline="central"
            transform="rotate({-rotation} {untold.x} {untold.y})"
          >
            {untold.text}
          </text>
        {/if}
      {/if}

      {#if alignUnderlay && !acts && underlay && underlaySize}
        {const c = $derived(underlayCentre(underlay, underlaySize))}
        {const top = $derived(underlayPoint(underlay, { x: underlaySize.w / 2, y: 0 }))}
        {const len = $derived(Math.hypot(top.x - c.x, top.y - c.y) || 1)}
        {const hx = $derived(top.x + ((top.x - c.x) / len) * 24 * k)}
        {const hy = $derived(top.y + ((top.y - c.y) / len) * 24 * k)}
        <g class="align">
          <circle class="align-centre" cx={c.x} cy={c.y} r={4 * k} />
          <line class="align-arm" x1={c.x} y1={c.y} x2={hx} y2={hy} />
          <circle
            class="rotate-handle"
            role="button"
            tabindex="-1"
            aria-label="Rotate the underlay"
            cx={hx}
            cy={hy}
            r={9 * k}
            onpointerdown={(e) => rotateDown(e, c)}
          />
        </g>
      {/if}
    </g>
    <g
      class="compass"
      transform="translate({compassX} {corners.minY + 36 * hk})"
      font-size={12 * hk}
    >
      <g transform="rotate({-map.north + rotation})">
        <line x1="0" y1={12 * hk} x2="0" y2={-12 * hk} />
        <path d="M0 {-16 * hk} L{5 * hk} {-4 * hk} L{-5 * hk} {-4 * hk} Z" />
        <text
          y={-24 * hk}
          text-anchor="middle"
          transform="rotate({map.north - rotation} 0 {-24 * hk})"
          dominant-baseline="middle"
        >
          N
        </text>
      </g>
    </g>
    {#if map.to_scale}
      <g
        class="scale"
        transform="translate({corners.minX + scaleInset * hk} {corners.maxY - 14 * hk})"
        font-size={12 * hk}
      >
        <line x1="0" y1="0" x2={scaleBar * zoom} y2="0" />
        <line x1="0" y1={-4 * hk} x2="0" y2={4 * hk} />
        <line x1={scaleBar * zoom} y1={-4 * hk} x2={scaleBar * zoom} y2={4 * hk} />
        <text x={(scaleBar * zoom) / 2} y={-6 * hk} text-anchor="middle">{scaleBar} m</text>
      </g>
    {:else}
      <text
        class="not-to-scale"
        x={corners.minX + scaleInset * hk}
        y={corners.maxY - 14 * hk}
        font-size={12 * hk}
      >
        not to scale
      </text>
    {/if}
  </svg>
  {#if acts}
    <div class="spoken" aria-live="polite">{acting.spoken}</div>
    {#if acting.tag}
      <div
        class="tag"
        aria-hidden="true"
        style:left="{acting.tag.x}px"
        style:top="{acting.tag.y}px"
        style:translate="{acting.tag.x > clientWidth / 2 ? 'calc(-100% - 12px)' : '14px'}
        {acting.tag.y > clientHeight / 2 ? 'calc(-100% - 10px)' : '16px'}"
      >
        {acting.tag.text}
      </div>
    {/if}
    {#if acting.busy.type === 'drag' && acting.busy.pointer === 'touch'}
      <Loupe
        scene={acting.scene}
        at={acting.busy.to}
        {k}
        turn={rotation}
        side={acting.busy.finger.x > clientWidth / 2 ? 'left' : 'right'}
      />
    {/if}
  {:else}
    <div class="view-controls" role="group" aria-label="Map view" bind:this={controls}>
      {#if zoomControls}
        <button type="button" onclick={() => zoomIn()} title="Zoom in (+)" aria-label="Zoom in">
          {@render icon('M8 3v10M3 8h10')}
        </button>
        <button type="button" onclick={() => zoomOut()} title="Zoom out (−)" aria-label="Zoom out">
          {@render icon('M3 8h10')}
        </button>
      {/if}
      <button
        type="button"
        class="turn"
        onclick={() => rotate(-15)}
        title="Rotate left ([)"
        aria-label="Rotate left"
      >
        {@render icon('M4.5 4.5A5 5 0 1 1 3 8M4.5 1.5v3h3')}
      </button>
      <button
        type="button"
        class="turn"
        onclick={() => rotate(15)}
        title="Rotate right (])"
        aria-label="Rotate right"
      >
        {@render icon('M11.5 4.5A5 5 0 1 0 13 8M11.5 1.5v3h-3')}
      </button>
      {#if map.to_scale}
        <button
          type="button"
          class={['toggle', { off: !showDistances }]}
          aria-pressed={showDistances}
          onclick={() => (distanceChoice = !showDistances)}
          title={showDistances ? 'Hide line lengths' : 'Show line lengths'}
          aria-label="Line lengths"
        >
          {@render icon('M2 10h12M2 7v6M14 7v6M6 10v-2M10 10v-2')}
        </button>
      {/if}
      {#if canFullscreen && !editable}
        <button
          type="button"
          class={['fullscreen', { on: fullscreen }]}
          aria-pressed={fullscreen}
          onclick={toggleFullscreen}
          title={fullscreen ? 'Exit full screen (Esc)' : 'Full screen'}
          aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
        >
          {@render icon(
            fullscreen
              ? 'M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4'
              : 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4',
          )}
        </button>
      {/if}
      {#if moved}
        <button
          type="button"
          class="reset"
          onclick={resetView}
          title="Back to the opening view (0)"
          aria-label="Reset view"
        >
          {@render icon('M2 5V2h3M14 5V2h-3M2 11v3h3M14 11v3h-3M5 6h6v4H5z')}
        </button>
      {/if}
    </div>
  {/if}
  {#if hint}
    <div class="hint" aria-live="polite">{hint}</div>
  {/if}
</div>

<style>
  /*
   * A survey chart: survey and drawn lines in the action ink (`accent`), the shore and labels
   * in the zone's text ink, depth bands in the bathymetric steps, and the "you are here" ink
   * (`accent2`) for the dive itself: its route, turn, notes and the entry point.
   * Water features and soundings are set in italic Archivo, land in roman.
   */
  .frame {
    position: relative;
    width: 100%;
    /* Without it a tall drawing pushes the frame open, past the shape it was given. */
    min-height: 0;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
  }
  .frame.fill {
    height: 100%;
  }
  .frame:fullscreen {
    width: 100vw;
    height: 100vh;
    background: var(--dl-color-bg);
  }
  .frame:fullscreen .sitemap {
    border: none;
    border-radius: 0;
  }
  .sitemap {
    --map-bg: var(--dl-color-bg-elevated);
    --map-line: var(--dl-color-accent);
    --map-ink: var(--dl-color-text);
    --way-in: var(--dl-color-accent2);
    --way-out: var(--dl-color-accent);
    display: block;
    width: 100%;
    height: 100%;
    background: var(--map-bg);
    border-radius: var(--dl-radius);
    border: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    color: var(--map-ink);
    font-family: var(--dl-font-display);
    font-variant-numeric: tabular-nums lining-nums;
    touch-action: pan-y;
    user-select: none;
    cursor: grab;
    outline: none;
  }
  .sitemap text {
    font-style: italic;
    font-stretch: var(--dl-sounding-wdth);
    font-weight: 500;
  }
  .sitemap text.land {
    font-style: normal;
    font-stretch: 100%;
  }
  .sitemap.active {
    touch-action: none;
  }
  .sitemap:focus-visible {
    outline: var(--dl-focus-ring);
    outline-offset: var(--dl-focus-offset);
  }
  .sitemap.editable {
    cursor: crosshair;
    touch-action: none;
  }
  /* What a pointer means is worked out from the map, not from what it touches on the page. */
  .sitemap.acts .view :global(*) {
    pointer-events: none;
  }
  .sitemap.acts:focus:not(:focus-visible) {
    outline: none;
  }
  .spoken {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .tag {
    position: absolute;
    z-index: 1;
    max-width: 280px;
    padding: 4px 8px;
    border: var(--dl-rule-hair) solid var(--dl-color-border-strong);
    border-radius: var(--dl-radius-sm);
    background: var(--dl-color-bg-elevated);
    color: var(--dl-color-text);
    font-size: var(--dl-text-small);
    pointer-events: none;
  }
  .sitemap.aligning {
    cursor: move;
  }
  .align-centre {
    fill: var(--dl-color-accent);
  }
  .align-arm {
    stroke: var(--dl-color-accent);
    stroke-width: 1.5px;
    stroke-dasharray: 4 3;
    vector-effect: non-scaling-stroke;
  }
  .rotate-handle {
    fill: var(--map-bg);
    stroke: var(--dl-color-accent);
    stroke-width: 2.5px;
    vector-effect: non-scaling-stroke;
    cursor: grab;
  }
  /* A column down the left edge that wraps into a second one on a short frame. */
  .view-controls {
    position: absolute;
    top: 8px;
    left: 8px;
    display: grid;
    grid-auto-flow: column;
    grid-template-rows: repeat(auto-fill, 32px);
    max-height: calc(100% - 16px);
    gap: 4px;
  }
  .view-controls button {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: var(--dl-radius-sm);
    border: var(--dl-rule-hair) solid var(--dl-color-border-control);
    background: var(--dl-color-bg-elevated);
    color: var(--dl-color-text);
    cursor: pointer;
    padding: 0;
  }
  .view-controls svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5px;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .view-controls button:hover {
    border-color: var(--dl-color-link);
    color: var(--dl-color-link);
  }
  .view-controls button:focus-visible {
    outline: var(--dl-focus-ring);
    outline-offset: var(--dl-focus-offset);
  }
  .view-controls .fullscreen.on,
  .view-controls .toggle[aria-pressed='true'] {
    border-color: var(--dl-color-link);
    color: var(--dl-color-link);
  }
  .view-controls .toggle.off {
    color: var(--dl-color-text-muted);
  }
  .hint {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    text-align: center;
    background: color-mix(in srgb, var(--dl-color-bg) 80%, transparent);
    color: var(--dl-color-text);
    font-size: var(--dl-text-small);
    border-radius: var(--dl-radius);
    pointer-events: none;
  }
  .grid path {
    fill: none;
    stroke: color-mix(in srgb, var(--dl-color-border) 70%, transparent);
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  .area polygon {
    stroke-width: 1.5px;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .area.outline polygon {
    fill: color-mix(in srgb, var(--map-ink) 8%, transparent);
    stroke: var(--map-ink);
    stroke-width: 2px;
  }
  .area.depth polygon {
    stroke: color-mix(in srgb, var(--map-line) 35%, transparent);
    stroke-width: 1px;
  }
  .area.coral polygon {
    fill: color-mix(in srgb, var(--dl-color-success) 26%, transparent);
    stroke: var(--dl-color-success);
    stroke-dasharray: 2 3;
  }
  .area.sand polygon {
    fill: color-mix(in srgb, var(--dl-color-sand) 26%, transparent);
    stroke: color-mix(in srgb, var(--dl-color-sand) 80%, transparent);
    stroke-dasharray: 1 3;
  }
  .area.shallows polygon {
    fill: color-mix(in srgb, var(--map-line) 24%, transparent);
    stroke: color-mix(in srgb, var(--map-line) 70%, transparent);
  }
  .area.wall polygon {
    fill: color-mix(in srgb, var(--map-ink) 8%, transparent);
    stroke: var(--dl-color-text-muted);
    stroke-dasharray: 8 4;
  }
  .area.wreck polygon {
    fill: color-mix(in srgb, var(--map-ink) 24%, transparent);
    stroke: var(--map-ink);
  }
  .area.reeds polygon {
    fill: color-mix(in srgb, var(--dl-color-success) 22%, transparent);
    stroke: color-mix(in srgb, var(--dl-color-success) 70%, transparent);
    stroke-dasharray: 6 3;
  }
  .area.other polygon {
    fill: color-mix(in srgb, var(--dl-tag-night) 26%, transparent);
    stroke: var(--dl-tag-night);
    stroke-dasharray: 10 3 2 3;
  }
  .editable .area {
    cursor: pointer;
  }
  .area.selected polygon {
    stroke: var(--dl-color-accent2);
    stroke-width: 3px;
  }
  @media (hover: hover) {
    .editable .area:hover polygon {
      stroke: var(--dl-color-accent2);
      stroke-width: 3px;
    }
  }
  .area-label {
    fill: var(--dl-color-text-muted);
    paint-order: stroke;
    stroke: var(--map-bg);
    stroke-width: 0.5em;
    stroke-linejoin: round;
  }
  .area-label.band {
    fill: var(--map-line);
  }
  .underlay image {
    pointer-events: none;
  }
  .arrow {
    fill: var(--map-line);
  }
  .line .hit {
    fill: none;
    stroke: currentColor;
    opacity: 0;
    stroke-width: 14px;
    vector-effect: non-scaling-stroke;
  }
  .line .stroke {
    fill: none;
    stroke: var(--map-line);
    stroke-width: 2px;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .line.shoreline .stroke {
    stroke: var(--map-ink);
    stroke-width: 2px;
  }
  .line.shoreline .shore-band {
    fill: none;
    stroke: color-mix(in srgb, var(--map-ink) 12%, transparent);
    stroke-width: 12px;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .line.depth .stroke {
    stroke: color-mix(in srgb, var(--map-line) 70%, transparent);
    stroke-width: 1px;
  }
  .line.path .stroke {
    stroke-dasharray: 8 5;
  }
  .line.wall .stroke {
    stroke: var(--dl-color-text-muted);
    stroke-dasharray: 8 3 1 3;
  }
  .line.pipe .stroke {
    stroke: var(--map-ink);
    stroke-width: 3.5px;
    opacity: 0.6;
  }
  .editable .line {
    cursor: pointer;
  }
  .line.selected .stroke {
    stroke: var(--dl-color-accent2);
    stroke-width: 3px;
  }
  @media (hover: hover) {
    .editable .line:hover .stroke {
      stroke: var(--dl-color-accent2);
      stroke-width: 3px;
    }
  }
  .line-label {
    fill: var(--dl-color-text-muted);
    paint-order: stroke;
    stroke: var(--map-bg);
    stroke-width: 0.5em;
    stroke-linejoin: round;
  }
  .line.depth .line-label,
  .line.path .line-label {
    fill: var(--map-line);
  }
  .line.shoreline .line-label {
    fill: var(--map-ink);
  }
  .vertex {
    cursor: grab;
  }
  .vertex .hit {
    fill: transparent;
    stroke: none;
  }
  .vertex .handle {
    fill: var(--map-bg);
    stroke: var(--dl-color-accent2);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }
  .pin .hit {
    fill: transparent;
  }
  .passage {
    stroke: color-mix(in srgb, var(--map-line) 50%, transparent);
    stroke-width: 1.5px;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  .draft {
    fill: none;
    stroke: var(--dl-color-accent2);
    stroke-width: 2px;
    stroke-dasharray: 6 4;
    vector-effect: non-scaling-stroke;
  }
  .draft-point {
    fill: var(--dl-color-accent2);
  }
  .draft-point.first {
    fill: var(--map-bg);
    stroke: var(--dl-color-accent2);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }
  .edge .line {
    stroke: var(--map-line);
    stroke-width: 2px;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  .edge.jump .line {
    stroke-dasharray: 6 5;
  }
  .edge.unsurveyed .line {
    stroke-dasharray: 2 4;
    opacity: 0.6;
  }
  .edge.route .line {
    stroke-dasharray: 10 6;
  }
  .routed .edge:not(.on-route) .line {
    opacity: 0.3;
  }
  .routed .edge:not(.on-route) .distance {
    opacity: 0.6;
  }
  .edge.on-route .line {
    stroke: var(--way-in);
    stroke-width: 4px;
  }
  .edge.on-route .line.way-in,
  .edge.on-route .line.way-both {
    stroke: var(--way-in);
  }
  .edge.on-route .line.way-out {
    stroke: var(--way-out);
  }
  .way-dash {
    fill: none;
    stroke: var(--way-out);
    stroke-width: 4px;
    stroke-dasharray: 7 7;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .route-arrow {
    fill: var(--way-in);
    stroke: var(--map-bg);
    stroke-width: 1.5px;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .route-arrow.out {
    fill: var(--way-out);
  }
  .track {
    pointer-events: none;
  }
  .track-leg {
    stroke-width: 4px;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
  }
  .track-leg.in {
    stroke: var(--way-in);
  }
  .track-leg.out {
    stroke: var(--way-out);
  }
  .track-leg.all {
    stroke: var(--way-in);
    stroke-width: 3px;
    opacity: 0.75;
  }
  .track-start {
    fill: var(--way-in);
    stroke: var(--map-bg);
    stroke-width: 2px;
    vector-effect: non-scaling-stroke;
  }
  .track-point {
    fill: var(--map-bg);
    stroke: var(--map-ink);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
  }
  .routed .node.off-route > :not(.upright),
  .routed .node.off-route .upright > :global(g) {
    opacity: 0.35;
  }
  .routed .node.off-route text {
    opacity: 0.7;
  }
  .turn-ring {
    fill: none;
    stroke: var(--dl-color-accent2);
    stroke-width: 2px;
    stroke-dasharray: 4 3;
    vector-effect: non-scaling-stroke;
  }
  .pin-shape {
    fill: var(--dl-color-accent2);
    stroke: var(--map-bg);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
  }
  .sitemap .pin-number {
    fill: var(--dl-color-bg);
    font-style: normal;
    font-stretch: 100%;
    font-weight: 700;
  }
  .pin-note {
    fill: var(--dl-color-accent2-ink);
    paint-order: stroke;
    stroke: var(--map-bg);
    stroke-width: 0.5em;
    stroke-linejoin: round;
  }
  .editable .pin {
    cursor: pointer;
  }
  .pin.selected .pin-shape {
    fill: var(--dl-color-accent2-ink);
  }
  @media (hover: hover) {
    .editable .pin:hover .pin-shape {
      fill: var(--dl-color-accent2-ink);
    }
  }
  /* Not a transparent colour: Safari sometimes paints that as a pale band. */
  .edge .hit {
    stroke: currentColor;
    opacity: 0;
    stroke-width: 14px;
    vector-effect: non-scaling-stroke;
  }
  .editable .edge {
    cursor: pointer;
  }
  .edge.selected .line {
    stroke: var(--dl-color-accent2);
    stroke-width: 3px;
  }
  @media (hover: hover) {
    .editable .edge:hover .line {
      stroke: var(--dl-color-accent2);
      stroke-width: 3px;
    }
  }
  .distance {
    fill: var(--map-ink);
    paint-order: stroke;
    stroke: var(--map-bg);
    stroke-width: 0.5em;
    stroke-linejoin: round;
  }
  .node .hit {
    fill: transparent;
  }
  .editable .node {
    cursor: grab;
  }
  .chosen-ring {
    fill: none;
    stroke: var(--dl-color-accent2);
    stroke-width: 3px;
    vector-effect: non-scaling-stroke;
  }
  .node.selected {
    color: var(--dl-color-accent2);
  }
  @media (hover: hover) {
    .editable .node:hover {
      color: var(--dl-color-accent2);
    }
  }
  .node.selected :global(.object) {
    color: inherit;
  }
  @media (hover: hover) {
    .editable .node:hover :global(.object) {
      color: inherit;
    }
  }
  .node.name-only.selected text {
    fill: var(--dl-color-accent2);
    text-decoration: underline;
  }
  .unnamed {
    fill: var(--map-ink);
    opacity: 0.45;
  }
  .label {
    fill: var(--map-ink);
    paint-order: stroke;
    stroke: var(--map-bg);
    stroke-width: 0.5em;
    stroke-linejoin: round;
  }
  .depth {
    fill: var(--map-line);
    paint-order: stroke;
    stroke: var(--map-bg);
    stroke-width: 0.5em;
    stroke-linejoin: round;
  }
  .compass line,
  .scale line {
    stroke: var(--dl-color-text-muted);
    stroke-width: 1.5px;
    vector-effect: non-scaling-stroke;
  }
  .compass path {
    fill: var(--dl-color-text-muted);
  }
  .sitemap .compass text {
    fill: var(--dl-color-text-muted);
    font-style: normal;
    font-stretch: 100%;
    font-weight: 700;
  }
  .not-to-scale,
  .scale text {
    fill: var(--dl-color-text-muted);
    paint-order: stroke;
    stroke: var(--map-bg);
    stroke-width: 0.4em;
  }
  /* Fingers turn the map with two of them, so a phone keeps zoom, lengths and full screen. */
  @media (pointer: coarse) {
    .view-controls {
      top: auto;
      left: auto;
      right: 8px;
      bottom: 8px;
      grid-template-rows: none;
    }
    .view-controls .turn {
      display: none;
    }
    .view-controls button {
      width: var(--dl-tap-min);
      height: var(--dl-tap-min);
      pointer-events: auto;
    }
    .edge .hit {
      stroke-width: 20px;
    }
  }
</style>
