'use client';

import { getCampus, getUniversity, loadRegistry, type UniversityRegistry } from '@kampusone/map-engine';
import { useEffect, useState } from 'react';
import { mergeRegistry, type ListedUniversity } from './campus-one';
import { env } from './env';
import { webFetcher } from './platform';

let cached: Promise<UniversityRegistry> | null = null;

/** Mapkap's own drawings, joined to every school and campus listed on Campus One. */
async function load(): Promise<UniversityRegistry> {
  const [own, listed] = await Promise.all([
    loadRegistry(env.dataBaseUrl, webFetcher),
    fetch('/api/campus-one/map-registry')
      .then((r) => (r.ok ? (r.json() as Promise<{ universities: ListedUniversity[] }>) : null))
      .catch(() => null),
  ]);
  return listed?.universities?.length ? mergeRegistry(own, listed.universities) : own;
}
/** After a campus is added, the next page must read the list again. */
export function forgetRegistry() {
  cached = null;
}

/** Loaded at runtime, so a school added on Campus One needs no rebuild here. */
export function useRegistry() {
  const [registry, setRegistry] = useState<UniversityRegistry | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!cached) cached = load();
    cached
      .then((r) => alive && setRegistry(r))
      .catch((e: unknown) => {
        cached = null;
        if (alive) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, []);

  return { registry, error, loading: !registry && !error };
}

export function useUniversity(universityId: string, campusId: string | null) {
  const { registry, error, loading } = useRegistry();
  const university = registry ? getUniversity(registry, universityId) : undefined;
  const campus = university?.campuses.length ? getCampus(university, campusId) : undefined;
  return {
    registry,
    university,
    campus,
    error: error ?? (registry && !university ? 'This school is not on Campus One.' : university && !campus ? `${university.name} has no campus on the map yet.` : null),
    loading,
  };
}
