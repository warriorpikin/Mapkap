/**
 * Core types for the KampusOne mapping engine.
 *
 * The engine is deliberately free of DOM, React and MapLibre imports so the
 * same code can run in the Next.js web app, in React Native and in Node scripts.
 * Rendering is done by platform adapters that consume these types.
 */

// ---------------------------------------------------------------------------
// Minimal GeoJSON types (kept local so the engine has zero dependencies)
// ---------------------------------------------------------------------------

/** [longitude, latitude] — GeoJSON order. */
export type Position = [number, number];

export interface PointGeometry {
  type: 'Point';
  coordinates: Position;
}
export interface LineStringGeometry {
  type: 'LineString';
  coordinates: Position[];
}
export interface PolygonGeometry {
  type: 'Polygon';
  coordinates: Position[][];
}
export interface MultiPolygonGeometry {
  type: 'MultiPolygon';
  coordinates: Position[][][];
}
export type Geometry =
  | PointGeometry
  | LineStringGeometry
  | PolygonGeometry
  | MultiPolygonGeometry;

export interface Feature<G extends Geometry = Geometry, P = Record<string, unknown>> {
  type: 'Feature';
  id?: string | number;
  geometry: G;
  properties: P;
}

export interface FeatureCollection<G extends Geometry = Geometry, P = Record<string, unknown>> {
  type: 'FeatureCollection';
  features: Feature<G, P>[];
}

/** [west, south, east, north] */
export type BBox = [number, number, number, number];

export interface LngLat {
  lng: number;
  lat: number;
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

/**
 * - `verified`   – confirmed on the ground (or from an authoritative source) by a KampusOne maintainer.
 * - `unverified` – added to the KampusOne dataset but not yet confirmed.
 * - `osm`        – read live from OpenStreetMap; community data that KampusOne has not reviewed.
 */
export type VerificationStatus = 'verified' | 'unverified' | 'osm';

export interface Verification {
  status: VerificationStatus;
  /** Where the information came from, e.g. "Site survey", "OpenStreetMap way/123", "GPS trace". */
  source?: string;
  /** Who verified it (GitHub handle or name). */
  verifiedBy?: string;
  /** ISO date. */
  verifiedAt?: string;
  notes?: string;
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export type LandmarkCategory =
  | 'faculty'
  | 'department'
  | 'lecture_hall'
  | 'laboratory'
  | 'library'
  | 'hostel'
  | 'food'
  | 'atm_bank'
  | 'gate'
  | 'shuttle_park'
  | 'admin'
  | 'sports'
  | 'medical'
  | 'religious'
  | 'shop'
  | 'parking'
  | 'other';

// ---------------------------------------------------------------------------
// Campus dataset (the curated, version-controlled KampusOne data)
// ---------------------------------------------------------------------------

/** What a feature in a campus dataset represents. */
export type CampusFeatureKind = 'landmark' | 'building' | 'path' | 'boundary';

/**
 * Path kinds used by the routing engine.
 * - `footway`  – an established footpath / walkway.
 * - `shortcut` – an informal pedestrian shortcut students actually use.
 * - `road`     – a road that vehicles can use (pedestrians can too).
 * - `steps`    – stairs.
 */
export type PathKind = 'footway' | 'shortcut' | 'road' | 'steps';

export interface CampusFeatureProperties {
  /** Stable id, e.g. "lm_8f3k2a". */
  id: string;
  kind: CampusFeatureKind;
  name?: string;
  /** Alternative names / abbreviations used for search (e.g. "LT1", "Ekosodin gate"). */
  aliases?: string[];
  category?: LandmarkCategory;
  description?: string;
  /** Image URLs (absolute, or relative to the data base URL). */
  photos?: string[];
  /** Free-form extra info shown in the place panel: opening hours, phone, floor… */
  info?: Record<string, string>;
  /** Building height in metres (buildings only). */
  height?: number;
  /** Number of floors (buildings only). Used when `height` is missing. */
  levels?: number;
  /** Base height in metres (buildings only). */
  minHeight?: number;
  /** Path kind (paths only). */
  pathKind?: PathKind;
  /** Whether vehicles may use this path (paths only). Defaults: road → true, others → false. */
  vehicles?: boolean;
  /** One-way for vehicles, in drawing direction (paths only). */
  oneway?: boolean;
  /** Optional per-feature colour override (#rrggbb). */
  color?: string;
  /** Optional per-feature icon override (icon key, see icons/). */
  icon?: string;
  /** Link back to an OpenStreetMap object this feature was adopted from, e.g. "way/123456". */
  osmRef?: string;
  verification: Verification;
  /** ISO timestamp of the last edit. */
  updatedAt?: string;
}

export type CampusFeature = Feature<Geometry, CampusFeatureProperties>;
export type CampusDataset = FeatureCollection<Geometry, CampusFeatureProperties>;

// ---------------------------------------------------------------------------
// Landmarks (normalised view used by search, panels and routing)
// ---------------------------------------------------------------------------

export type LandmarkSource = 'kampusone' | 'osm';

export interface Landmark {
  id: string;
  name: string;
  aliases: string[];
  category: LandmarkCategory;
  /** Point used for labels, search results and routing. */
  coordinate: Position;
  /** Footprint, if the landmark is a building. */
  footprint?: PolygonGeometry | MultiPolygonGeometry;
  description?: string;
  photos: string[];
  info: Record<string, string>;
  verification: Verification;
  source: LandmarkSource;
  osmRef?: string;
  campusId: string;
}

// ---------------------------------------------------------------------------
// University registry
// ---------------------------------------------------------------------------

export type AnchorPrecision = 'verified' | 'approximate' | 'town';

/** A location used to find the campus. Never treated as a verified campus position. */
export interface CampusAnchor {
  lat: number;
  lng: number;
  precision: AnchorPrecision;
  /** Citation for the coordinate. */
  source: string;
  note?: string;
}

export interface CameraConfig {
  center?: Position;
  zoom?: number;
  pitch?: number;
  bearing?: number;
  minZoom?: number;
  maxZoom?: number;
}

export interface CampusOsmConfig {
  /** Case-insensitive regular expression matched against OSM `name`, `alt_name`, `short_name`, `official_name`. */
  match: string;
  /** Radius (metres) around the anchor to look for the campus polygon. */
  searchRadiusM?: number;
  /** Optional explicit OSM object for the campus boundary, e.g. "way/123" or "relation/456". */
  boundaryRef?: string;
}

export interface CampusConfig {
  id: string;
  name: string;
  isMain?: boolean;
  anchor?: CampusAnchor;
  osm?: CampusOsmConfig;
  camera?: CameraConfig;
  /** Path (relative to data base URL) of the curated campus GeoJSON. */
  dataset?: string;
  /** Optional committed OSM snapshot (relative to data base URL) produced by scripts/snapshot-osm.mjs. */
  osmSnapshot?: string;
  notes?: string;
  /** Id of this campus in the Campus One app. Without one, the campus is not in the app yet. */
  platformId?: string;
  /** What the app shows for this campus now. */
  live?: { places: number; paths: number };
}

export interface UniversityConfig {
  id: string;
  name: string;
  shortName: string;
  city?: string;
  state?: string;
  ownership?: 'federal' | 'state' | 'private';
  website?: string;
  /** e.g. "primary-development", "planned". Free text shown on the directory. */
  status?: string;
  defaultCampus: string;
  campuses: CampusConfig[];
  /** Optional style config (relative to data base URL) overriding the default theme. */
  style?: string;
  notes?: string;
  /** Id of this school in the Campus One app. */
  platformId?: string;
}

export interface UniversityRegistry {
  version: number;
  universities: UniversityConfig[];
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

export type TravelMode = 'walk' | 'drive';

export interface RouteStep {
  instruction: string;
  /** Metres covered by this step. */
  distance: number;
  /** Seconds. */
  duration: number;
  /** Where the manoeuvre happens. */
  coordinate: Position;
  maneuver: 'depart' | 'continue' | 'slight-left' | 'left' | 'sharp-left' | 'slight-right' | 'right' | 'sharp-right' | 'u-turn' | 'arrive';
  wayName?: string;
}

export interface Route {
  mode: TravelMode;
  coordinates: Position[];
  /** Metres. */
  distance: number;
  /** Seconds. */
  duration: number;
  steps: RouteStep[];
  /** Share of the distance on footpaths/shortcuts (walking only). */
  footpathShare: number;
  /** Metres walked from the start point to the network and from the network to the destination. */
  offNetwork: { start: number; end: number };
}

export type RouteResult =
  | { ok: true; route: Route }
  | { ok: false; reason: 'no-network' | 'no-path' | 'too-far-from-network'; straightLine: { distance: number; duration: number } };
