import type { LandmarkCategory } from '../types';

/** Colours for one theme. All values are CSS colours (#rrggbb preferred). */
export interface StyleTheme {
  background: string;
  water: string;
  park: string;
  campusLanduse: string;
  building: string;
  buildingOutline: string;
  building3d: string;
  campusBuilding: string;
  campusBuilding3d: string;
  roadMajor: string;
  roadMinor: string;
  roadCasing: string;
  footway: string;
  shortcut: string;
  label: string;
  labelHalo: string;
  poiLabel: string;
  boundary: string;
  outsideMask: string;
  outsideMaskOpacity: number;
  route: string;
  routeCasing: string;
  userLocation: string;
  selection: string;
}

export interface CategoryStyle {
  color?: string;
  icon?: string;
  visible?: boolean;
}

export interface LayerVisibility {
  /** Points of interest from the base vector tiles (outside the campus). */
  basePois: boolean;
  /** Footpaths from the base vector tiles. */
  baseFootpaths: boolean;
  /** Building footprints from the base vector tiles (OpenStreetMap). */
  baseBuildings: boolean;
  roadLabels: boolean;
  placeLabels: boolean;
  boundary: boolean;
  outsideMask: boolean;
  campusBuildings: boolean;
  campusPaths: boolean;
  /** Curated KampusOne landmarks. */
  landmarks: boolean;
  /** Landmarks read live from OpenStreetMap. */
  osmLandmarks: boolean;
  /** Debug: the routing graph. */
  routingNetwork: boolean;
}

export interface StyleConfig {
  version: 1;
  name: string;
  themes: { light: StyleTheme; dark: StyleTheme };
  buildings: {
    /** Height (m) used when a building has no height or levels. */
    defaultHeight: number;
    extrusionOpacity: number;
  };
  labels: {
    landmarkSize: number;
    roadSize: number;
    placeSize: number;
    /** Labels for landmarks appear from this zoom. */
    landmarkMinZoom: number;
  };
  markers: {
    /** Marker diameter in CSS pixels. */
    size: number;
    categories: Partial<Record<LandmarkCategory, CategoryStyle>>;
  };
  layers: LayerVisibility;
  camera: {
    minZoom: number;
    maxZoom: number;
    maxPitch: number;
    /** Pitch used when switching to 3D. */
    pitch3d: number;
  };
}

export const LIGHT_THEME: StyleTheme = {
  background: '#f3f2ee',
  water: '#a8c8e3',
  park: '#d6e6cd',
  campusLanduse: '#eeebf3',
  building: '#e0ddd6',
  buildingOutline: '#cdc9c0',
  building3d: '#e4e1da',
  campusBuilding: '#d4cde8',
  campusBuilding3d: '#dcd5ef',
  roadMajor: '#ffffff',
  roadMinor: '#ffffff',
  roadCasing: '#d2cfc7',
  footway: '#9d998f',
  shortcut: '#d06a12',
  label: '#34332f',
  labelHalo: '#ffffff',
  poiLabel: '#6d6b65',
  boundary: '#5b3fa8',
  outsideMask: '#ffffff',
  outsideMaskOpacity: 0.4,
  route: '#1a73e8',
  routeCasing: '#0f4fae',
  userLocation: '#1a73e8',
  selection: '#1a73e8',
};

export const DARK_THEME: StyleTheme = {
  background: '#15171b',
  water: '#1d3145',
  park: '#1c2820',
  campusLanduse: '#1f1d27',
  building: '#292c32',
  buildingOutline: '#353941',
  building3d: '#2f333a',
  campusBuilding: '#3a3450',
  campusBuilding3d: '#443d5e',
  roadMajor: '#3a3e46',
  roadMinor: '#2f3238',
  roadCasing: '#1b1d21',
  footway: '#666a73',
  shortcut: '#e8913f',
  label: '#e6e4df',
  labelHalo: '#15171b',
  poiLabel: '#a19f99',
  boundary: '#a690f2',
  outsideMask: '#000000',
  outsideMaskOpacity: 0.35,
  route: '#5c9dff',
  routeCasing: '#1b4f9f',
  userLocation: '#5c9dff',
  selection: '#8ab4ff',
};

export const DEFAULT_STYLE_CONFIG: StyleConfig = {
  version: 1,
  name: 'KampusOne default',
  themes: { light: LIGHT_THEME, dark: DARK_THEME },
  buildings: { defaultHeight: 9, extrusionOpacity: 0.92 },
  labels: { landmarkSize: 12, roadSize: 11, placeSize: 13, landmarkMinZoom: 14 },
  markers: { size: 26, categories: {} },
  layers: {
    basePois: true,
    baseFootpaths: true,
    baseBuildings: true,
    roadLabels: true,
    placeLabels: true,
    boundary: true,
    outsideMask: true,
    campusBuildings: true,
    campusPaths: true,
    landmarks: true,
    osmLandmarks: true,
    routingNetwork: false,
  },
  camera: { minZoom: 12, maxZoom: 20, maxPitch: 75, pitch3d: 55 },
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Deep-merge a partial config over a base, ignoring values of the wrong type. */
function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(patch) || !isPlainObject(base)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) {
    const b = (base as Record<string, unknown>)[k];
    if (b === undefined) {
      // Open maps (category overrides) accept new keys.
      if (isPlainObject(v)) out[k] = v;
      continue;
    }
    if (isPlainObject(b)) out[k] = deepMerge(b, v);
    else if (typeof v === typeof b) out[k] = v;
  }
  return out as T;
}

/** Merge a (possibly partial or older) style config over the defaults. */
export function resolveStyleConfig(input?: unknown, base: StyleConfig = DEFAULT_STYLE_CONFIG): StyleConfig {
  const merged = deepMerge(base, input);
  merged.version = 1;
  return merged;
}
