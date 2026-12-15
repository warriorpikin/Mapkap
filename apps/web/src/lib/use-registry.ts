'use client';

import { getCampus, getUniversity, loadRegistry, type UniversityRegistry } from '@kampusone/map-engine';
import { useEffect, useState } from 'react';
import { env } from './env';
import { webFetcher } from './platform';

let cached: Promise<UniversityRegistry> | null = null;

/** Loads universities.json at runtime, so new universities need no rebuild. */
export function useRegistry() {
  const [registry, setRegistry] = useState<UniversityRegistry | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!cached) cached = loadRegistry(env.dataBaseUrl, webFetcher);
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
  const campus = university ? getCampus(university, campusId) : undefined;
  return {
    registry,
    university,
    campus,
    error: error ?? (registry && !university ? `No university with id "${universityId}" in the registry.` : null),
    loading,
  };
}
