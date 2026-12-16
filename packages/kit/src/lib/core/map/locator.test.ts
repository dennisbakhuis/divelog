import { describe, expect, it } from 'vitest';
import {
  absoluteTilesBase,
  archiveFor,
  archiveForTile,
  chartPalette,
  DEPTH_CHART,
  mixColour,
  parseColour,
  siteFlavor,
  detailMaxZoom,
  minZoomFor,
  startZoom,
  tileBounds,
  type TileIndex,
} from './locator.js';

const index: TileIndex = {
  attribution: '© OpenStreetMap contributors · Protomaps',
  archives: [
    { file: 'benelux.pmtiles', bbox: [3.5, 50.4, 7.0, 52.9], maxzoom: 14 },
    { file: 'zeeland.pmtiles', bbox: [3.6, 51.4, 4.2, 51.8], maxzoom: 15 },
    { file: 'bonaire.pmtiles', bbox: [-68.5, 11.9, -68.1, 12.4], maxzoom: 15 },
  ],
};

describe('archiveFor', () => {
  it('prefers the smallest archive that contains the point', () => {
    expect(archiveFor(index, 51.6, 3.9)?.file).toBe('zeeland.pmtiles');
    expect(archiveFor(index, 52.3, 6.6)?.file).toBe('benelux.pmtiles');
    expect(archiveFor(index, 12.1, -68.3)?.file).toBe('bonaire.pmtiles');
  });

  it('returns null for a point outside every archive', () => {
    expect(archiveFor(index, 27.8, 33.9)).toBeNull();
  });
});

describe('archiveForTile', () => {
  it('maps a tile to lon/lat bounds', () => {
    expect(tileBounds(0, 0, 0)).toEqual([
      -180,
      expect.closeTo(-85.05, 1),
      180,
      expect.closeTo(85.05, 1),
    ]);
    const [w, s, e, n] = tileBounds(8, 130, 85);
    expect(w).toBeCloseTo(2.81, 1);
    expect(e).toBeCloseTo(4.22, 1);
    expect(s).toBeCloseTo(50.74, 1);
    expect(n).toBeCloseTo(51.62, 1);
  });

  it('picks the smallest archive overlapping the tile that reaches its zoom', () => {
    expect(archiveForTile(index, 8, 130, 85)?.file).toBe('zeeland.pmtiles');
    expect(archiveForTile(index, 8, 131, 85)?.file).toBe('benelux.pmtiles');
    expect(archiveForTile(index, 15, 16738, 10883)?.file).toBe('zeeland.pmtiles');
    expect(archiveForTile(index, 15, 16900, 10800)).toBeNull();
    expect(archiveForTile(index, 8, 151, 103)).toBeNull();
    expect(detailMaxZoom(index)).toBe(14);
    expect(detailMaxZoom({ ...index, archives: [] })).toBe(0);
  });
});

describe('startZoom', () => {
  it('goes closer for small enclosed sites and wider for open water', () => {
    expect(startZoom('pool')).toBeGreaterThan(startZoom('cave'));
    expect(startZoom('cave')).toBeGreaterThan(startZoom('lake'));
    expect(startZoom('lake')).toBeGreaterThan(startZoom('wreck'));
    expect(startZoom('something new')).toBe(14);
  });
});

describe('minZoomFor', () => {
  it('lets a small archive zoom out less than a large one, within limits', () => {
    expect(minZoomFor([3.5, 50.4, 7.0, 52.9])).toBe(6);
    expect(minZoomFor([-68.5, 11.9, -68.1, 12.4])).toBe(9);
    expect(minZoomFor([0, 0, 0.0001, 0.0001])).toBe(12);
    expect(minZoomFor([-180, -85, 180, 85])).toBe(3);
  });
});

describe('absoluteTilesBase', () => {
  it('prefixes a site-relative base with the origin', () => {
    expect(absoluteTilesBase('/media/tiles', 'http://localhost:5373')).toBe(
      'http://localhost:5373/media/tiles',
    );
  });

  it('keeps an absolute base', () => {
    expect(absoluteTilesBase('https://tiles.example.org', 'http://localhost')).toBe(
      'https://tiles.example.org',
    );
  });
});

describe('chart palette', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = parseColour(hex)!.map((c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it('reads colours in hex and rgb form and mixes them', () => {
    expect(parseColour('#abc')).toEqual([170, 187, 204]);
    expect(parseColour(' rgb(1, 2, 3) ')).toEqual([1, 2, 3]);
    expect(parseColour('oklch(50% 0.1 200)')).toBeNull();
    expect(mixColour('#000000', '#ffffff', 0.5)).toBe('#808080');
  });

  it('takes the zone tokens and keeps the depth default for anything unreadable', () => {
    const tokens: Record<string, string> = {
      '--dl-color-bg': '#f8fbfc',
      '--dl-color-text': 'rgb(13, 34, 51)',
      '--dl-color-surface': 'oklch(90% 0.02 230)',
    };
    const palette = chartPalette((t) => tokens[t] ?? '');
    expect(palette.water).toBe('#f8fbfc');
    expect(palette.ink).toBe('#0d2233');
    expect(palette.land).toBe(DEPTH_CHART.land);
  });

  it('draws the basemap in the palette', () => {
    const flavor = siteFlavor(DEPTH_CHART);
    expect(flavor.water).toBe(DEPTH_CHART.water);
    expect(flavor.earth).toBe(DEPTH_CHART.land);
    expect(flavor.city_label_halo).toBe(DEPTH_CHART.water);
    expect(siteFlavor().background).toBe(DEPTH_CHART.water);
  });

  it('keeps every label at 4.5:1 or better against its halo and the land', () => {
    const flavor = siteFlavor();
    const labels = [
      flavor.city_label,
      flavor.subplace_label,
      flavor.roads_label_major,
      flavor.roads_label_minor,
      flavor.state_label,
      flavor.address_label,
    ];
    for (const ink of labels) {
      expect(contrast(ink, flavor.city_label_halo)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink, flavor.earth)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(flavor.ocean_label, flavor.water)).toBeGreaterThanOrEqual(4.5);
  });
});
