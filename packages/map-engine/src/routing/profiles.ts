import type { CampusFeature, PathKind } from '../types';

/** How a way appears to the router. */
export type WayClass = 'footpath' | 'shortcut' | 'steps' | 'road';

export interface RoutableWay {
  coordinates: [number, number][];
  name?: string;
  wayClass: WayClass;
  walk: boolean;
  drive: boolean;
  /** 0 = both ways, 1 = only in drawing direction, -1 = only against it (vehicles only). */
  oneway: 0 | 1 | -1;
  /** Multiplier on walking cost. <1 makes the router prefer the way. */
  walkFactor: number;
  /** Duration multiplier for walking (steps are slower). */
  walkPace: number;
  /** Vehicle speed in km/h. */
  speedKmh: number;
  source: 'osm' | 'kampusone';
  ref: string;
}

export const WALK_SPEED_MS = 1.33; // ≈ 4.8 km/h, a normal walking pace

const FOOT_HIGHWAYS = new Set(['footway', 'path', 'pedestrian', 'cycleway', 'bridleway', 'corridor', 'track', 'steps', 'platform']);
const DRIVE_SPEEDS: Record<string, number> = {
  motorway: 80,
  trunk: 60,
  primary: 45,
  secondary: 40,
  tertiary: 35,
  unclassified: 25,
  residential: 25,
  road: 20,
  living_street: 10,
  service: 15,
  motorway_link: 50,
  trunk_link: 40,
  primary_link: 35,
  secondary_link: 30,
  tertiary_link: 25,
};
const SKIP = new Set(['construction', 'proposed', 'abandoned', 'razed', 'disused', 'raceway', 'elevator', 'bus_guideway']);
const NO = new Set(['no', 'private_no']);

function parseMaxspeed(v: string | undefined): number | null {
  if (!v) return null;
  const m = /^(\d+(?:\.\d+)?)\s*(mph)?/.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return m[2] ? n * 1.609 : n;
}

/**
 * Convert an OSM highway to a routable way. Campus roads are frequently tagged
 * `access=private`; students and staff are allowed on them, so only an explicit
 * `no` blocks routing.
 */
export function osmWayToRoutable(coords: [number, number][], tags: Record<string, string>, ref: string): RoutableWay | null {
  const h = tags.highway;
  if (!h || SKIP.has(h) || tags.area === 'yes' && h !== 'footway') return null;
  const access = tags.access;
  const footTag = tags.foot;
  const isFootway = FOOT_HIGHWAYS.has(h);
  const isDriveClass = h in DRIVE_SPEEDS;
  if (!isFootway && !isDriveClass) return null;

  let walk = h !== 'motorway' && h !== 'motorway_link' && h !== 'trunk' && h !== 'trunk_link';
  if (tags.sidewalk && tags.sidewalk !== 'no' && tags.sidewalk !== 'none') walk = true;
  if (access && NO.has(access)) walk = false;
  if (footTag === 'no') walk = false;
  if (footTag === 'yes' || footTag === 'designated' || footTag === 'permissive') walk = true;

  let drive = isDriveClass;
  if (access && NO.has(access)) drive = false;
  for (const k of ['motor_vehicle', 'motorcar', 'vehicle']) if (tags[k] === 'no') drive = false;
  if (h === 'track' && (tags.motor_vehicle === 'yes' || tags.motorcar === 'yes')) drive = true;

  if (!walk && !drive) return null;

  let oneway: 0 | 1 | -1 = 0;
  const ow = tags.oneway;
  if (ow === 'yes' || ow === '1' || ow === 'true' || tags.junction === 'roundabout') oneway = 1;
  else if (ow === '-1' || ow === 'reverse') oneway = -1;

  const wayClass: 'footpath' | 'steps' | 'road' = h === 'steps' ? 'steps' : isFootway ? 'footpath' : 'road';
  const busy = h === 'primary' || h === 'secondary' || h === 'trunk' || h === 'primary_link' || h === 'secondary_link';
  const walkFactor = wayClass === 'footpath' ? 0.9 : wayClass === 'steps' ? 1.2 : busy ? 1.15 : 1;

  return {
    coordinates: coords,
    name: tags.name ?? tags.ref,
    wayClass,
    walk,
    drive,
    oneway,
    walkFactor,
    walkPace: wayClass === 'steps' ? 1.6 : 1,
    speedKmh: parseMaxspeed(tags.maxspeed) ?? DRIVE_SPEEDS[h] ?? 15,
    source: 'osm',
    ref,
  };
}

const KIND_TO_CLASS: Record<PathKind, WayClass> = { footway: 'footpath', shortcut: 'shortcut', road: 'road', steps: 'steps' };

/** Convert a curated KampusOne path to a routable way. */
export function campusPathToRoutable(f: CampusFeature): RoutableWay | null {
  if (f.properties.kind !== 'path' || f.geometry.type !== 'LineString') return null;
  const kind = f.properties.pathKind ?? 'footway';
  const wayClass = KIND_TO_CLASS[kind];
  const drive = kind === 'road' ? f.properties.vehicles !== false : f.properties.vehicles === true;
  return {
    coordinates: f.geometry.coordinates,
    name: f.properties.name,
    wayClass,
    walk: true,
    drive,
    oneway: f.properties.oneway ? 1 : 0,
    // Curated shortcuts are what students actually walk: prefer them.
    walkFactor: wayClass === 'shortcut' ? 0.8 : wayClass === 'footpath' ? 0.85 : wayClass === 'steps' ? 1.2 : 1,
    walkPace: wayClass === 'steps' ? 1.6 : 1,
    speedKmh: 20,
    source: 'kampusone',
    ref: f.properties.id,
  };
}
