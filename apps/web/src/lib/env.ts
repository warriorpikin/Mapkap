import { DEFAULT_GLYPHS, DEFAULT_VECTOR_TILES, type SatelliteSource } from '@kampusone/map-engine';

// NEXT_PUBLIC_* variables must be referenced literally so Next.js can inline them.
const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export const env = {
  /** Where universities.json and the campus datasets live. */
  dataBaseUrl: process.env.NEXT_PUBLIC_DATA_BASE_URL || '/data',
  vectorTilesUrl: process.env.NEXT_PUBLIC_VECTOR_TILES_URL || DEFAULT_VECTOR_TILES,
  glyphsUrl: process.env.NEXT_PUBLIC_GLYPHS_URL || DEFAULT_GLYPHS,
  overpassEndpoints: list(process.env.NEXT_PUBLIC_OVERPASS_ENDPOINTS),
  repoUrl: process.env.NEXT_PUBLIC_REPO_URL || '',
  /** Google Maps Platform key with the Map Tiles API enabled (Realistic 3D view). */
  googleMapsKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || '',
  /** Cesium ion token: alternative route to Google Photorealistic 3D Tiles (ion asset 2275207). */
  cesiumIonToken: process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN || '',
  satellite: ((): SatelliteSource | null => {
    const tiles = list(process.env.NEXT_PUBLIC_SATELLITE_TILES);
    if (!tiles.length) return null;
    return {
      tiles,
      attribution: process.env.NEXT_PUBLIC_SATELLITE_ATTRIBUTION || 'Satellite imagery',
      maxzoom: Number(process.env.NEXT_PUBLIC_SATELLITE_MAXZOOM) || 19,
    };
  })(),
};

export const ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · ' +
  '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a> · ' +
  'Data <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';

/** True when the Realistic 3D view can load Google Photorealistic 3D Tiles. */
export const realisticAvailable = Boolean(env.googleMapsKey || env.cesiumIonToken);
