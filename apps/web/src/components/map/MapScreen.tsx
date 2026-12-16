'use client';

import {
  boundaryToGeoJSON,
  buildingsToGeoJSON,
  CATEGORY_BY_ID,
  datasetBoundary,
  DEFAULT_STYLE_CONFIG,
  EMPTY,
  emptyBBox,
  extendBBox,
  formatDistance,
  formatDuration,
  geometryBBox,
  haversine,
  isValidBBox,
  joinUrl,
  landmarkFromCampusFeature,
  landmarksToGeoJSON,
  maskToGeoJSON,
  NavigationSession,
  osmFootprintsToGeoJSON,
  pathsToGeoJSON,
  resolveStyleConfig,
  type CampusDataset,
  routeToGeoJSON,
  selectionToGeoJSON,
  userToGeoJSON,
  type Basemap,
  type Landmark,
  type LandmarkCategory,
  type LocationFix,
  type NavigationState,
  type Position,
  type Route,
  type RouteResult,
  type StyleConfig,
  type TravelMode,
} from '@kampusone/map-engine';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { loadDraft } from '@/lib/drafts';
import { applyPatchToDoc } from '@/lib/shared-map';
import { env, realisticAvailable } from '@/lib/env';
import { copyText, webFetcher } from '@/lib/platform';
import { useTheme } from '@/lib/theme';
import { useCampus } from '@/lib/use-campus';
import { useUniversity } from '@/lib/use-registry';
import type { MapHit } from '@/map/maplibre-adapter';
import { useMapController } from '@/map/use-map-controller';
import { webLocation } from '@/map/web-location';
import { Panel, Toast } from '../ui/common';
import { Icon } from '../ui/Icon';
import { DirectionsPanel, endpointLabel, type Endpoint } from './DirectionsPanel';
import { MapControls, type LocateState } from './MapControls';
import { PlacePanel } from './PlacePanel';
import { RealisticView, type RealisticCamera } from './RealisticView';
import { ResultRow, SearchBar } from './SearchBar';

type PanelMode = 'none' | 'place' | 'directions' | 'category';

const STAGE_TEXT: Record<string, string> = {
  dataset: 'Loading campus data…',
  boundary: 'Finding the campus in OpenStreetMap…',
  osm: 'Downloading paths, buildings and places from OpenStreetMap…',
  indexes: 'Preparing search and directions…',
};

export function MapScreen({ universityId }: { universityId: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const campusParam = params.get('campus');
  const draftMode = params.get('draft') === '1';
  const placeParam = params.get('place');

  const { university, campus, error: registryError } = useUniversity(universityId, campusParam);
  const { preference, resolved, setPreference } = useTheme();

  // ---------- Data ----------
  const draft = useMemo(() => (draftMode && university && campus ? loadDraft(university.id, campus.id) : null), [draftMode, university, campus]);
  const [uniStyle, setUniStyle] = useState<StyleConfig | null>(null);
  useEffect(() => {
    setUniStyle(null);
    if (!university?.style) return;
    webFetcher(joinUrl(env.dataBaseUrl, university.style))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setUniStyle(resolveStyleConfig(j)))
      .catch(() => undefined);
  }, [university]);
  // Hook order: the draft is applied on top of the shared map once it has loaded.
  const [draftData, setDraftData] = useState<{ dataset: CampusDataset; style?: StyleConfig } | null>(null);
  const { loaded, indexes, stage, error: loadError, reload, shared } = useCampus(university, campus, draftData?.dataset ?? null);
  const baseStyle = useMemo(() => (shared?.style ? resolveStyleConfig(shared.style) : uniStyle ?? DEFAULT_STYLE_CONFIG), [shared, uniStyle]);
  useEffect(() => {
    if (!draft || !loaded) {
      setDraftData(null);
      return;
    }
    if (draft.legacyDoc) setDraftData({ dataset: draft.legacyDoc.dataset, style: draft.legacyDoc.style });
    else {
      const d = applyPatchToDoc({ dataset: loaded.curated, style: baseStyle, camera: {} }, draft.pending);
      setDraftData({ dataset: d.dataset, style: d.style });
    }
  }, [draft, loaded, baseStyle]);
  const config = draftData?.style ?? baseStyle;
  const curated = draftData?.dataset ?? loaded?.curated ?? null;
  const boundary = useMemo(() => datasetBoundary(curated) ?? loaded?.osmBoundary?.geometry ?? null, [curated, loaded]);

  // ---------- Map ----------
  const [threeD, setThreeD] = useState(false);
  const [basemap, setBasemap] = useState<Basemap>('vector');
  const mapEl = useRef<HTMLDivElement>(null);
  const initial = useMemo(() => {
    if (!campus) return null;
    const cam = campus.camera ?? {};
    const center: Position = cam.center ?? (campus.anchor ? [campus.anchor.lng, campus.anchor.lat] : [8.0, 9.0]);
    return { center, zoom: cam.zoom ?? (campus.anchor ? 15 : 5.5), bearing: cam.bearing ?? 0, pitch: cam.pitch ?? 0 };
    // Only the first campus decides the initial camera; later switches fly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(campus)]);

  // ---------- Realistic 3D ----------
  const [realistic, setRealistic] = useState<RealisticCamera | null>(null);

  // ---------- UI state ----------
  const [panel, setPanel] = useState<PanelMode>('none');
  const [selected, setSelected] = useState<Landmark | null>(null);
  const [category, setCategory] = useState<LandmarkCategory | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pickTarget, setPickTarget] = useState<'origin' | 'destination' | null>(null);
  const [origin, setOrigin] = useState<Endpoint | null>(null);
  const [destination, setDestination] = useState<Endpoint | null>(null);
  const [mode, setMode] = useState<TravelMode>('walk');

  // ---------- Location ----------
  const [fix, setFix] = useState<LocationFix | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [locate, setLocate] = useState<LocateState>('off');
  const stopWatch = useRef<(() => void) | null>(null);
  const stopHeading = useRef<(() => void) | null>(null);

  const startLocation = useCallback(() => {
    if (stopWatch.current) return;
    setLocate('locating');
    stopWatch.current = webLocation.watch(
      (f) => {
        setFix(f);
        setLocate((s) => (s === 'locating' ? 'following' : s));
      },
      (err) => {
        setToast(err.message);
        setLocate('off');
        stopWatch.current?.();
        stopWatch.current = null;
      },
    );
    webLocation.watchHeading?.((h) => setHeading(h)).then((stop) => {
      stopHeading.current = stop;
    });
  }, []);
  useEffect(
    () => () => {
      stopWatch.current?.();
      stopHeading.current?.();
    },
    [],
  );

  // ---------- Navigation ----------
  const [nav, setNav] = useState<{ session: NavigationSession; state: NavigationState | null } | null>(null);
  const lastReroute = useRef(0);

  // ---------- Click handling ----------
  const landmarkForHit = useCallback(
    (hit: MapHit): Landmark | null => {
      if (!indexes) return null;
      const props = hit.properties;
      const campusId = campus?.id ?? '';
      if (hit.layer === 'k1-landmarks' && typeof props.id === 'string') return indexes.landmarks.get(props.id) ?? null;
      if (hit.layer === 'k1-osm-footprints-hit' && typeof props.osmRef === 'string') {
        const l = indexes.landmarks.get(`osm:${props.osmRef}`);
        if (l) return l;
        const b = loaded?.osm?.buildings.find((x) => x.properties.osmRef === props.osmRef);
        if (!b) return null;
        const t = b.properties.tags;
        const info: Record<string, string> = {};
        if (t['building:levels']) info.Floors = t['building:levels'];
        if (t.building && t.building !== 'yes') info.Type = t.building.replace(/_/g, ' ');
        return {
          id: `osm:${props.osmRef}`,
          name: 'Unnamed building',
          aliases: [],
          category: 'other',
          coordinate: hit.lngLat,
          footprint: b.geometry,
          photos: [],
          info,
          verification: { status: 'osm', source: `OpenStreetMap ${props.osmRef}` },
          source: 'osm',
          osmRef: props.osmRef,
          campusId,
        };
      }
      if (typeof props.id === 'string' && (hit.layer.startsWith('k1-buildings') || hit.layer === 'k1-paths-hit')) {
        const f = curated?.features.find((x) => x.properties.id === props.id);
        if (!f) return null;
        const named = landmarkFromCampusFeature(f, campusId);
        if (named) return named;
        const label = f.properties.kind === 'path' ? (f.properties.pathKind === 'shortcut' ? 'Pedestrian shortcut' : f.properties.pathKind === 'road' ? 'Campus road' : 'Footpath') : 'Unnamed building';
        return {
          id: f.properties.id,
          name: f.properties.name ?? label,
          aliases: [],
          category: f.properties.category ?? 'other',
          coordinate: hit.lngLat,
          footprint: f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon' ? f.geometry : undefined,
          description: f.properties.description,
          photos: f.properties.photos ?? [],
          info: f.properties.info ?? {},
          verification: f.properties.verification,
          source: 'kampusone',
          campusId,
        };
      }
      return null;
    },
    [indexes, loaded, curated, campus],
  );

  const flyRef = useRef<((l: Landmark) => void) | null>(null);
  const select = useCallback((l: Landmark | null, fly = true) => {
    setSelected(l);
    setPanel(l ? 'place' : 'none');
    if (l && fly) flyRef.current?.(l);
  }, []);

  const onMapClick = useCallback(
    (hit: MapHit | null, lngLat: Position) => {
      if (pickTarget) {
        const ep: Endpoint = { kind: 'point', coordinate: lngLat, label: `Pinned point (${lngLat[1].toFixed(5)}, ${lngLat[0].toFixed(5)})` };
        if (pickTarget === 'origin') setOrigin(ep);
        else setDestination(ep);
        setPickTarget(null);
        setPanel('directions');
        return;
      }
      if (!hit) {
        if (panel === 'place') select(null);
        return;
      }
      const l = landmarkForHit(hit);
      if (l) select(l, false);
    },
    [pickTarget, panel, landmarkForHit, select],
  );

  const controller = useMapController(mapEl, {
    config,
    theme: resolved,
    threeD,
    basemap,
    focusArea: boundary,
    initial,
    onClick: onMapClick,
  });

  flyRef.current = (l: Landmark) => {
    if (!controller) return;
    if (l.footprint) controller.fitBBox(geometryBBox(l.footprint), { maxZoom: 18, padding: 80 });
    else controller.flyTo(l.coordinate, 17.5);
  };

  // Follow the user; stop following when they pan.
  useEffect(() => {
    const map = controller?.map;
    if (!map) return;
    const onDrag = () => setLocate((s) => (s === 'following' ? 'shown' : s));
    map.on('dragstart', onDrag);
    return () => {
      map.off('dragstart', onDrag);
    };
  }, [controller]);
  const followedOnce = useRef(false);
  useEffect(() => {
    if (!controller || !fix || locate !== 'following') return;
    const zoom = followedOnce.current ? controller.map.getZoom() : Math.max(controller.map.getZoom(), 17);
    followedOnce.current = true;
    controller.map.easeTo({ center: fix.coordinate, zoom, duration: 600 });
  }, [controller, fix, locate]);

  // Fit the campus once per campus.
  const fittedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!controller || !loaded) return;
    const key = `${loaded.university.id}/${loaded.campus.id}`;
    if (fittedFor.current === key) return;
    const first = fittedFor.current === null;
    fittedFor.current = key;
    if (placeParam && first) return;
    const cam = loaded.campus.camera;
    if (cam?.center) controller.map.flyTo({ center: cam.center, zoom: cam.zoom ?? 16, bearing: cam.bearing ?? 0, duration: first ? 0 : 900 });
    else if (boundary) controller.fitBBox(geometryBBox(boundary), { padding: 40, duration: first ? 400 : 900, maxZoom: 17 });
    else if (loaded.extent) controller.fitBBox(loaded.extent, { padding: 60, duration: first ? 400 : 900, maxZoom: 17 });
    else if (loaded.center) controller.flyTo(loaded.center, cam?.zoom ?? 15);
  }, [controller, loaded, boundary, placeParam]);

  // Deep link: ?place=<id>
  const placeApplied = useRef(false);
  useEffect(() => {
    if (!placeParam || placeApplied.current || !indexes || !controller) return;
    const l = indexes.landmarks.get(placeParam);
    placeApplied.current = true;
    if (l) select(l);
  }, [placeParam, indexes, controller, select]);

  // ---------- Overlays ----------
  useEffect(() => {
    if (!controller) return;
    controller.setOverlay('k1-boundary', boundaryToGeoJSON(boundary));
    controller.setOverlay('k1-mask', maskToGeoJSON(boundary));
  }, [controller, boundary]);
  useEffect(() => {
    if (!controller) return;
    controller.setOverlay('k1-buildings', buildingsToGeoJSON(curated, config.buildings.defaultHeight));
    controller.setOverlay('k1-paths', pathsToGeoJSON(curated));
  }, [controller, curated, config.buildings.defaultHeight]);
  useEffect(() => {
    if (!controller) return;
    controller.setOverlay('k1-osm-footprints', osmFootprintsToGeoJSON(loaded?.osm ?? null));
  }, [controller, loaded]);
  useEffect(() => {
    if (!controller) return;
    controller.setOverlay('k1-landmarks', indexes ? landmarksToGeoJSON(indexes.landmarks.all(), curated) : EMPTY);
    controller.setOverlay('k1-network', indexes && config.layers.routingNetwork ? indexes.router.graph.toGeoJSON() : EMPTY);
  }, [controller, indexes, curated, config.layers.routingNetwork]);
  useEffect(() => {
    controller?.setOverlay('k1-selection', selectionToGeoJSON(panel === 'place' ? selected : null));
  }, [controller, selected, panel]);
  useEffect(() => {
    controller?.setOverlay('k1-user', userToGeoJSON(fix, heading));
  }, [controller, fix, heading]);

  // ---------- Routing ----------
  const meKey = fix ? `${Math.round(fix.coordinate[0] * 5000)},${Math.round(fix.coordinate[1] * 5000)}` : '';
  const resolveEndpoint = useCallback(
    (e: Endpoint | null): Position | null => {
      if (!e) return null;
      if (e.kind === 'me') return fix?.coordinate ?? null;
      if (e.kind === 'landmark') return e.landmark.coordinate;
      return e.coordinate;
    },
    // fix changes are throttled through meKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [meKey],
  );
  const routeResult: RouteResult | null = useMemo(() => {
    if (!indexes || panel !== 'directions') return null;
    const a = resolveEndpoint(origin);
    const b = resolveEndpoint(destination);
    if (!a || !b) return null;
    return indexes.router.route(a, b, mode, endpointLabel(destination));
  }, [indexes, panel, origin, destination, mode, resolveEndpoint]);

  const shownRoute: Route | null = nav?.session.route ?? (routeResult?.ok ? routeResult.route : null);
  useEffect(() => {
    if (!controller) return;
    const g = routeToGeoJSON(panel === 'directions' || nav ? shownRoute : null);
    controller.setOverlay('k1-route', g.line);
    controller.setOverlay('k1-route-points', g.points);
  }, [controller, shownRoute, panel, nav]);

  const routeSig = `${endpointLabel(origin)}|${endpointLabel(destination)}|${mode}`;
  const fittedRoute = useRef('');
  useEffect(() => {
    if (!controller || !routeResult?.ok || nav) return;
    if (fittedRoute.current === routeSig) return;
    fittedRoute.current = routeSig;
    const b = emptyBBox();
    for (const p of routeResult.route.coordinates) extendBBox(b, p);
    if (isValidBBox(b)) {
      const mobile = window.innerWidth < 768;
      controller.fitBBox(b, { padding: mobile ? { top: 80, bottom: window.innerHeight * 0.5, left: 40, right: 40 } : { top: 80, bottom: 60, left: 430, right: 70 }, maxZoom: 18 });
    }
  }, [controller, routeResult, routeSig, nav]);

  const needsLocation = origin?.kind === 'me' || destination?.kind === 'me';
  useEffect(() => {
    if (needsLocation) startLocation();
  }, [needsLocation, startLocation]);
  const directionsMessage = !indexes
    ? 'Loading campus paths…'
    : needsLocation && !fix
      ? locate === 'off'
        ? 'Your location is not available. Choose a starting point instead.'
        : 'Waiting for your location…'
      : !origin || !destination
        ? 'Choose a start and a destination.'
        : null;

  // Navigation progress & rerouting
  useEffect(() => {
    if (!nav || !fix) return;
    const state = nav.session.update(fix);
    if (state.arrived) {
      setToast(`You have arrived${destination ? ` at ${endpointLabel(destination)}` : ''}.`);
      setNav(null);
      return;
    }
    if (state.offRoute && indexes && Date.now() - lastReroute.current > 8000) {
      lastReroute.current = Date.now();
      const to = resolveEndpoint(destination);
      if (to) {
        const r = indexes.router.route(fix.coordinate, to, nav.session.route.mode, endpointLabel(destination));
        if (r.ok) {
          setNav({ session: new NavigationSession(r.route), state: null });
          return;
        }
      }
    }
    setNav((n) => (n ? { ...n, state } : n));
    // Runs on every new fix and when a navigation session starts or is replaced.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fix, nav?.session]);

  const startNavigation = () => {
    if (!routeResult?.ok) return;
    startLocation();
    setNav({ session: new NavigationSession(routeResult.route), state: null });
    setLocate('following');
    if (threeD) controller?.map.easeTo({ pitch: config.camera.pitch3d });
  };

  // ---------- Campus switching ----------
  const switchCampus = (id: string) => {
    if (!university) return;
    const q = new URLSearchParams(params.toString());
    if (id === university.defaultCampus) q.delete('campus');
    else q.set('campus', id);
    q.delete('place');
    select(null);
    setPanel('none');
    setOrigin(null);
    setDestination(null);
    setNav(null);
    router.replace(`/u/${university.id}${q.toString() ? `?${q}` : ''}`);
  };

  // ---------- Misc ----------
  const near: Position | null = fix?.coordinate ?? null;
  const categoryList = useMemo(() => {
    if (!indexes || !category) return [];
    const ref = fix?.coordinate ?? (controller ? controller.camera().center : null);
    return indexes.landmarks
      .byCategory(category)
      .map((landmark) => ({ landmark, distance: ref ? haversine(ref, landmark.coordinate) : undefined }))
      .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0) || a.landmark.name.localeCompare(b.landmark.name));
  }, [indexes, category, fix, controller]);

  const fittedCategory = useRef<string | null>(null);
  useEffect(() => {
    if (!controller || !category) {
      fittedCategory.current = null;
      return;
    }
    if (fittedCategory.current === category || !categoryList.length) return;
    fittedCategory.current = category;
    const b = emptyBBox();
    for (const r of categoryList) extendBBox(b, r.landmark.coordinate);
    if (isValidBBox(b)) controller.fitBBox(b, { maxZoom: 17, padding: 90 });
  }, [controller, category, categoryList]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pickTarget) setPickTarget(null);
      else if (panel !== 'none') {
        setPanel('none');
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panel, pickTarget]);

  const share = async (l: Landmark) => {
    const q = new URLSearchParams();
    if (campus && university && campus.id !== university.defaultCampus) q.set('campus', campus.id);
    q.set('place', l.id);
    const url = `${window.location.origin}/u/${universityId}?${q}`;
    const ok = await copyText(url);
    setToast(ok ? 'Link copied' : url);
  };

  const studioHref = (id?: string) => {
    const q = new URLSearchParams();
    if (campus && university && campus.id !== university.defaultCampus) q.set('campus', campus.id);
    if (id) q.set('select', id);
    return `/studio/${universityId}${q.toString() ? `?${q}` : ''}`;
  };

  // ---------- Status ----------
  const counts = indexes?.landmarks.counts();
  let status: ReactNode = null;
  if (registryError) status = <span style={{ color: 'var(--danger)' }}>{registryError}</span>;
  else if (stage !== 'done' && stage !== 'idle')
    status = (
      <>
        <span className="spinner" /> {STAGE_TEXT[stage] ?? 'Loading…'}
      </>
    );
  else if (loadError || (loaded && !loaded.osm && loaded.osmSource === 'unavailable'))
    status = (
      <>
        <Icon name="alert" size={16} style={{ color: 'var(--warn)' }} />
        <span>Couldn’t reach OpenStreetMap. Search and directions are limited to KampusOne data.</span>
        <button className="btn btn-sm" onClick={() => reload(true)}>
          Retry
        </button>
      </>
    );
  else if (loaded?.locationIsApproximate)
    status = (
      <>
        <Icon name="alert" size={16} style={{ color: 'var(--warn)' }} />
        <span>No campus outline found yet — centred on an approximate location.</span>
        <Link className="btn btn-sm" href={studioHref()}>
          Map it
        </Link>
      </>
    );

  const dataInfo = loaded && (
    <>
      <h4>About this data</h4>
      <p className="small muted" style={{ margin: '0 0 6px' }}>
        {counts ? `${counts.verified} verified · ${counts.unverified} unverified · ${counts.osm} from OpenStreetMap. ` : ''}
        OpenStreetMap data: {loaded.osmSource.replace('-', ' ')}
        {loaded.osmFetchedAt ? ` (${loaded.osmFetchedAt.slice(0, 10)})` : ''}. Outline: {loaded.boundarySource === 'none' ? 'not found' : loaded.boundarySource === 'osm' ? 'OpenStreetMap' : 'KampusOne'}.
      </p>
      <button className="btn btn-sm" onClick={() => reload(true)}>
        <Icon name="refresh" size={15} /> Refresh OpenStreetMap data
      </button>
    </>
  );

  return (
    <div className={`map-screen${panel !== 'none' ? ' has-panel' : ''}`}>
      <div ref={mapEl} className="map-canvas" />
      {realistic && (
        <RealisticView
          camera={realistic}
          boundary={boundary}
          landmarks={indexes?.landmarks.all() ?? []}
          config={config}
          theme={resolved}
          route={panel === 'directions' || nav ? shownRoute : null}
          selected={panel === 'place' ? selected : null}
          fix={fix}
          onSelect={(id) => {
            const l = indexes?.landmarks.get(id);
            if (l) select(l, false);
          }}
          onPoint={(pt) => onMapClick(null, pt)}
        />
      )}

      {!nav && !pickTarget && (
        <div className="search-area">
          <SearchBar
            index={indexes?.search ?? null}
            config={config}
            near={near}
            placeholder={university ? `Search ${university.shortName} ${campus?.name ?? ''}` : 'Search'}
            onPick={(l) => select(l)}
            activeCategory={category}
            onCategory={(c) => {
              setCategory(c);
              setPanel(c ? 'category' : 'none');
            }}
            showChips={panel === 'none' || panel === 'category'}
            leading={
              <Link href="/" className="icon-btn" aria-label="All universities" title="All universities">
                <span className="brand-mark" style={{ width: 26, height: 26, fontSize: 11 }}>
                  K1
                </span>
              </Link>
            }
          />
          {university && university.campuses.length > 1 && panel === 'none' && (
            <div className="segmented floating" style={{ alignSelf: 'flex-start', background: 'var(--surface)' }} role="group" aria-label="Campus">
              {university.campuses.map((c) => (
                <button key={c.id} aria-pressed={campus?.id === c.id} onClick={() => switchCampus(c.id)}>
                  {c.name.replace(/ Campus$/, '')}
                </button>
              ))}
            </div>
          )}
          {draft && panel === 'none' && (
            <div className="notice notice-warn floating" style={{ alignSelf: 'flex-start' }}>
              <Icon name="edit" size={16} />
              <span>
                Previewing your unsaved Studio changes (from {new Date(draft.savedAt).toLocaleString()}). Only you can see them until you tap Save in the Studio.
              </span>
            </div>
          )}
        </div>
      )}

      <MapControls
        controller={controller}
        config={config}
        threeD={threeD}
        setThreeD={setThreeD}
        basemap={basemap}
        setBasemap={setBasemap}
        themePreference={preference}
        setThemePreference={setPreference}
        realistic={!!realistic}
        onToggleRealistic={() => {
          if (realistic) {
            setRealistic(null);
            return;
          }
          if (!realisticAvailable) {
            setToast('Realistic 3D needs a Google Maps API key with the Map Tiles API enabled (see the README).');
            return;
          }
          const cam = controller?.camera();
          if (cam) setRealistic({ ...cam, center: cam.center });
        }}
        locate={locate}
        onLocate={() => {
          if (locate === 'off') startLocation();
          else if (locate === 'following') setLocate('shown');
          else if (locate === 'shown') {
            setLocate('following');
            if (fix) controller?.flyTo(fix.coordinate, Math.max(controller.map.getZoom(), 17));
          }
        }}
        dataInfo={dataInfo}
      />

      {pickTarget && (
        <div className="pick-hint">
          <Icon name="crosshair" size={18} /> Tap the map to set the {pickTarget === 'origin' ? 'start' : 'destination'}
          <button onClick={() => setPickTarget(null)}>Cancel</button>
        </div>
      )}

      {nav && (
        <div className={`nav-banner${nav.state?.offRoute ? ' off-route' : ''}`} role="status">
          <Icon name="navigate" size={26} />
          <div className="nav-main">
            <div className="nav-instruction">{nav.state?.offRoute ? 'Finding a new route…' : (nav.state?.nextStep?.instruction ?? nav.session.route.steps[0]?.instruction)}</div>
            <div className="nav-sub">
              {nav.state
                ? `${formatDistance(nav.state.distanceToNextStep)} · ${formatDistance(nav.state.distanceRemaining)} left · ${formatDuration(nav.state.durationRemaining)}`
                : fix
                  ? 'Starting…'
                  : 'Waiting for your location…'}
            </div>
          </div>
          <button className="icon-btn" aria-label="End navigation" onClick={() => setNav(null)}>
            <Icon name="close" />
          </button>
        </div>
      )}

      {!nav && !pickTarget && panel === 'place' && selected && (
        <PlacePanel
          landmark={selected}
          config={config}
          distance={fix ? haversine(fix.coordinate, selected.coordinate) : null}
          studioHref={studioHref(selected.source === 'kampusone' || selected.osmRef ? selected.id : undefined)}
          onClose={() => select(null)}
          onDirections={() => {
            setDestination({ kind: 'landmark', landmark: selected });
            if (!origin) setOrigin({ kind: 'me' });
            setPanel('directions');
          }}
          onStartHere={() => {
            setOrigin({ kind: 'landmark', landmark: selected });
            setPanel('directions');
          }}
          onShare={() => share(selected)}
        />
      )}

      {!nav && !pickTarget && panel === 'directions' && (
        <DirectionsPanel
          origin={origin}
          destination={destination}
          setOrigin={setOrigin}
          setDestination={setDestination}
          mode={mode}
          setMode={setMode}
          result={routeResult}
          message={directionsMessage}
          index={indexes?.search ?? null}
          config={config}
          near={near}
          onPickOnMap={(w) => setPickTarget(w)}
          onStart={startNavigation}
          onClose={() => {
            setPanel(selected ? 'place' : 'none');
          }}
          onStep={(s) => controller?.flyTo(s.coordinate, 18)}
        />
      )}

      {!nav && !pickTarget && panel === 'category' && category && (
        <Panel
          title={CATEGORY_BY_ID[category].plural}
          onClose={() => {
            setCategory(null);
            setPanel('none');
          }}
        >
          {categoryList.length === 0 ? (
            <p className="muted">
              No {CATEGORY_BY_ID[category].plural.toLowerCase()} are mapped on this campus yet.{' '}
              <Link href={studioHref()}>Add one in the Studio</Link>.
            </p>
          ) : (
            <div style={{ margin: '0 -18px' }}>
              {categoryList.map((r) => (
                <ResultRow key={r.landmark.id} r={r} config={config} onPick={(l) => select(l)} />
              ))}
            </div>
          )}
        </Panel>
      )}

      {status && !nav && <div className="status-bar">{status}</div>}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
