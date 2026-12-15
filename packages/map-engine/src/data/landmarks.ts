import { haversine, isPolygonal, polygonLabelPoint, representativePoint } from '../geo';
import type { CampusDataset, CampusFeature, Landmark, LandmarkCategory, Position } from '../types';
import { CATEGORY_BY_ID, categoryFromOsmTags, isLandmarkCategory } from './categories';
import type { OsmArea, OsmCampusData, OsmPoint } from './osm';

const OSM_INFO_KEYS: Array<[string, string]> = [
  ['opening_hours', 'Opening hours'],
  ['phone', 'Phone'],
  ['contact:phone', 'Phone'],
  ['website', 'Website'],
  ['contact:website', 'Website'],
  ['operator', 'Operator'],
  ['building:levels', 'Floors'],
  ['wheelchair', 'Wheelchair access'],
  ['addr:street', 'Street'],
  ['ref', 'Reference'],
];

function osmInfo(tags: Record<string, string>): Record<string, string> {
  const info: Record<string, string> = {};
  for (const [k, label] of OSM_INFO_KEYS) if (tags[k] && !info[label]) info[label] = tags[k];
  return info;
}

function osmName(tags: Record<string, string>, category: LandmarkCategory): string | null {
  const name = tags.name ?? tags['name:en'] ?? tags.official_name;
  if (name) return name;
  if (category === 'gate') return 'Gate';
  if (category === 'atm_bank' && tags.amenity === 'atm') return tags.operator ? `${tags.operator} ATM` : 'ATM';
  if (category === 'parking') return 'Car park';
  return null;
}

function osmAliases(tags: Record<string, string>): string[] {
  return ['alt_name', 'short_name', 'old_name', 'loc_name', 'official_name']
    .map((k) => tags[k])
    .filter((v): v is string => Boolean(v))
    .flatMap((v) => v.split(';').map((s) => s.trim()));
}

export function normaliseName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function landmarkFromCampusFeature(f: CampusFeature, campusId: string): Landmark | null {
  const p = f.properties;
  if (p.kind !== 'landmark' && p.kind !== 'building') return null;
  // Unnamed buildings are shown by their footprint; unnamed landmarks still need a marker.
  if (!p.name && p.kind !== 'landmark') return null;
  const category: LandmarkCategory = isLandmarkCategory(p.category) ? p.category : p.kind === 'building' ? 'department' : 'other';
  const footprint = isPolygonal(f.geometry) ? f.geometry : undefined;
  return {
    id: p.id,
    name: p.name ?? 'Unnamed landmark',
    aliases: p.aliases ?? [],
    category,
    coordinate: footprint ? polygonLabelPoint(footprint) : representativePoint(f.geometry),
    footprint,
    description: p.description,
    photos: p.photos ?? [],
    info: { ...(p.info ?? {}) },
    verification: p.verification ?? { status: 'unverified' },
    source: 'kampusone',
    osmRef: p.osmRef,
    campusId,
  };
}

function landmarkFromOsm(f: OsmPoint | OsmArea, campusId: string): Landmark | null {
  const tags = f.properties.tags;
  const category = categoryFromOsmTags(tags);
  if (!category) return null;
  const name = osmName(tags, category);
  if (!name) return null;
  const footprint = f.geometry.type === 'Point' ? undefined : f.geometry;
  const photos: string[] = [];
  if (tags.image && /^https?:\/\//.test(tags.image)) photos.push(tags.image);
  return {
    id: `osm:${f.properties.osmRef}`,
    name,
    aliases: osmAliases(tags),
    category,
    coordinate: footprint ? polygonLabelPoint(footprint) : (f.geometry as { coordinates: Position }).coordinates,
    footprint,
    description: tags.description,
    photos,
    info: osmInfo(tags),
    verification: { status: 'osm', source: `OpenStreetMap ${f.properties.osmRef}` },
    source: 'osm',
    osmRef: f.properties.osmRef,
    campusId,
  };
}

/**
 * The landmark database merges the curated KampusOne dataset with live
 * OpenStreetMap data. Curated entries always win: an OSM object is hidden when
 * a curated feature references it (`osmRef`) or has the same name nearby.
 */
export class LandmarkDatabase {
  private curated: Landmark[] = [];
  private osm: Landmark[] = [];
  private merged: Landmark[] = [];
  private byId = new Map<string, Landmark>();

  constructor(public readonly campusId: string) {}

  setCurated(dataset: CampusDataset | null): void {
    this.curated = (dataset?.features ?? [])
      .map((f) => landmarkFromCampusFeature(f, this.campusId))
      .filter((l): l is Landmark => l !== null);
    this.rebuild();
  }

  setOsm(data: OsmCampusData | null): void {
    const list: Landmark[] = [];
    if (data) {
      for (const f of [...data.buildings, ...data.areas, ...data.pois]) {
        const l = landmarkFromOsm(f, this.campusId);
        if (l) list.push(l);
      }
    }
    this.osm = list;
    this.rebuild();
  }

  private rebuild(): void {
    const adopted = new Set(this.curated.map((l) => l.osmRef).filter(Boolean));
    const curatedNames = this.curated.map((l) => ({ n: normaliseName(l.name), c: l.coordinate }));
    // Building footprints and a POI inside them often carry the same name; keep one.
    const osmKept: Landmark[] = [];
    const osmByName = new Map<string, Landmark[]>();
    for (const l of this.osm) {
      if (l.osmRef && adopted.has(l.osmRef)) continue;
      const n = normaliseName(l.name);
      if (curatedNames.some((c) => c.n === n && haversine(c.c, l.coordinate) < 80)) continue;
      const same = osmByName.get(n) ?? [];
      const dupe = same.find((o) => haversine(o.coordinate, l.coordinate) < 60);
      if (dupe) {
        // Prefer the one with a footprint, and merge info.
        if (!dupe.footprint && l.footprint) dupe.footprint = l.footprint;
        dupe.info = { ...l.info, ...dupe.info };
        if (dupe.category === 'other' && l.category !== 'other') dupe.category = l.category;
        continue;
      }
      same.push(l);
      osmByName.set(n, same);
      osmKept.push(l);
    }
    this.merged = [...this.curated, ...osmKept];
    this.byId = new Map(this.merged.map((l) => [l.id, l]));
  }

  all(): Landmark[] {
    return this.merged;
  }

  get(id: string): Landmark | undefined {
    return this.byId.get(id);
  }

  byCategory(category: LandmarkCategory): Landmark[] {
    return this.merged.filter((l) => l.category === category);
  }

  /** Landmarks within `radiusM` of a point, nearest first. */
  near(p: Position, radiusM: number): Array<{ landmark: Landmark; distance: number }> {
    return this.merged
      .map((landmark) => ({ landmark, distance: haversine(p, landmark.coordinate) }))
      .filter((x) => x.distance <= radiusM)
      .sort((a, b) => a.distance - b.distance);
  }

  counts(): { verified: number; unverified: number; osm: number } {
    const c = { verified: 0, unverified: 0, osm: 0 };
    for (const l of this.merged) c[l.verification.status]++;
    return c;
  }
}

export function categoryLabel(c: LandmarkCategory): string {
  return CATEGORY_BY_ID[c]?.label ?? 'Place';
}
