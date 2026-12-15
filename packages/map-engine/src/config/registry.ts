import type { CampusConfig, UniversityConfig, UniversityRegistry } from '../types';
import type { Fetcher } from '../data/osm';

export interface RegistryIssue {
  path: string;
  message: string;
}

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

/** Validate a registry document. Returns a list of problems (empty = valid). */
export function validateRegistry(input: unknown): RegistryIssue[] {
  const issues: RegistryIssue[] = [];
  const reg = input as Partial<UniversityRegistry>;
  if (!reg || typeof reg !== 'object') return [{ path: '', message: 'Registry must be an object' }];
  if (!Array.isArray(reg.universities)) return [{ path: 'universities', message: 'Must be an array' }];
  const ids = new Set<string>();
  reg.universities.forEach((u: Partial<UniversityConfig>, i) => {
    const p = `universities[${i}]`;
    if (!u.id || !ID_RE.test(u.id)) issues.push({ path: `${p}.id`, message: 'Lower-case id using a-z, 0-9 and "-" is required' });
    else if (ids.has(u.id)) issues.push({ path: `${p}.id`, message: `Duplicate id "${u.id}"` });
    else ids.add(u.id);
    if (!u.name) issues.push({ path: `${p}.name`, message: 'Required' });
    if (!u.shortName) issues.push({ path: `${p}.shortName`, message: 'Required' });
    if (!Array.isArray(u.campuses) || u.campuses.length === 0) {
      issues.push({ path: `${p}.campuses`, message: 'At least one campus is required' });
      return;
    }
    const cids = new Set<string>();
    u.campuses.forEach((c: Partial<CampusConfig>, j) => {
      const cp = `${p}.campuses[${j}]`;
      if (!c.id || !ID_RE.test(c.id)) issues.push({ path: `${cp}.id`, message: 'Lower-case id is required' });
      else if (cids.has(c.id)) issues.push({ path: `${cp}.id`, message: `Duplicate campus id "${c.id}"` });
      else cids.add(c.id);
      if (!c.name) issues.push({ path: `${cp}.name`, message: 'Required' });
      if (c.anchor) {
        const { lat, lng, source } = c.anchor;
        if (typeof lat !== 'number' || lat < -90 || lat > 90) issues.push({ path: `${cp}.anchor.lat`, message: 'Invalid latitude' });
        if (typeof lng !== 'number' || lng < -180 || lng > 180) issues.push({ path: `${cp}.anchor.lng`, message: 'Invalid longitude' });
        if (!source) issues.push({ path: `${cp}.anchor.source`, message: 'Every anchor must cite its source' });
      }
      if (c.osm?.match) {
        try {
          new RegExp(c.osm.match, 'i');
        } catch {
          issues.push({ path: `${cp}.osm.match`, message: 'Invalid regular expression' });
        }
      }
    });
    if (u.defaultCampus && !u.campuses.some((c) => c.id === u.defaultCampus)) {
      issues.push({ path: `${p}.defaultCampus`, message: `No campus with id "${u.defaultCampus}"` });
    }
  });
  return issues;
}

export function joinUrl(base: string, path: string): string {
  if (/^(https?:)?\/\//.test(path) || path.startsWith('data:')) return path;
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

export async function loadRegistry(baseUrl: string, fetcher: Fetcher, file = 'universities.json'): Promise<UniversityRegistry> {
  const res = await fetcher(joinUrl(baseUrl, file));
  if (!res.ok) throw new Error(`Could not load university registry (${res.status})`);
  const json = await res.json();
  const issues = validateRegistry(json);
  if (issues.length) {
    throw new Error(`University registry is invalid:\n${issues.map((i) => `• ${i.path}: ${i.message}`).join('\n')}`);
  }
  return json as UniversityRegistry;
}

export function getUniversity(reg: UniversityRegistry, id: string): UniversityConfig | undefined {
  return reg.universities.find((u) => u.id === id);
}

export function getCampus(u: UniversityConfig, campusId?: string | null): CampusConfig {
  return u.campuses.find((c) => c.id === campusId) ?? u.campuses.find((c) => c.id === u.defaultCampus) ?? u.campuses[0];
}
