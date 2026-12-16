/**
 * Helpers for the per-site locator map: which self-hosted tile archive covers a
 * point, how far in to start for a given kind of site, and the map colours.
 */
import { DARK, type Flavor } from '@protomaps/basemaps';

export type TileArchive = {
  file: string;
  /** [minlon, minlat, maxlon, maxlat] */
  bbox: [number, number, number, number];
  maxzoom: number;
};

export type TileIndex = {
  attribution: string;
  /** The low-zoom planet archive behind the globe; absent until `make tiles` has cut it. */
  world?: { file: string; maxzoom: number };
  archives: TileArchive[];
};

/** The tile base as an absolute URL, which MapLibre needs for glyphs, sprites and pmtiles. */
export function absoluteTilesBase(tilesBase: string, origin: string): string {
  return /^[a-z]+:\/\//i.test(tilesBase) ? tilesBase : `${origin}${tilesBase}`;
}

/** The smallest archive whose bounds contain the point, or null when none does. */
export function archiveFor(index: TileIndex, lat: number, lon: number): TileArchive | null {
  const covering = index.archives.filter(
    ({ bbox: [w, s, e, n] }) => lon >= w && lon <= e && lat >= s && lat <= n,
  );
  covering.sort((a, b) => area(a.bbox) - area(b.bbox));
  return covering[0] ?? null;
}

function area([w, s, e, n]: TileArchive['bbox']): number {
  return (e - w) * (n - s);
}

/** The globe switches from the world archive to the regional ones from this zoom. */
export const DETAIL_MIN_ZOOM = 8;

/** The zoom every regional archive reaches; beyond it the tiles overzoom. */
export function detailMaxZoom(index: TileIndex): number {
  return index.archives.length ? Math.min(...index.archives.map((a) => a.maxzoom)) : 0;
}

/** [minlon, minlat, maxlon, maxlat] of a Web Mercator tile. */
export function tileBounds(z: number, x: number, y: number): TileArchive['bbox'] {
  const n = 2 ** z;
  const lon = (i: number) => (i / n) * 360 - 180;
  const lat = (i: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * i) / n))) * 180) / Math.PI;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}

/** The smallest archive that overlaps a tile and reaches its zoom, or null when none does. */
export function archiveForTile(
  index: TileIndex,
  z: number,
  x: number,
  y: number,
): TileArchive | null {
  const [w, s, e, n] = tileBounds(z, x, y);
  const covering = index.archives.filter(
    (a) => a.maxzoom >= z && a.bbox[0] < e && a.bbox[2] > w && a.bbox[1] < n && a.bbox[3] > s,
  );
  covering.sort((a, b) => area(a.bbox) - area(b.bbox));
  return covering[0] ?? null;
}

/** Initial zoom: a pool fills the frame, an offshore wreck needs the coastline for context. */
export function startZoom(siteType: string): number {
  switch (siteType) {
    case 'pool':
    case 'indoor dive tower':
      return 16;
    case 'cave':
    case 'cavern':
    case 'mine':
      return 15;
    case 'sea':
    case 'wreck':
    case 'reef with wrecks':
      return 13;
    default:
      return 14;
  }
}

/** The zoom at which an archive's bounds roughly fill a viewport; zooming out further shows nothing. */
export function minZoomFor([w, , e]: TileArchive['bbox']): number {
  const zoom = Math.floor(Math.log2(360 / Math.max(e - w, 1e-6)));
  return Math.min(12, Math.max(3, zoom));
}

/**
 * The inks a basemap is drawn in, one per role. The defaults are the Sea chart DEPTH zone
 * (the dive log's own zone); a map component passes the zone's resolved `--dl-*` tokens with
 * `chartPalette`, so a host that re-themes the log re-themes its maps too.
 */
export type ChartPalette = {
  /** The sea: the zone's page ground. */
  water: string;
  /** Land, one tint up from the water, as a chart prints land above the soundings. */
  land: string;
  /** Buildings and built-up land, the next step up. */
  built: string;
  /** Major roads and other strong rules. */
  rule: string;
  /** Minor roads, paths, boundaries' faint parts. */
  ruleFaint: string;
  /** Text: place names. */
  ink: string;
  /** Secondary text: districts, roads. */
  inkMuted: string;
  /** Water names (set in italic by the style). */
  waterInk: string;
  /** Vegetation, mixed lightly into the land. */
  green: string;
};

export const DEPTH_CHART: ChartPalette = {
  water: '#13415e',
  land: '#1c6089',
  built: '#2170a0',
  rule: '#5590b6',
  ruleFaint: '#28698f',
  ink: '#f5fafd',
  inkMuted: '#e2eff6',
  waterInk: '#d4f2fd',
  green: '#a6efc4',
};

/** The `--dl-*` token behind each palette role. */
export const CHART_TOKENS: Record<keyof ChartPalette, string> = {
  water: '--dl-color-bg',
  land: '--dl-color-surface',
  built: '--dl-color-surface-2',
  rule: '--dl-color-border-strong',
  ruleFaint: '--dl-color-border',
  ink: '--dl-color-text',
  inkMuted: '--dl-color-text-muted',
  waterInk: '--dl-color-accent',
  green: '--dl-color-success',
};

/** Parse `#rgb`, `#rrggbb` or `rgb(r, g, b)` into channels, or null for anything else. */
export function parseColour(value: string): [number, number, number] | null {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(v);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/** `a` with a share `t` of `b` mixed in, as `#rrggbb`. */
export function mixColour(a: string, b: string, t: number): string {
  const ca = parseColour(a) ?? [0, 0, 0];
  const cb = parseColour(b) ?? ca;
  return `#${ca
    .map((c, i) => Math.round(c + (cb[i] - c) * t))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;
}

/**
 * The palette from resolved token values (`read` returns a custom property's value, '' when
 * unset); any role it cannot read as a colour keeps its DEPTH default.
 */
export function chartPalette(read: (token: string) => string): ChartPalette {
  const out = { ...DEPTH_CHART };
  for (const role of Object.keys(CHART_TOKENS) as (keyof ChartPalette)[]) {
    const value = read(CHART_TOKENS[role]);
    const rgb = value ? parseColour(value) : null;
    if (rgb) out[role] = mixColour(value, value, 0);
  }
  return out;
}

/** The Protomaps flavor drawn as a Sea chart: flat land a step above the water, roads as rules. */
export function siteFlavor(palette: ChartPalette = DEPTH_CHART): Flavor {
  const { water, land, built, rule, ruleFaint, ink, inkMuted, waterInk, green } = palette;
  const tint = (t: number) => mixColour(land, built, t);
  const leafy = (t: number) => mixColour(land, green, t);
  const road = (t: number) => mixColour(ruleFaint, rule, t);
  return {
    ...DARK,
    background: water,
    earth: land,
    water,
    park_a: leafy(0.06),
    park_b: leafy(0.1),
    wood_a: leafy(0.08),
    wood_b: leafy(0.12),
    scrub_a: leafy(0.05),
    scrub_b: leafy(0.08),
    hospital: tint(0.3),
    industrial: tint(0.3),
    school: tint(0.3),
    aerodrome: tint(0.3),
    runway: road(0.5),
    zoo: leafy(0.08),
    military: tint(0.3),
    glacier: mixColour(land, ink, 0.15),
    sand: mixColour(land, ink, 0.06),
    beach: mixColour(land, ink, 0.1),
    buildings: built,
    pedestrian: tint(0.4),
    pier: road(0.6),
    tunnel_other_casing: land,
    tunnel_minor_casing: land,
    tunnel_link_casing: land,
    tunnel_major_casing: land,
    tunnel_highway_casing: land,
    tunnel_other: road(0),
    tunnel_minor: road(0),
    tunnel_link: road(0.2),
    tunnel_major: road(0.3),
    tunnel_highway: road(0.4),
    minor_service_casing: land,
    minor_casing: land,
    link_casing: land,
    major_casing_early: land,
    major_casing_late: land,
    highway_casing_early: land,
    highway_casing_late: land,
    other: road(0),
    minor_service: road(0),
    minor_a: road(0.2),
    minor_b: road(0.3),
    link: road(0.5),
    major: road(0.75),
    highway: rule,
    railway: road(0.4),
    boundaries: rule,
    bridges_other_casing: land,
    bridges_minor_casing: land,
    bridges_link_casing: land,
    bridges_major_casing: land,
    bridges_highway_casing: land,
    bridges_other: road(0),
    bridges_minor: road(0.3),
    bridges_link: road(0.5),
    bridges_major: road(0.75),
    bridges_highway: rule,
    ocean_label: waterInk,
    city_label: ink,
    city_label_halo: water,
    subplace_label: inkMuted,
    subplace_label_halo: water,
    roads_label_minor: inkMuted,
    roads_label_minor_halo: water,
    roads_label_major: inkMuted,
    roads_label_major_halo: water,
    state_label: inkMuted,
    state_label_halo: water,
    country_label: inkMuted,
    address_label: inkMuted,
    address_label_halo: water,
    pois: {
      blue: waterInk,
      green: green,
      lapis: waterInk,
      pink: inkMuted,
      red: inkMuted,
      slategray: inkMuted,
      tangerine: inkMuted,
      turquoise: waterInk,
    },
    landcover: {
      grassland: leafy(0.08),
      barren: mixColour(land, ink, 0.05),
      urban_area: tint(0.25),
      farmland: leafy(0.05),
      glacier: mixColour(land, ink, 0.15),
      scrub: leafy(0.07),
      forest: leafy(0.12),
    },
  };
}

/** Tile requests of the location picker's detail source; routed to the archive covering each tile. */
export const PICKER_DETAIL_PROTOCOL = 'dlpick';

/** The parts of `@protomaps/basemaps` the picker style needs, passed in so it loads lazily. */
type LayersFn = (source: string, flavor: Flavor, options: { lang: string }) => LayerLike[];
type LayerLike = { id: string; minzoom?: number } & Record<string, unknown>;

/**
 * The basemap style for the location picker, in Web Mercator. The planet archive
 * draws the world and the regional archives take over past `DETAIL_MIN_ZOOM`;
 * without a planet archive the country outlines (`outline`, GeoJSON) are the map
 * and the regional archives draw on top where they exist; with neither, the
 * outlines alone still let a pin be placed anywhere.
 */
export function pickerStyle({
  base,
  index,
  layers,
  outline,
  colours,
  palette,
}: {
  base: string;
  index: TileIndex | null;
  layers: LayersFn | null;
  outline: unknown;
  colours: { water: string; land: string; border: string };
  /** The chart inks for the basemap layers; the DEPTH zone when left out. */
  palette?: ChartPalette;
}) {
  const flavor = siteFlavor(palette);
  const world = index?.world && layers ? index.world : null;
  const detailZoom = index ? detailMaxZoom(index) : 0;
  const hasDetail = !!layers && !!index?.archives.length;
  const detailMin = world ? DETAIL_MIN_ZOOM : 0;
  const detailLayers =
    hasDetail && layers
      ? layers('detail', flavor, { lang: 'en' }).map((layer) => ({
          ...layer,
          id: `detail-${layer.id}`,
          minzoom: Math.max(layer.minzoom ?? 0, detailMin),
        }))
      : [];
  const outlineLayers = world
    ? []
    : [
        {
          id: 'outline-land',
          type: 'fill',
          source: 'outline',
          paint: { 'fill-color': colours.land },
        },
        {
          id: 'outline-border',
          type: 'line',
          source: 'outline',
          paint: { 'line-color': colours.border, 'line-width': 0.6 },
        },
      ];
  return {
    version: 8 as const,
    glyphs: `${base}/assets/fonts/{fontstack}/{range}.pbf`,
    ...(layers ? { sprite: `${base}/assets/sprites/v4/dark` } : {}),
    sources: {
      ...(world
        ? {
            protomaps: {
              type: 'vector' as const,
              url: `pmtiles://${base}/${world.file}`,
              attribution: index?.attribution ?? '',
            },
          }
        : { outline: { type: 'geojson' as const, data: outline } }),
      ...(hasDetail
        ? {
            detail: {
              type: 'vector' as const,
              tiles: [`${PICKER_DETAIL_PROTOCOL}://{z}/{x}/{y}`],
              minzoom: detailMin,
              maxzoom: detailZoom || 14,
              attribution: index?.attribution ?? '',
            },
          }
        : {}),
    },
    layers: [
      { id: 'picker-bg', type: 'background', paint: { 'background-color': colours.water } },
      ...outlineLayers,
      ...(world && layers ? layers('protomaps', flavor, { lang: 'en' }) : []),
      ...detailLayers,
    ],
  };
}
