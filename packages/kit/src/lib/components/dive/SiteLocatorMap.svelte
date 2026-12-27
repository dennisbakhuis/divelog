<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import type { LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
  import type { NearbySite } from '#lib/core/dive/types.js';
  import {
    absoluteTilesBase,
    archiveFor,
    chartPalette,
    minZoomFor,
    siteFlavor,
    startZoom,
    type TileIndex,
  } from '#lib/core/map/locator.js';
  import 'maplibre-gl/dist/maplibre-gl.css';
  import '#lib/styles/maplibre.css';
  import { mapWorkerUrl } from '#lib/components/map-worker.js';
  import { getDivelog } from '#lib/core/dive/context.js';

  const { urls } = getDivelog();

  let {
    lat,
    lon,
    name,
    siteType,
    access = null,
    nearby = [],
    children,
  }: {
    lat: number;
    lon: number;
    name: string;
    siteType: string;
    access?: { lat: number; lon: number } | null;
    nearby?: NearbySite[];
    /** Shown until the map has drawn, and for good when no tiles cover the site. */
    children?: Snippet;
  } = $props();

  let container: HTMLDivElement | undefined = $state();
  let ready = $state(false);

  // Names of lakes, seas and islands sit on one point; these let one step aside from the pins.
  const AREA_NAMES = new Set(['water_label_lakes', 'water_label_ocean', 'earth_label_islands']);
  // The pins' footprint in pixels (the 16 px site mark and its ring), and how far a name steps
  // aside in ems: clear of it, with MapLibre's 2 px padding on the pin and on the text.
  const PIN_SPACE = 22;
  const NAME_OFFSET = 1.5;

  /** The basemap, with names of water and islands free to move off the pins rather than vanish. */
  function basemap(all: LayerSpecification[]): LayerSpecification[] {
    return all.map((layer) =>
      layer.type === 'symbol' && AREA_NAMES.has(layer.id)
        ? {
            ...layer,
            layout: {
              ...layer.layout,
              'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
              'text-radial-offset': NAME_OFFSET,
            },
          }
        : layer,
    );
  }

  function pin(className: string, title: string): HTMLDivElement {
    const el = document.createElement('div');
    el.className = className;
    el.title = title;
    return el;
  }

  function nearbyPin(other: NearbySite): HTMLAnchorElement {
    const el = document.createElement('a');
    el.className = 'nearby-pin';
    el.href = urls.site(other.slug);
    el.title = `${other.name} · ${other.distance_km} km`;
    const dot = document.createElement('i');
    const label = document.createElement('span');
    label.textContent = other.name;
    el.append(dot, label);
    return el;
  }

  onMount(() => {
    let map: MapLibreMap | undefined;
    let cancelled = false;

    (async () => {
      const [maplibre, { Protocol }, { layers }, index] = await Promise.all([
        import('maplibre-gl'),
        import('pmtiles'),
        import('@protomaps/basemaps'),
        fetch(urls.tiles('index.json'), { cache: 'no-cache' }).then((r) =>
          r.ok ? (r.json() as Promise<TileIndex>) : null,
        ),
      ]);
      if (cancelled || !container || !index) return;
      const archive = archiveFor(index, lat, lon);
      if (!archive) return;

      const workerUrl = mapWorkerUrl();
      if (workerUrl) maplibre.setWorkerUrl(workerUrl);
      maplibre.addProtocol('pmtiles', new Protocol().tile);
      const base = absoluteTilesBase(urls.tilesBase, location.origin);
      // Paint cannot read CSS variables: resolve the zone's tokens on the map element.
      const style = getComputedStyle(container);
      const read = (token: string) => style.getPropertyValue(token).trim();
      const palette = chartPalette(read);
      const instance = new maplibre.Map({
        container,
        style: {
          version: 8,
          glyphs: `${base}/assets/fonts/{fontstack}/{range}.pbf`,
          sprite: `${base}/assets/sprites/v4/dark`,
          sources: {
            protomaps: {
              type: 'vector',
              url: `pmtiles://${base}/${archive.file}`,
              attribution: index.attribution,
            },
          },
          layers: basemap(layers('protomaps', siteFlavor(palette), { lang: 'en' })),
        },
        center: [lon, lat],
        zoom: startZoom(siteType),
        minZoom: minZoomFor(archive.bbox),
        maxZoom: 18,
        maxBounds: archive.bbox,
        cooperativeGestures: true,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
      map = instance;
      instance.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
      instance.addControl(new maplibre.ScaleControl({ unit: 'metric' }), 'bottom-left');

      for (const other of nearby) {
        new maplibre.Marker({ element: nearbyPin(other) })
          .setLngLat([other.lon, other.lat])
          .addTo(instance);
      }
      if (access) {
        new maplibre.Marker({ element: pin('entry-pin', 'Entry point') })
          .setLngLat([access.lon, access.lat])
          .addTo(instance);
      }
      new maplibre.Marker({ element: pin('site-pin', name) }).setLngLat([lon, lat]).addTo(instance);

      instance.on('load', () => {
        // The pins are HTML markers, which map labels cannot see. An empty icon under each one,
        // in the top layer, is placed first and keeps every basemap label clear of it.
        instance.addImage('pin-space', {
          width: PIN_SPACE,
          height: PIN_SPACE,
          data: new Uint8Array(PIN_SPACE * PIN_SPACE * 4),
        });
        instance.addSource('pins', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: [[lon, lat], ...(access ? [[access.lon, access.lat]] : [])].map(
              (coordinates) => ({
                type: 'Feature',
                properties: {},
                geometry: { type: 'Point', coordinates },
              }),
            ),
          },
        });
        instance.addLayer({
          id: 'pin-space',
          type: 'symbol',
          source: 'pins',
          layout: { 'icon-image': 'pin-space', 'icon-allow-overlap': true },
        });
        if (access) {
          instance.addSource('access', {
            type: 'geojson',
            data: {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: [
                  [access.lon, access.lat],
                  [lon, lat],
                ],
              },
            },
          });
          instance.addLayer({
            id: 'access-line',
            type: 'line',
            source: 'access',
            paint: {
              'line-color': read('--dl-color-accent') || palette.waterInk,
              'line-width': 2,
              'line-dasharray': [2, 2],
            },
          });
        }
        ready = true;
      });

      // An offshore wreck at the default zoom is a dot on empty water: back out
      // until some land or a reef gives the position meaning.
      const ensureContext = () => {
        const context = instance
          .queryRenderedFeatures()
          .filter((f) => !f.layer.id.startsWith('water') && f.layer.id !== 'pin-space');
        if (instance.getZoom() <= 9 || context.length >= 4) return;
        instance.zoomTo(instance.getZoom() - 1, { duration: 0 });
        instance.once('idle', ensureContext);
      };
      instance.once('idle', ensureContext);
    })().catch(() => {
      // Tiles unavailable: the fallback stays.
    });

    return () => {
      cancelled = true;
      map?.remove();
    };
  });
</script>

<div class={['locator ml', { ready }]}>
  <div class="canvas" bind:this={container} role="region" aria-label="Map of {name}"></div>
  {#if !ready}
    <div class="fallback">{@render children?.()}</div>
  {/if}
</div>

<style>
  .locator {
    position: relative;
    height: 100%;
    min-height: 340px;
    border-radius: inherit;
    overflow: hidden;
    background: var(--dl-color-bg-elevated);
  }
  .canvas,
  .fallback {
    position: absolute;
    inset: 0;
  }
  .canvas {
    opacity: 0;
    transition: opacity 0.4s ease;
  }
  .ready .canvas {
    opacity: 1;
  }
  .fallback {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 8px;
  }
  .fallback :global(svg) {
    width: 100%;
    height: auto;
    max-height: 100%;
  }

  /* The site is where the reader is: the "you are here" mark, ringed in the ground colour. */
  .locator :global(.site-pin) {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--dl-color-accent2);
    border: 2px solid var(--dl-color-bg);
    outline: var(--dl-rule-ink) solid var(--dl-color-accent2);
  }
  .locator :global(.entry-pin) {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: var(--dl-color-accent);
    border: 2px solid var(--dl-color-bg);
  }
  .locator :global(.nearby-pin) {
    display: flex;
    align-items: center;
    gap: 5px;
    text-decoration: none;
    color: var(--dl-color-text-muted);
    font-size: var(--dl-text-micro);
    white-space: nowrap;
    transform: translateX(3px);
  }
  .locator :global(.nearby-pin i) {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--dl-color-text-muted);
    border: 1.5px solid var(--dl-color-bg);
    flex: none;
  }
  .locator :global(.nearby-pin span) {
    display: none;
    padding: 2px 7px;
    border-radius: var(--dl-radius-sm);
    background: var(--dl-color-bg-elevated);
    border: var(--dl-rule-hair) solid var(--dl-color-border-strong);
  }
  .locator :global(.nearby-pin:hover),
  .locator :global(.nearby-pin:focus-visible) {
    color: var(--dl-color-text);
    z-index: 2;
  }
  .locator :global(.nearby-pin:hover span),
  .locator :global(.nearby-pin:focus-visible span) {
    display: inline;
  }
</style>
