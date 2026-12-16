'use client';

import {
  buildCampusIndexes,
  loadCampus,
  type CampusConfig,
  type CampusDataset,
  type CampusIndexes,
  type LoadedCampus,
  type LoadStage,
  type UniversityConfig,
} from '@kampusone/map-engine';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { env } from './env';
import { createWebCache, webFetcher } from './platform';
import { fetchShared } from './shared-client';
import { applyOverlay, type SharedOverlay } from './shared-map';

const cache = typeof window !== 'undefined' ? createWebCache() : undefined;

export interface CampusState {
  loaded: LoadedCampus | null;
  indexes: CampusIndexes | null;
  stage: LoadStage | 'idle';
  error: string | null;
  reload: (force?: boolean) => void;
  /** The dataset as committed in the repository, before shared saves. */
  rawCurated: CampusDataset | null;
  /** Everyone's shared saves (null if shared saving is unavailable or failed). */
  shared: SharedOverlay | null;
  sharedError: string | null;
}

/**
 * Loads one campus (curated dataset + OpenStreetMap) and builds its landmark
 * database, search index and router. Pass `curatedOverride` to see Studio
 * edits live; indexes are rebuilt (debounced) when it changes.
 */
export function useCampus(university?: UniversityConfig, campus?: CampusConfig, curatedOverride?: CampusDataset | null): CampusState {
  const [loaded, setLoaded] = useState<LoadedCampus | null>(null);
  const [stage, setStage] = useState<LoadStage | 'idle'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const force = useRef(false);
  const [rawCurated, setRawCurated] = useState<CampusDataset | null>(null);
  const [shared, setShared] = useState<SharedOverlay | null>(null);
  const [sharedError, setSharedError] = useState<string | null>(null);

  useEffect(() => {
    if (!university || !campus) return;
    const ctrl = new AbortController();
    setError(null);
    setStage('dataset');
    const sharedP = fetchShared(university.id, campus.id, ctrl.signal);
    loadCampus(university, campus, {
      dataBaseUrl: env.dataBaseUrl,
      fetcher: webFetcher,
      cache,
      overpassEndpoints: env.overpassEndpoints.length ? env.overpassEndpoints : undefined,
      signal: ctrl.signal,
      forceRefresh: force.current,
      onProgress: (s) => setStage(s),
    })
      .then(async (l) => {
        force.current = false;
        // Everyone sees what anyone saved in the Studio: repository data + shared saves.
        const sr = await sharedP;
        if (ctrl.signal.aborted) return;
        setRawCurated(l.curated);
        setShared(sr.ok ? sr.overlay : null);
        setSharedError(sr.ok ? null : sr.error);
        setLoaded(sr.ok ? { ...l, curated: applyOverlay(l.curated, sr.overlay) } : l);
        setStage('done');
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
        setStage('done');
      });
    return () => ctrl.abort();
  }, [university, campus, nonce]);

  // Rebuild indexes when the data or the override changes (debounced for the Studio).
  const [indexes, setIndexes] = useState<CampusIndexes | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const build = () => setIndexes(buildCampusIndexes(loaded, curatedOverride ?? undefined));
    if (!curatedOverride) {
      build();
      return;
    }
    const t = setTimeout(build, 250);
    return () => clearTimeout(t);
  }, [loaded, curatedOverride]);

  const reload = useCallback((f = false) => {
    force.current = f;
    setNonce((n) => n + 1);
  }, []);

  return useMemo(() => ({ loaded, indexes, stage, error, reload, rawCurated, shared, sharedError }), [loaded, indexes, stage, error, reload, rawCurated, shared, sharedError]);
}
