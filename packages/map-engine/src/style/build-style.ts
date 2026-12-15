/**
 * Builds a MapLibre style document (style spec v8) from a StyleConfig.
 *
 * The result is plain JSON, so it works with MapLibre GL JS on the web and with
 * @maplibre/maplibre-react-native on mobile. Base map data comes from
 * OpenFreeMap (OpenMapTiles schema, © OpenStreetMap contributors).
 */
import { CATEGORIES } from '../data/categories';
import type { MultiPolygonGeometry, PolygonGeometry, Position } from '../types';
import type { StyleConfig, StyleTheme } from './style-config';

export type ThemeName = 'light' | 'dark';
export type Basemap = 'vector' | 'satellite';

export interface SatelliteSource {
  /** XYZ raster template(s), e.g. https://example.com/{z}/{x}/{y}.jpg */
  tiles: string[];
  attribution: string;
  maxzoom?: number;
  tileSize?: number;
}

export interface BuildStyleOptions {
  theme: ThemeName;
  threeD: boolean;
  basemap?: Basemap;
  satellite?: SatelliteSource | null;
  /** TileJSON URL of an OpenMapTiles-schema vector source. */
  vectorTilesUrl?: string;
  glyphs?: string;
  /** The campus outline: base-map POIs inside it are hidden (curated landmarks replace them). */
  focusArea?: PolygonGeometry | MultiPolygonGeometry | null;
  /** Include the Studio's drawing layers. */
  editor?: boolean;
  /**
   * Data to embed in the overlay sources. Renderers that cannot update a source
   * in place (e.g. React Native's mapStyle prop) rebuild the style with fresh data;
   * MapLibre diffs the change.
   */
  overlayData?: Partial<Record<(typeof OVERLAY_SOURCES)[keyof typeof OVERLAY_SOURCES], unknown>>;
}

export const DEFAULT_VECTOR_TILES = 'https://tiles.openfreemap.org/planet';
export const DEFAULT_GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
export const FONT_REGULAR = ['Noto Sans Regular'];
export const FONT_BOLD = ['Noto Sans Bold'];

/** Ids of the GeoJSON sources the engine expects adapters to fill. */
export const OVERLAY_SOURCES = {
  boundary: 'k1-boundary',
  mask: 'k1-mask',
  buildings: 'k1-buildings',
  osmFootprints: 'k1-osm-footprints',
  paths: 'k1-paths',
  landmarks: 'k1-landmarks',
  route: 'k1-route',
  routePoints: 'k1-route-points',
  selection: 'k1-selection',
  user: 'k1-user',
  network: 'k1-network',
  draw: 'k1-draw',
} as const;

/** Layers that can be clicked to select something. */
export const INTERACTIVE_LAYERS = ['k1-landmarks', 'k1-buildings-fill', 'k1-buildings-3d', 'k1-osm-footprints-hit', 'k1-paths-hit'];

type Expr = unknown[];
export interface LayerSpec {
  id: string;
  type: 'background' | 'fill' | 'line' | 'symbol' | 'circle' | 'fill-extrusion' | 'raster';
  source?: string;
  'source-layer'?: string;
  filter?: unknown;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
  minzoom?: number;
  maxzoom?: number;
}
export interface StyleSpec {
  version: 8;
  name?: string;
  glyphs?: string;
  sources: Record<string, unknown>;
  layers: LayerSpec[];
}

const EMPTY_FC = { type: 'FeatureCollection', features: [] };
const vis = (on: boolean) => (on ? 'visible' : 'none');

function lineWidth(stops: Array<[number, number]>): Expr {
  return ['interpolate', ['exponential', 1.6], ['zoom'], ...stops.flat()];
}

/** icon-image expression: k1-<icon>-<hex>-<variant>, honouring per-feature overrides. */
export function markerIconExpression(config: StyleConfig): Expr {
  const iconMatch: unknown[] = ['match', ['get', 'category']];
  const colorMatch: unknown[] = ['match', ['get', 'category']];
  for (const c of CATEGORIES) {
    const o = config.markers.categories[c.id] ?? {};
    iconMatch.push(c.id, o.icon ?? c.icon);
    colorMatch.push(c.id, (o.color ?? c.color).replace('#', '').toLowerCase());
  }
  iconMatch.push('dot');
  colorMatch.push('5f6b7a');
  return [
    'concat',
    'k1-',
    ['coalesce', ['get', 'icon'], iconMatch],
    '-',
    ['coalesce', ['get', 'colorHex'], colorMatch],
    '-',
    ['get', 'variant'],
  ];
}

/** World polygon with the campus cut out, used to dim the surroundings. */
export function outsideMask(area: PolygonGeometry | MultiPolygonGeometry): PolygonGeometry {
  const world: Position[] = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  const holes = area.type === 'Polygon' ? [area.coordinates[0]] : area.coordinates.map((p) => p[0]);
  return { type: 'Polygon', coordinates: [world, ...holes.map((h) => h.slice().reverse())] };
}

export function buildMapStyle(config: StyleConfig, opts: BuildStyleOptions): StyleSpec {
  const t: StyleTheme = config.themes[opts.theme];
  const L = config.layers;
  const sat = opts.basemap === 'satellite' && opts.satellite && opts.satellite.tiles.length > 0;
  const threeD = opts.threeD;

  const sources: Record<string, unknown> = {
    openmaptiles: { type: 'vector', url: opts.vectorTilesUrl ?? DEFAULT_VECTOR_TILES },
  };
  if (sat && opts.satellite) {
    sources.satellite = {
      type: 'raster',
      tiles: opts.satellite.tiles,
      tileSize: opts.satellite.tileSize ?? 256,
      maxzoom: opts.satellite.maxzoom ?? 19,
      attribution: opts.satellite.attribution,
    };
  }
  for (const id of Object.values(OVERLAY_SOURCES)) {
    if (id === OVERLAY_SOURCES.draw && !opts.editor) continue;
    sources[id] = { type: 'geojson', data: opts.overlayData?.[id] ?? EMPTY_FC };
  }

  const labelHalo = sat ? 'rgba(0,0,0,0.75)' : t.labelHalo;
  const labelColor = sat ? '#ffffff' : t.label;
  const layers: LayerSpec[] = [];

  layers.push({ id: 'background', type: 'background', paint: { 'background-color': t.background } });
  if (sat) {
    layers.push({ id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-opacity': 1, 'raster-fade-duration': 100 } });
  }

  // ---- Land & water --------------------------------------------------------
  if (!sat) {
    layers.push({
      id: 'landcover',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landcover',
      filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass', 'farmland', 'wetland', 'scrub', 'forest']]],
      paint: { 'fill-color': t.park, 'fill-opacity': 0.55 },
    });
    layers.push({
      id: 'landuse-campus',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landuse',
      filter: ['in', ['get', 'class'], ['literal', ['university', 'college', 'school', 'hospital']]],
      paint: { 'fill-color': t.campusLanduse, 'fill-opacity': 0.9 },
    });
    layers.push({
      id: 'park',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'park',
      paint: { 'fill-color': t.park, 'fill-opacity': 0.8 },
    });
  }
  layers.push({
    id: 'water',
    type: 'fill',
    source: 'openmaptiles',
    'source-layer': 'water',
    paint: { 'fill-color': t.water, 'fill-opacity': sat ? 0 : 1 },
  });
  layers.push({
    id: 'waterway',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'waterway',
    paint: { 'line-color': t.water, 'line-width': lineWidth([[12, 0.5], [18, 4]]), 'line-opacity': sat ? 0 : 1 },
  });

  // ---- Roads ---------------------------------------------------------------
  const major = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];
  const minor = ['minor', 'service', 'track', 'busway'];
  const notTunnel = ['!=', ['get', 'brunnel'], 'tunnel'];
  const roadOpacity = sat ? 0.55 : 1;
  layers.push({
    id: 'road-minor-casing',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 13,
    filter: ['all', ['in', ['get', 'class'], ['literal', minor]], notTunnel],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': t.roadCasing, 'line-width': lineWidth([[13, 1], [16, 6], [20, 22]]), 'line-opacity': sat ? 0 : 1 },
  });
  layers.push({
    id: 'road-major-casing',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    filter: ['all', ['in', ['get', 'class'], ['literal', major]], notTunnel],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': t.roadCasing, 'line-width': lineWidth([[10, 1.5], [16, 11], [20, 34]]), 'line-opacity': sat ? 0 : 1 },
  });
  layers.push({
    id: 'road-minor',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 13,
    filter: ['all', ['in', ['get', 'class'], ['literal', minor]], notTunnel],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': t.roadMinor, 'line-width': lineWidth([[13, 0.5], [16, 4.5], [20, 19]]), 'line-opacity': roadOpacity },
  });
  layers.push({
    id: 'road-major',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    filter: ['all', ['in', ['get', 'class'], ['literal', major]], notTunnel],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': t.roadMajor, 'line-width': lineWidth([[10, 1], [16, 9], [20, 30]]), 'line-opacity': roadOpacity },
  });
  layers.push({
    id: 'footway',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    minzoom: 14,
    filter: ['==', ['get', 'class'], 'path'],
    layout: { 'line-join': 'round', visibility: vis(L.baseFootpaths) },
    paint: {
      'line-color': sat ? '#ffffff' : t.footway,
      'line-width': lineWidth([[14, 0.6], [17, 1.6], [20, 4]]),
      'line-dasharray': [2, 1.5],
      'line-opacity': sat ? 0.8 : 1,
    },
  });
  layers.push({
    id: 'rail',
    type: 'line',
    source: 'openmaptiles',
    'source-layer': 'transportation',
    filter: ['==', ['get', 'class'], 'rail'],
    paint: { 'line-color': t.footway, 'line-width': 1, 'line-dasharray': [3, 3] },
  });

  // ---- Base buildings (OpenStreetMap via vector tiles) -----------------------
  layers.push({
    id: 'building-flat',
    type: 'fill',
    source: 'openmaptiles',
    'source-layer': 'building',
    minzoom: 14,
    layout: { visibility: vis(L.baseBuildings && !threeD) },
    paint: {
      'fill-color': t.building,
      'fill-outline-color': t.buildingOutline,
      'fill-opacity': sat ? 0.15 : 1,
    },
  });
  layers.push({
    id: 'building-3d',
    type: 'fill-extrusion',
    source: 'openmaptiles',
    'source-layer': 'building',
    minzoom: 14,
    filter: ['!=', ['get', 'hide_3d'], true],
    layout: { visibility: vis(L.baseBuildings && threeD) },
    paint: {
      'fill-extrusion-color': t.building3d,
      'fill-extrusion-height': ['coalesce', ['get', 'render_height'], config.buildings.defaultHeight],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-opacity': sat ? 0.6 : config.buildings.extrusionOpacity,
    },
  });

  // ---- Campus focus ---------------------------------------------------------
  layers.push({
    id: 'k1-mask',
    type: 'fill',
    source: OVERLAY_SOURCES.mask,
    layout: { visibility: vis(L.outsideMask) },
    paint: { 'fill-color': t.outsideMask, 'fill-opacity': sat ? 0.25 : t.outsideMaskOpacity },
  });
  layers.push({
    id: 'k1-boundary-line',
    type: 'line',
    source: OVERLAY_SOURCES.boundary,
    layout: { visibility: vis(L.boundary), 'line-join': 'round' },
    paint: { 'line-color': t.boundary, 'line-width': lineWidth([[12, 1], [17, 2.5]]), 'line-opacity': 0.75 },
  });

  // ---- Curated KampusOne data ------------------------------------------------
  layers.push({
    id: 'k1-osm-footprints-hit',
    type: 'fill',
    source: OVERLAY_SOURCES.osmFootprints,
    minzoom: 14,
    paint: { 'fill-color': t.selection, 'fill-opacity': 0 },
  });
  layers.push({
    id: 'k1-buildings-fill',
    type: 'fill',
    source: OVERLAY_SOURCES.buildings,
    layout: { visibility: vis(L.campusBuildings && !threeD) },
    paint: {
      'fill-color': ['coalesce', ['get', 'color'], t.campusBuilding],
      'fill-outline-color': t.boundary,
      'fill-opacity': ['case', ['==', ['get', 'status'], 'verified'], 0.95, 0.7],
    },
  });
  layers.push({
    id: 'k1-buildings-3d',
    type: 'fill-extrusion',
    source: OVERLAY_SOURCES.buildings,
    layout: { visibility: vis(L.campusBuildings && threeD) },
    paint: {
      'fill-extrusion-color': ['coalesce', ['get', 'color'], t.campusBuilding3d],
      'fill-extrusion-height': ['coalesce', ['get', 'renderHeight'], config.buildings.defaultHeight],
      'fill-extrusion-base': ['coalesce', ['get', 'minHeight'], 0],
      'fill-extrusion-opacity': config.buildings.extrusionOpacity,
    },
  });
  layers.push({
    id: 'k1-paths-hit',
    type: 'line',
    source: OVERLAY_SOURCES.paths,
    layout: { visibility: vis(L.campusPaths) },
    paint: { 'line-color': '#000000', 'line-opacity': 0, 'line-width': 14 },
  });
  layers.push({
    id: 'k1-paths-road',
    type: 'line',
    source: OVERLAY_SOURCES.paths,
    filter: ['==', ['get', 'pathKind'], 'road'],
    layout: { visibility: vis(L.campusPaths), 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['coalesce', ['get', 'color'], t.roadMinor], 'line-width': lineWidth([[13, 1], [16, 5], [20, 20]]) },
  });
  layers.push({
    id: 'k1-paths-foot',
    type: 'line',
    source: OVERLAY_SOURCES.paths,
    filter: ['in', ['get', 'pathKind'], ['literal', ['footway', 'steps']]],
    layout: { visibility: vis(L.campusPaths), 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], sat ? '#ffffff' : t.footway],
      'line-width': lineWidth([[14, 1], [17, 2.2], [20, 5]]),
      'line-dasharray': [1.5, 1],
    },
  });
  layers.push({
    id: 'k1-paths-shortcut',
    type: 'line',
    source: OVERLAY_SOURCES.paths,
    filter: ['==', ['get', 'pathKind'], 'shortcut'],
    layout: { visibility: vis(L.campusPaths), 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], t.shortcut],
      'line-width': lineWidth([[14, 1.2], [17, 2.6], [20, 6]]),
      'line-dasharray': [1, 1.2],
    },
  });
  layers.push({
    id: 'k1-network',
    type: 'line',
    source: OVERLAY_SOURCES.network,
    layout: { visibility: vis(L.routingNetwork) },
    paint: {
      'line-color': ['case', ['all', ['get', 'walk'], ['get', 'drive']], '#2b7de9', ['get', 'drive'], '#8e44ad', ['==', ['get', 'source'], 'kampusone'], '#e67e22', '#27ae60'],
      'line-width': 2,
      'line-opacity': 0.85,
    },
  });

  // ---- Selection & route ----------------------------------------------------
  layers.push({
    id: 'k1-selection-fill',
    type: 'fill',
    source: OVERLAY_SOURCES.selection,
    filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]],
    paint: { 'fill-color': t.selection, 'fill-opacity': 0.18 },
  });
  layers.push({
    id: 'k1-selection-line',
    type: 'line',
    source: OVERLAY_SOURCES.selection,
    paint: { 'line-color': t.selection, 'line-width': 2.5 },
  });
  layers.push({
    id: 'k1-route-casing',
    type: 'line',
    source: OVERLAY_SOURCES.route,
    filter: ['==', ['get', 'role'], 'route'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': t.routeCasing, 'line-width': lineWidth([[12, 4], [16, 10], [20, 22]]) },
  });
  layers.push({
    id: 'k1-route-line',
    type: 'line',
    source: OVERLAY_SOURCES.route,
    filter: ['==', ['get', 'role'], 'route'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': t.route, 'line-width': lineWidth([[12, 2.5], [16, 7], [20, 16]]) },
  });
  layers.push({
    id: 'k1-route-connector',
    type: 'line',
    source: OVERLAY_SOURCES.route,
    filter: ['==', ['get', 'role'], 'connector'],
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': t.route, 'line-width': 3, 'line-dasharray': [0.5, 1.5] },
  });

  // ---- Labels ---------------------------------------------------------------
  layers.push({
    id: 'road-label',
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'transportation_name',
    minzoom: 14,
    layout: {
      visibility: vis(L.roadLabels),
      'symbol-placement': 'line',
      'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']],
      'text-font': FONT_REGULAR,
      'text-size': config.labels.roadSize,
      'text-max-angle': 30,
    },
    paint: { 'text-color': labelColor, 'text-halo-color': labelHalo, 'text-halo-width': 1.4 },
  });
  layers.push({
    id: 'place-label',
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'place',
    filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'village', 'suburb', 'quarter', 'neighbourhood']]],
    layout: {
      visibility: vis(L.placeLabels),
      'text-field': ['coalesce', ['get', 'name:latin'], ['get', 'name']],
      'text-font': FONT_BOLD,
      'text-size': ['match', ['get', 'class'], 'city', config.labels.placeSize + 4, 'town', config.labels.placeSize + 2, config.labels.placeSize],
      'text-max-width': 8,
    },
    paint: { 'text-color': labelColor, 'text-halo-color': labelHalo, 'text-halo-width': 1.6 },
  });
  const poiFilter: unknown[] = ['all', ['has', 'name'], ['<=', ['coalesce', ['get', 'rank'], 99], 40]];
  if (opts.focusArea) poiFilter.push(['!', ['within', { type: 'Feature', geometry: opts.focusArea, properties: {} }]]);
  layers.push({
    id: 'base-poi-label',
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'poi',
    minzoom: 15,
    filter: poiFilter,
    layout: {
      visibility: vis(L.basePois),
      'text-field': ['get', 'name'],
      'text-font': FONT_REGULAR,
      'text-size': config.labels.landmarkSize - 1,
      'text-max-width': 8,
    },
    paint: { 'text-color': sat ? '#f1f1f1' : t.poiLabel, 'text-halo-color': labelHalo, 'text-halo-width': 1.2 },
  });

  const visibleCats = Object.keys(Object.fromEntries(CATEGORIES.map((c) => [c.id, 1]))).filter(
    (id) => config.markers.categories[id as keyof typeof config.markers.categories]?.visible !== false,
  );
  const sources_: string[] = [];
  if (L.landmarks) sources_.push('kampusone');
  if (L.osmLandmarks) sources_.push('osm');
  layers.push({
    id: 'k1-landmarks',
    type: 'symbol',
    source: OVERLAY_SOURCES.landmarks,
    minzoom: config.labels.landmarkMinZoom - 1,
    filter: ['all', ['in', ['get', 'category'], ['literal', visibleCats]], ['in', ['get', 'source'], ['literal', sources_]]],
    layout: {
      'icon-image': markerIconExpression(config),
      'icon-size': config.markers.size / 26,
      'icon-allow-overlap': false,
      'symbol-sort-key': ['get', 'rank'],
      'text-field': ['step', ['zoom'], '', config.labels.landmarkMinZoom + 1, ['get', 'name']],
      'text-font': FONT_REGULAR,
      'text-size': config.labels.landmarkSize,
      'text-offset': [0, 1.15],
      'text-anchor': 'top',
      'text-max-width': 9,
      'text-optional': true,
    },
    paint: {
      'text-color': labelColor,
      'text-halo-color': labelHalo,
      'text-halo-width': 1.4,
      'icon-opacity': ['case', ['==', ['get', 'status'], 'osm'], 0.85, 1],
    },
  });

  // ---- Route endpoints & user location ---------------------------------------
  layers.push({
    id: 'k1-route-points',
    type: 'circle',
    source: OVERLAY_SOURCES.routePoints,
    paint: {
      'circle-radius': 7,
      'circle-color': ['case', ['==', ['get', 'role'], 'start'], '#ffffff', t.route],
      'circle-stroke-color': ['case', ['==', ['get', 'role'], 'start'], t.route, '#ffffff'],
      'circle-stroke-width': 3,
    },
  });
  layers.push({
    id: 'k1-user-accuracy',
    type: 'fill',
    source: OVERLAY_SOURCES.user,
    filter: ['==', ['get', 'role'], 'accuracy'],
    paint: { 'fill-color': t.userLocation, 'fill-opacity': 0.12, 'fill-outline-color': t.userLocation },
  });
  layers.push({
    id: 'k1-user-heading',
    type: 'symbol',
    source: OVERLAY_SOURCES.user,
    filter: ['all', ['==', ['get', 'role'], 'puck'], ['has', 'heading']],
    layout: {
      'icon-image': 'k1-heading',
      'icon-rotate': ['get', 'heading'],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  });
  layers.push({
    id: 'k1-user-puck',
    type: 'circle',
    source: OVERLAY_SOURCES.user,
    filter: ['==', ['get', 'role'], 'puck'],
    paint: { 'circle-radius': 7, 'circle-color': t.userLocation, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2.5 },
  });

  // ---- Studio drawing layers -------------------------------------------------
  if (opts.editor) {
    layers.push(
      {
        id: 'k1-draw-fill',
        type: 'fill',
        source: OVERLAY_SOURCES.draw,
        filter: ['all', ['==', ['get', 'role'], 'shape'], ['==', ['geometry-type'], 'Polygon']],
        paint: { 'fill-color': '#ff8c1a', 'fill-opacity': 0.18 },
      },
      {
        id: 'k1-draw-line',
        type: 'line',
        source: OVERLAY_SOURCES.draw,
        filter: ['all', ['==', ['get', 'role'], 'shape'], ['!=', ['geometry-type'], 'Point']],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ff8c1a', 'line-width': 2.5 },
      },
      {
        id: 'k1-draw-guide',
        type: 'line',
        source: OVERLAY_SOURCES.draw,
        filter: ['==', ['get', 'role'], 'guide'],
        paint: { 'line-color': '#ff8c1a', 'line-width': 1.5, 'line-dasharray': [2, 2] },
      },
      {
        id: 'k1-draw-midpoints',
        type: 'circle',
        source: OVERLAY_SOURCES.draw,
        filter: ['==', ['get', 'role'], 'midpoint'],
        paint: { 'circle-radius': 4, 'circle-color': '#ffffff', 'circle-stroke-color': '#ff8c1a', 'circle-stroke-width': 1.5, 'circle-opacity': 0.9 },
      },
      {
        id: 'k1-draw-vertices',
        type: 'circle',
        source: OVERLAY_SOURCES.draw,
        filter: ['==', ['get', 'role'], 'vertex'],
        paint: { 'circle-radius': 6, 'circle-color': '#ff8c1a', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 },
      },
    );
  }

  return {
    version: 8,
    name: config.name,
    glyphs: opts.glyphs ?? DEFAULT_GLYPHS,
    sources,
    layers,
  };
}
