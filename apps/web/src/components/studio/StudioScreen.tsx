'use client';

import {
  addFeature,
  adoptOsmFeature,
  boundaryToGeoJSON,
  buildingsToGeoJSON,
  datasetBoundary,
  DEFAULT_STYLE_CONFIG,
  EMPTY,
  exportDataset,
  findFeature,
  geometryBBox,
  haversine,
  History,
  importGeoJSON,
  joinUrl,
  landmarksToGeoJSON,
  maskToGeoJSON,
  mergeDatasets,
  needsRecapture,
  newFeature,
  osmFootprintsToGeoJSON,
  pathFromTrace,
  pathsToGeoJSON,
  removeFeature,
  resolveStyleConfig,
  updateFeature,
  type Basemap,
  type CampusFeatureKind,
  type CampusFeatureProperties,
  type Landmark,
  type OsmArea,
  type OsmLine,
  type OsmPoint,
  type PathKind,
  type Position,
  type StyleConfig,
} from '@kampusone/map-engine';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { categoryFor, type LivePlace } from '@/lib/campus-one';
import { clearDraft, loadDraft, saveDraft, type StudioDoc } from '@/lib/drafts';
import { publishEdits } from '@/lib/publish-edits';
import { campusOne, useEditor } from '@/lib/editor';
import { env } from '@/lib/env';
import { copyText, downloadText, readFileText, webFetcher } from '@/lib/platform';
import { getEditorName, fetchShared, saveShared } from '@/lib/shared-client';
import { applyOverlay, applyPatchToDoc, diffDocs, patchSize, type SharedOverlay } from '@/lib/shared-map';
import { useTheme } from '@/lib/theme';
import { useCampus } from '@/lib/use-campus';
import { useUniversity } from '@/lib/use-registry';
import { DrawController, type DrawMode } from '@/map/draw-controller';
import type { MapHit } from '@/map/maplibre-adapter';
import { useMapController } from '@/map/use-map-controller';
import { webLocation } from '@/map/web-location';
import { SearchBar } from '../map/SearchBar';
import { Toast } from '../ui/common';
import { Icon, type IconName } from '../ui/Icon';
import { DeploySheet } from './DeploySheet';
import { FeatureEditor, OsmFeatureView } from './FeatureEditor';
import { CameraPanel, DataPanel, LayersPanel, StylePanel } from './panels';

type OsmItem = OsmArea | OsmPoint | OsmLine;
type Selection = { kind: 'curated'; id: string } | { kind: 'osm'; item: OsmItem } | null;
type Tab = 'feature' | 'layers' | 'style' | 'camera' | 'data';

const TOOLS: Array<{ mode: DrawMode; icon: IconName; label: string; key: string }> = [
  { mode: 'select', icon: 'pointer', label: 'Select and edit', key: 'V' },
  { mode: 'landmark', icon: 'pin', label: 'Add landmark', key: 'L' },
  { mode: 'building', icon: 'polygon', label: 'Draw building', key: 'B' },
  { mode: 'path', icon: 'path', label: 'Draw path or shortcut', key: 'P' },
  { mode: 'boundary', icon: 'boundary', label: 'Draw campus boundary', key: 'O' },
];

const MODE_HINT: Record<DrawMode, string> = {
  select: '',
  landmark: 'Click the map to place a landmark.',
  building: 'Click each corner. Click the first corner or press Enter to finish.',
  path: 'Click along the path. Double-click or press Enter to finish.',
  boundary: 'Click around the campus edge. Click the first point or press Enter to finish.',
};

const PATH_KIND_LABELS: Array<[PathKind, string]> = [
  ['footway', 'Footpath'],
  ['shortcut', 'Shortcut'],
  ['road', 'Road'],
  ['steps', 'Steps'],
];

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

export function StudioScreen({ universityId }: { universityId: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const campusParam = params.get('campus');
  const selectParam = params.get('select');
  const { university, campus, error: registryError } = useUniversity(universityId, campusParam);
  const { resolved } = useTheme();
  const { editor, state: editorState } = useEditor();
  const [deploying, setDeploying] = useState(false);

  // ---------- Base style ----------
  const [uniStyle, setUniStyle] = useState<StyleConfig | null | undefined>(undefined);
  useEffect(() => {
    if (!university) return;
    if (!university.style) {
      setUniStyle(null);
      return;
    }
    webFetcher(joinUrl(env.dataBaseUrl, university.style))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setUniStyle(j ? resolveStyleConfig(j) : null))
      .catch(() => setUniStyle(null));
  }, [university]);

  // ---------- Document & history ----------
  const historyRef = useRef<History<StudioDoc> | null>(null);
  const [doc, setDoc] = useState<StudioDoc | null>(null);
  const [, bump] = useState(0);
  const docFor = useRef<string | null>(null);
  const dirty = useRef(false);
  const lastKey = useRef<{ key: string; t: number } | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const campusKey = university && campus ? `${university.id}/${campus.id}` : null;
  useEffect(() => {
    // Switching campus: drop the previous document.
    if (docFor.current && docFor.current !== campusKey) {
      docFor.current = null;
      historyRef.current = null;
      setDoc(null);
    }
  }, [campusKey]);

  const { loaded, indexes, stage, reload, rawCurated, shared, sharedError } = useCampus(university, campus, doc?.dataset ?? null);

  // ---------- Shared saves ----------
  // `synced` is the shared map as last loaded from the server: repository data + everyone's saves.
  // Anything in `doc` that differs from it is this person's unsaved work.
  const syncedRef = useRef<StudioDoc | null>(null);
  const docRef = useRef<StudioDoc | null>(null);
  docRef.current = doc;
  const [sharedInfo, setSharedInfo] = useState<Pick<SharedOverlay, 'rev' | 'saves' | 'updatedAt' | 'lastBy'> | null>(null);
  const [sharedUnavailable, setSharedUnavailable] = useState<string | null>(null);
  const [unsaved, setUnsaved] = useState(0);
  const [saving, setSaving] = useState(false);
  const [othersSaved, setOthersSaved] = useState<string | null>(null);
  const savingRef = useRef(false);
  savingRef.current = saving;
  const sharedRevRef = useRef<string | null>(null);
  sharedRevRef.current = sharedInfo?.rev ?? null;

  const repoDoc = useCallback((): StudioDoc | null => {
    if (!rawCurated || !loaded || uniStyle === undefined) return null;
    return { dataset: rawCurated, style: uniStyle ?? DEFAULT_STYLE_CONFIG, camera: loaded.campus.camera ?? {} };
  }, [rawCurated, loaded, uniStyle]);

  const syncedFrom = useCallback(
    (ov: SharedOverlay | null): StudioDoc | null => {
      const base = repoDoc();
      if (!base) return null;
      if (!ov) return base;
      return {
        dataset: applyOverlay(base.dataset, ov),
        style: ov.style ? resolveStyleConfig(ov.style) : base.style,
        camera: ov.camera ?? base.camera,
      };
    },
    [repoDoc],
  );

  const baseDoc = useMemo<StudioDoc | null>(() => {
    if (!loaded || uniStyle === undefined) return null;
    return syncedFrom(shared) ?? { dataset: loaded.curated, style: uniStyle ?? DEFAULT_STYLE_CONFIG, camera: loaded.campus.camera ?? {} };
  }, [loaded, uniStyle, shared, syncedFrom]);

  useEffect(() => {
    if (!baseDoc || !university || !campus || !campusKey) return;
    if (docFor.current === campusKey || loaded?.campus.id !== campus.id) return;
    docFor.current = campusKey;
    syncedRef.current = baseDoc;
    setSharedInfo(shared ? { rev: shared.rev, saves: shared.saves, updatedAt: shared.updatedAt, lastBy: shared.lastBy } : null);
    setSharedUnavailable(shared ? null : sharedError);
    setOthersSaved(null);
    const d = loadDraft(university.id, campus.id);
    // Old drafts were full copies of the repository data: keep only what the person changed.
    const legacyBase = d?.legacyDoc ? repoDoc() : null;
    const pending = d?.pending ?? (d?.legacyDoc && legacyBase ? diffDocs(legacyBase, d.legacyDoc) : null);
    const initial = pending ? applyPatchToDoc(baseDoc, pending) : baseDoc;
    historyRef.current = new History(initial);
    dirty.current = !!pending;
    setDoc(initial);
    setSavedAt(d?.savedAt ?? null);
    if (pending) setToast(`Welcome back: ${patchSize(pending)} unsaved change(s) restored. Tap Save to share them.`);
  }, [baseDoc, university, campus, campusKey, loaded, shared, sharedError, repoDoc]);

  const apply = useCallback((next: StudioDoc, mode: 'push' | 'replace' = 'push', key?: string) => {
    const h = historyRef.current;
    if (!h) return;
    const now = Date.now();
    if (mode === 'replace') h.replace(next);
    else if (key && lastKey.current?.key === key && now - lastKey.current.t < 1500) h.replace(next);
    else h.push(next);
    if (mode === 'push') lastKey.current = key ? { key, t: now } : null;
    dirty.current = true;
    setDoc(next);
    bump((n) => n + 1);
  }, []);

  const undo = useCallback(() => {
    const h = historyRef.current;
    if (!h?.canUndo) return;
    lastKey.current = null;
    dirty.current = true;
    setDoc(h.undo());
    bump((n) => n + 1);
  }, []);
  const redo = useCallback(() => {
    const h = historyRef.current;
    if (!h?.canRedo) return;
    lastKey.current = null;
    dirty.current = true;
    setDoc(h.redo());
    bump((n) => n + 1);
  }, []);

  // Keep unsaved work on this device (debounced), so people can close the tab and continue later.
  useEffect(() => {
    if (!doc || !dirty.current || !university || !campus) return;
    const t = setTimeout(() => {
      const synced = syncedRef.current;
      if (!synced) return;
      const pending = diffDocs(synced, doc);
      setUnsaved(patchSize(pending));
      if (!pending) {
        clearDraft(university.id, campus.id);
        setSavedAt(null);
        setSaveError(null);
        return;
      }
      const r = saveDraft(university.id, campus.id, pending);
      if (r.ok) {
        setSavedAt(r.savedAt);
        setSaveError(null);
      } else setSaveError(r.error);
    }, 400);
    return () => clearTimeout(t);
  }, [doc, university, campus]);

  /** Moves this person onto a newer shared map, keeping any edits not yet in it. */
  const rebase = useCallback(
    (ov: SharedOverlay, editsSince: StudioDoc) => {
      const next = syncedFrom(ov);
      const cur = docRef.current;
      if (!next || !cur) return;
      const remaining = diffDocs(editsSince, cur);
      const merged = remaining ? applyPatchToDoc(next, remaining) : next;
      syncedRef.current = next;
      setUnsaved(patchSize(remaining));
      setSharedInfo({ rev: ov.rev, saves: ov.saves, updatedAt: ov.updatedAt, lastBy: ov.lastBy });
      setSharedUnavailable(null);
      setOthersSaved(null);
      historyRef.current = new History(merged);
      lastKey.current = null;
      dirty.current = true;
      setDoc(merged);
      bump((n) => n + 1);
    },
    [syncedFrom],
  );

  /** Saves for the whole team. Returns what went wrong, or null once everything is saved. */
  const saveAll = useCallback(async (): Promise<string | null> => {
    const synced = syncedRef.current;
    const sent = docRef.current;
    if (!synced || !sent || !university || !campus) return 'The map is still loading. Try again.';
    if (savingRef.current) return 'Still saving. Try again in a moment.';
    const patch = diffDocs(synced, sent);
    if (!patch) return null;
    setSaving(true);
    const r = await saveShared(university.id, campus.id, patch, getEditorName() || editor?.label || null);
    setSaving(false);
    if (!r.ok) {
      setSaveError(r.error);
      return r.error;
    }
    rebase(r.overlay, sent);
    setSaveError(null);
    return null;
  }, [university, campus, rebase, editor]);
  const canPublishSave = editor?.canDeploy && !!campus?.platformId;
  const saveToShared = useCallback(async () => {
    const base = syncedRef.current, edited = docRef.current;
    const patch = base && edited ? diffDocs(base, edited) : null;
    const problem = await saveAll();
    if (problem || !patch || !canPublishSave || !campus?.platformId) {
      setToast(problem ?? (patch ? 'Saved for the team.' : 'Everything is saved.'));
      return;
    }
    setSaving(true);
    try {
      setToast(await publishEdits(campus.platformId, patch));
    } finally {
      setSaving(false);
    }
  }, [saveAll, canPublishSave, campus?.platformId]);

  const hasDoc = !!doc;
  // See other people's saves: check every 20 s while the tab is open.
  useEffect(() => {
    if (!university || !campus || !hasDoc || sharedUnavailable) return;
    const uni = university.id;
    const cam = campus.id;
    const id = setInterval(async () => {
      if (document.visibilityState !== 'visible' || savingRef.current) return;
      const r = await fetchShared(uni, cam);
      if (!r.ok || savingRef.current || r.overlay.rev === sharedRevRef.current) return;
      const synced = syncedRef.current;
      const cur = docRef.current;
      if (!synced || !cur) return;
      const who = r.overlay.lastBy ?? 'Someone';
      if (!diffDocs(synced, cur)) {
        // Nothing unsaved here: just show the newest map.
        rebase(r.overlay, synced);
        setToast(`${who} saved changes. The map is up to date.`);
      } else {
        // Don't disturb unsaved work; their changes merge in when this person saves.
        setOthersSaved(`${who} saved changes. Tap Save to share yours and see theirs.`);
      }
    }, 20_000);
    return () => clearInterval(id);
  }, [university, campus, hasDoc, sharedUnavailable, rebase]);

  const style = doc?.style ?? uniStyle ?? DEFAULT_STYLE_CONFIG;
  const dataset = doc?.dataset ?? loaded?.curated ?? null;
  const boundary = useMemo(() => datasetBoundary(dataset) ?? loaded?.osmBoundary?.geometry ?? null, [dataset, loaded]);

  // ---------- View state ----------
  const [threeD, setThreeD] = useState(false);
  const [basemap, setBasemap] = useState<Basemap>('vector');
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light');
  const [editTheme, setEditTheme] = useState<'light' | 'dark'>('light');
  useEffect(() => {
    setPreviewTheme(resolved);
    setEditTheme(resolved);
  }, [resolved]);
  const [tab, setTab] = useState<Tab>('data');
  const [mode, setModeState] = useState<DrawMode>('select');
  const [drawPoints, setDrawPoints] = useState(0);
  const [newPathKind, setNewPathKind] = useState<PathKind>('footway');
  const [selection, setSelection] = useState<Selection>(null);

  const mapEl = useRef<HTMLDivElement>(null);
  const initial = useMemo(() => {
    if (!campus) return null;
    const cam = campus.camera ?? {};
    const center: Position = cam.center ?? (campus.anchor ? [campus.anchor.lng, campus.anchor.lat] : [8, 9]);
    return { center, zoom: cam.zoom ?? 15, bearing: cam.bearing ?? 0, pitch: cam.pitch ?? 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(campus)]);

  const drawRef = useRef<DrawController | null>(null);
  const selectByHitRef = useRef<(hit: MapHit | null) => void>(() => undefined);

  const controller = useMapController(mapEl, {
    config: style,
    theme: previewTheme,
    threeD,
    basemap,
    focusArea: boundary,
    editor: true,
    initial,
    onClick: (hit, lngLat, e) => {
      const draw = drawRef.current;
      if (draw?.isDrawing) {
        draw.handleClick(lngLat, e.point);
        return;
      }
      if (draw?.isHandleAt(e.point)) return;
      selectByHitRef.current(hit);
    },
  });

  // Draw controller lifecycle
  const snapCache = useRef<{ ds: unknown; osm: unknown; pts: Position[] } | null>(null);
  const latest = useRef({ apply, loaded, newPathKind });
  latest.current = { apply, loaded, newPathKind };
  useEffect(() => {
    if (!controller) return;
    const draw = new DrawController(controller, {
      getDataset: () => historyRef.current?.value.dataset ?? { type: 'FeatureCollection', features: [] },
      commit: (ds) => {
        const h = historyRef.current;
        if (h) latest.current.apply({ ...h.value, dataset: ds }, 'push');
      },
      preview: (ds) => {
        const h = historyRef.current;
        if (h) latest.current.apply({ ...h.value, dataset: ds }, 'replace');
      },
      onCreated: (id) => {
        setSelection({ kind: 'curated', id });
        setTab('feature');
      },
      onDrawingChange: ({ mode: m, points }) => {
        setModeState(m);
        setDrawPoints(points);
      },
      getSnapTargets: () => {
        const ds = historyRef.current?.value.dataset;
        const osm = latest.current.loaded?.osm ?? null;
        if (snapCache.current && snapCache.current.ds === ds && snapCache.current.osm === osm) return snapCache.current.pts;
        const pts: Position[] = [];
        for (const f of ds?.features ?? []) {
          if (f.geometry.type === 'LineString') pts.push(...f.geometry.coordinates);
          else if (f.geometry.type === 'Polygon') pts.push(...f.geometry.coordinates.flat());
        }
        for (const h of osm?.highways ?? []) pts.push(...h.geometry.coordinates);
        snapCache.current = { ds, osm, pts };
        return pts;
      },
      newFeatureDefaults: (kind: CampusFeatureKind): Partial<CampusFeatureProperties> => (kind === 'path' ? { pathKind: latest.current.newPathKind } : {}),
    });
    drawRef.current = draw;
    return () => {
      draw.destroy();
      drawRef.current = null;
    };
  }, [controller]);

  const setMode = useCallback((m: DrawMode) => {
    drawRef.current?.setMode(m);
    setModeState(m);
    if (m !== 'select') setSelection(null);
  }, []);

  // Keep draw handles in sync with selection and data
  useEffect(() => {
    const d = drawRef.current;
    if (!d) return;
    d.setSelected(selection?.kind === 'curated' ? selection.id : null);
  }, [selection, doc, controller]);

  // ---------- Selection ----------
  const findOsm = useCallback(
    (ref: string): OsmItem | null => {
      const o = loaded?.osm;
      if (!o) return null;
      return o.buildings.find((x) => x.properties.osmRef === ref) ?? o.areas.find((x) => x.properties.osmRef === ref) ?? o.pois.find((x) => x.properties.osmRef === ref) ?? o.highways.find((x) => x.properties.osmRef === ref) ?? null;
    },
    [loaded],
  );

  selectByHitRef.current = (hit: MapHit | null) => {
    if (!hit) {
      setSelection(null);
      return;
    }
    const p = hit.properties;
    let next: Selection = null;
    if (hit.layer === 'k1-landmarks' && typeof p.id === 'string') {
      if (p.source === 'kampusone') next = { kind: 'curated', id: p.id };
      else {
        const item = findOsm(p.id.replace(/^osm:/, ''));
        if (item) next = { kind: 'osm', item };
      }
    } else if ((hit.layer.startsWith('k1-buildings') || hit.layer === 'k1-paths-hit') && typeof p.id === 'string') {
      next = { kind: 'curated', id: p.id };
    } else if (hit.layer === 'k1-osm-footprints-hit' && typeof p.osmRef === 'string') {
      const item = findOsm(p.osmRef);
      if (item) next = { kind: 'osm', item };
    }
    setSelection(next);
    if (next) setTab('feature');
  };

  const selectLandmark = useCallback(
    (l: Landmark) => {
      if (l.source === 'kampusone') setSelection({ kind: 'curated', id: l.id });
      else if (l.osmRef) {
        const item = findOsm(l.osmRef);
        if (item) setSelection({ kind: 'osm', item });
      }
      setTab('feature');
      if (l.footprint) controller?.fitBBox(geometryBBox(l.footprint), { maxZoom: 19, padding: 80 });
      else controller?.flyTo(l.coordinate, 18);
    },
    [controller, findOsm],
  );

  // ?select=<id>
  const selectApplied = useRef(false);
  useEffect(() => {
    if (!selectParam || selectApplied.current || !indexes || !controller || !doc) return;
    selectApplied.current = true;
    const l = indexes.landmarks.get(selectParam);
    if (l) selectLandmark(l);
    else if (findFeature(doc.dataset, selectParam)) {
      setSelection({ kind: 'curated', id: selectParam });
      setTab('feature');
      const f = findFeature(doc.dataset, selectParam)!;
      controller.fitBBox(geometryBBox(f.geometry), { maxZoom: 19 });
    }
  }, [selectParam, indexes, controller, doc, selectLandmark]);

  const selectedFeature = selection?.kind === 'curated' && doc ? findFeature(doc.dataset, selection.id) ?? null : null;
  useEffect(() => {
    if (selection?.kind === 'curated' && doc && !findFeature(doc.dataset, selection.id)) setSelection(null);
  }, [doc, selection]);

  // ---------- Fit campus once ----------
  const fitted = useRef<string | null>(null);
  useEffect(() => {
    if (!controller || !loaded || !campusKey || fitted.current === campusKey) return;
    fitted.current = campusKey;
    if (selectParam) return;
    const cam = doc?.camera ?? loaded.campus.camera;
    if (cam?.center) controller.map.jumpTo({ center: cam.center, zoom: cam.zoom ?? 16, bearing: cam.bearing ?? 0 });
    else if (boundary) controller.fitBBox(geometryBBox(boundary), { padding: 30, duration: 0, maxZoom: 17 });
    else if (loaded.extent) controller.fitBBox(loaded.extent, { padding: 40, duration: 0, maxZoom: 17 });
    else if (loaded.center) controller.flyTo(loaded.center, 15);
  }, [controller, loaded, campusKey, boundary, doc, selectParam]);

  // ---------- Overlays ----------
  useEffect(() => {
    if (!controller) return;
    controller.setOverlay('k1-boundary', boundaryToGeoJSON(boundary));
    controller.setOverlay('k1-mask', maskToGeoJSON(boundary));
  }, [controller, boundary]);
  useEffect(() => {
    if (!controller) return;
    controller.setOverlay('k1-buildings', buildingsToGeoJSON(dataset, style.buildings.defaultHeight));
    controller.setOverlay('k1-paths', pathsToGeoJSON(dataset));
  }, [controller, dataset, style.buildings.defaultHeight]);
  useEffect(() => {
    controller?.setOverlay('k1-osm-footprints', osmFootprintsToGeoJSON(loaded?.osm ?? null));
  }, [controller, loaded]);
  useEffect(() => {
    if (!controller) return;
    controller.setOverlay('k1-landmarks', indexes ? landmarksToGeoJSON(indexes.landmarks.all(), dataset) : EMPTY);
    controller.setOverlay('k1-network', indexes && style.layers.routingNetwork ? indexes.router.graph.toGeoJSON() : EMPTY);
  }, [controller, indexes, dataset, style.layers.routingNetwork]);
  useEffect(() => {
    if (!controller) return;
    const g = selection?.kind === 'osm' ? selection.item.geometry : null;
    controller.setOverlay('k1-selection', g ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: g, properties: {} }] } : EMPTY);
  }, [controller, selection]);

  // ---------- GPS tools ----------
  const [recording, setRecording] = useState<{ points: Position[]; accuracy: number | null } | null>(null);
  const stopRec = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!controller) return;
    const pts = recording?.points ?? [];
    controller.setOverlay(
      'k1-route',
      pts.length >= 2 ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: pts }, properties: { role: 'route' } }] } : EMPTY,
    );
  }, [controller, recording]);
  useEffect(() => () => stopRec.current?.(), []);

  const startRecording = () => {
    setMode('select');
    setRecording({ points: [], accuracy: null });
    stopRec.current = webLocation.watch(
      (fix) => {
        setRecording((r) => {
          if (!r) return r;
          const last = r.points[r.points.length - 1];
          if (fix.accuracy > 25) return { ...r, accuracy: fix.accuracy };
          if (last && haversine(last, fix.coordinate) < 3) return { ...r, accuracy: fix.accuracy };
          return { points: [...r.points, fix.coordinate], accuracy: fix.accuracy };
        });
        controller?.map.easeTo({ center: fix.coordinate, duration: 400 });
      },
      (err) => {
        setToast(err.message);
        stopRec.current?.();
        stopRec.current = null;
        setRecording(null);
      },
    );
  };
  const stopRecording = (save: boolean) => {
    stopRec.current?.();
    stopRec.current = null;
    const pts = recording?.points ?? [];
    setRecording(null);
    if (!save || !doc) return;
    const f = pathFromTrace(pts, newPathKind);
    if (!f) {
      setToast('Not enough GPS points were recorded to make a path.');
      return;
    }
    apply({ ...doc, dataset: addFeature(doc.dataset, f) });
    setSelection({ kind: 'curated', id: f.properties.id });
    setTab('feature');
  };

  const addAtMyLocation = async () => {
    if (!doc) return;
    try {
      setToast('Getting your location…');
      const fix = await webLocation.current();
      const f = newFeature(
        'landmark',
        { type: 'Point', coordinates: fix.coordinate },
        { verification: { status: 'unverified', source: `GPS on site (±${Math.round(fix.accuracy)} m)` } },
      );
      const h = historyRef.current;
      if (!h) return;
      apply({ ...h.value, dataset: addFeature(h.value.dataset, f) });
      setSelection({ kind: 'curated', id: f.properties.id });
      setTab('feature');
      controller?.flyTo(fix.coordinate, 19);
      setToast(`Landmark added (GPS accuracy ±${Math.round(fix.accuracy)} m). Give it a name.`);
    } catch (err) {
      setToast((err as { message?: string }).message ?? 'Location unavailable');
    }
  };

  // ---------- Feature operations ----------
  const updateSelected = (patch: Partial<CampusFeatureProperties>, key?: string) => {
    if (!doc || selection?.kind !== 'curated') return;
    apply({ ...doc, dataset: updateFeature(doc.dataset, selection.id, { properties: patch }) }, 'push', key);
  };
  const moveSelectedToGps = async () => {
    if (selection?.kind !== 'curated') return;
    const id = selection.id;
    try {
      setToast('Getting your location…');
      const fix = await webLocation.current();
      const h = historyRef.current;
      const f = h ? findFeature(h.value.dataset, id) : undefined;
      if (!h || !f) return;
      const acc = Math.round(fix.accuracy);
      apply({
        ...h.value,
        dataset: updateFeature(h.value.dataset, id, {
          geometry: { type: 'Point', coordinates: fix.coordinate },
          properties: { verification: { ...f.properties.verification, status: 'unverified', source: `GPS on site (±${acc} m)` } },
        }),
      });
      controller?.flyTo(fix.coordinate, 19);
      setToast(acc > 25 ? `Moved, but GPS accuracy is only ±${acc} m. Try again in the open for a better fix.` : `Moved to your position (±${acc} m).`);
    } catch (err) {
      setToast((err as { message?: string }).message ?? 'Location unavailable');
    }
  };
  const deleteSelected = useCallback(() => {
    const h = historyRef.current;
    if (!h || selection?.kind !== 'curated') return;
    apply({ ...h.value, dataset: removeFeature(h.value.dataset, selection.id) });
    setSelection(null);
  }, [apply, selection]);
  const adopt = (item: OsmItem) => {
    if (!doc) return;
    const existing = doc.dataset.features.find((f) => f.properties.osmRef === item.properties.osmRef);
    if (existing) {
      setSelection({ kind: 'curated', id: existing.properties.id });
      setToast('Already in the KampusOne dataset.');
      return;
    }
    const f = adoptOsmFeature(item);
    apply({ ...doc, dataset: addFeature(doc.dataset, f) });
    setSelection({ kind: 'curated', id: f.properties.id });
    setToast('Copied into the KampusOne dataset as unverified. Correct it, then mark it verified.');
  };

  // ---------- What the app already shows ----------
  const [livePlaces, setLivePlaces] = useState<LivePlace[] | null>(null);
  const [liveHidden, setLiveHidden] = useState(false);
  const platformId = campus?.platformId;
  useEffect(() => {
    setLivePlaces(null);
    setLiveHidden(false);
    if (!editor || !platformId) return;
    let alive = true;
    void campusOne<{ places: LivePlace[] }>(`map-editor/campuses/${platformId}/places`).then((r) => {
      if (alive && r.ok) setLivePlaces(r.data.places);
    });
    return () => {
      alive = false;
    };
  }, [editor, platformId]);
  const missingHere = useMemo(() => {
    if (!livePlaces || !doc) return [];
    const plain = (v: string) => v.normalize('NFKC').toLowerCase().trim();
    const known = new Set<string>();
    for (const f of doc.dataset.features) for (const v of [f.properties.name, f.properties.osmRef, ...(f.properties.aliases ?? [])]) if (v) known.add(plain(v));
    return livePlaces.filter((p) => ![p.name, p.osmRef ?? '', ...p.aliases].some((v) => v && known.has(plain(v))));
  }, [livePlaces, doc]);
  const bringIn = () => {
    const h = historyRef.current;
    if (!h || !missingHere.length) return;
    let dataset = h.value.dataset;
    for (const p of missingHere) {
      const f = newFeature('landmark', { type: 'Point', coordinates: [p.lng, p.lat] }, {
        name: p.name,
        aliases: p.aliases,
        category: categoryFor(p),
        ...(p.description ? { description: p.description } : {}),
        ...(p.osmRef ? { osmRef: p.osmRef } : {}),
        verification: { status: p.checked ? 'verified' : 'unverified', source: 'KampusOne app' },
      });
      const id = `app_${p.id.replace(/-/g, '').slice(0, 12)}`;
      dataset = addFeature(dataset, { ...f, id, properties: { ...f.properties, id } });
    }
    apply({ ...h.value, dataset });
    setToast(`${missingHere.length} places from the app are on this map now. Save to keep them.`);
  };
  /** The person has stood there, or is sure: their position replaces the app's. */
  const markChecked = (ids: string[]) => {
    const h = historyRef.current;
    if (!h) return;
    let dataset = h.value.dataset;
    for (const id of ids) {
      const f = findFeature(dataset, id);
      if (f) dataset = updateFeature(dataset, id, { properties: { verification: { ...f.properties.verification, status: 'verified', source: f.properties.verification?.source || `Checked by ${getEditorName() || editor?.label || 'the map team'}` } } });
    }
    apply({ ...h.value, dataset });
  };
  const showFeature = (id: string) => {
    const f = docRef.current ? findFeature(docRef.current.dataset, id) : undefined;
    if (!f) return;
    setSelection({ kind: 'curated', id });
    setTab('feature');
    controller?.fitBBox(geometryBBox(f.geometry), { maxZoom: 19 });
  };

  // ---------- Import / export ----------
  const geojsonInput = useRef<HTMLInputElement>(null);
  const styleInput = useRef<HTMLInputElement>(null);
  const importMode = useRef<'merge' | 'replace'>('merge');

  const exportCampus = () => {
    if (!doc || !campus || !university) return;
    const pending = doc.dataset.features.filter((f) => needsRecapture(f.properties)).length;
    if (pending && !window.confirm(`${pending} place(s) still use positions from Google Maps screenshots, and the repository check will reject them. Export anyway as a backup?`)) return;
    downloadText(`${campus.id}.geojson`, exportDataset(doc.dataset), 'application/geo+json');
  };
  const exportStyle = () => {
    if (!doc || !university) return;
    downloadText(`${university.id}.style.json`, JSON.stringify(doc.style, null, 2) + '\n');
  };
  const exportUniversity = () => {
    if (!doc || !university || !campus) return;
    const styleChanged = JSON.stringify(doc.style) !== JSON.stringify(DEFAULT_STYLE_CONFIG);
    const out = {
      ...university,
      ...(styleChanged ? { style: university.style ?? `styles/${university.id}.json` } : {}),
      campuses: university.campuses.map((c) => (c.id === campus.id ? { ...c, camera: doc.camera } : c)),
    };
    downloadText(`${university.id}.university.json`, JSON.stringify(out, null, 2) + '\n');
    setToast(styleChanged ? `Replace this university's entry in data/universities.json and save the style as data/${out.style}.` : "Replace this university's entry in data/universities.json.");
  };

  // ---------- Keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        if (isTyping(e)) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        if (isTyping(e)) return;
        e.preventDefault();
        redo();
        return;
      }
      if (isTyping(e) || mod) return;
      const draw = drawRef.current;
      if (e.key === 'Escape') {
        if (draw?.isDrawing && draw.pointCount) draw.cancel();
        else if (draw?.isDrawing) setMode('select');
        else setSelection(null);
      } else if (e.key === 'Enter' && draw?.isDrawing) {
        draw.finish();
      } else if (e.key === 'Backspace' && draw?.isDrawing && draw.pointCount) {
        e.preventDefault();
        draw.removeLastPoint();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !draw?.isDrawing) {
        e.preventDefault();
        deleteSelected();
      } else {
        const tool = TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
        if (tool) setMode(tool.mode);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, setMode, deleteSelected]);

  // ---------- Render ----------
  const h = historyRef.current;
  const switchCampus = (id: string) => {
    if (!university) return;
    setSelection(null);
    setMode('select');
    router.replace(`/studio/${university.id}${id !== university.defaultCampus ? `?campus=${id}` : ''}`);
  };
  const previewHref = university && campus ? `/u/${university.id}?draft=1${campus.id !== university.defaultCampus ? `&campus=${campus.id}` : ''}` : '#';
  const loadingText = stage !== 'done' && stage !== 'idle' ? 'Loading campus data…' : null;

  if (registryError) {
    return (
      <main style={{ padding: 32 }}>
        <p style={{ color: 'var(--danger)' }}>{registryError}</p>
        <Link href="/studio">Back to the Studio</Link>
      </main>
    );
  }

  return (
    <div className="studio">
      <header className="studio-top">
        <Link href="/studio" className="icon-btn" aria-label="All universities">
          <Icon name="back" />
        </Link>
        <span className="title">
          {university?.shortName ?? '…'}
          <span className="muted hide-mobile" style={{ fontWeight: 400 }}>
            {' '}
            {university?.name}
          </span>
        </span>
        {university && university.campuses.length > 1 && (
          <select className="select" value={campus?.id} onChange={(e) => switchCampus(e.target.value)} aria-label="Campus">
            {university.campuses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <span className="spacer" />
        <span className="small muted hide-mobile">
          {loadingText ??
            (saveError ? (
              <span style={{ color: 'var(--danger)' }}>{saveError}</span>
            ) : unsaved ? (
              `${unsaved} unsaved change(s) · kept on this device`
            ) : sharedInfo?.updatedAt ? (
              `All saved · last save ${new Date(sharedInfo.updatedAt).toLocaleString()}${sharedInfo.lastBy ? ` by ${sharedInfo.lastBy}` : ''}`
            ) : (
              'No changes yet'
            ))}
        </span>
        <button className="icon-btn hide-mobile" onClick={undo} disabled={!h?.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
          <Icon name="undo" />
        </button>
        <button className="icon-btn hide-mobile" onClick={redo} disabled={!h?.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)">
          <Icon name="redo" />
        </button>
        <a className="btn btn-sm hide-mobile" href={previewHref} target="_blank" rel="noopener" title="Open the public map with your draft (only in this browser)">
          <Icon name="eye" size={16} /> Preview
        </a>
        <button
          className="btn btn-sm"
          onClick={() => void saveToShared()}
          disabled={!doc || saving || !!sharedUnavailable || !unsaved || !editor}
          title={sharedUnavailable ?? (canPublishSave ? 'Save and publish changes to KampusOne. Removals and outlines need review.' : editor ? 'Save for the team' : 'Open your KampusOne map link to save')}
        >
          <Icon name="check" size={16} /> {saving ? 'Saving…' : unsaved ? canPublishSave ? 'Save & publish' : `Save ${unsaved}` : 'Saved'}
        </button>
        <button
          className="btn btn-sm btn-primary"
          onClick={() => setDeploying(true)}
          disabled={!doc || !editor || !campus?.platformId || !!sharedUnavailable}
          title={!editor ? 'Open your KampusOne map link to deploy' : !campus?.platformId ? 'This campus is not in the app yet. Add it on the schools page.' : 'Save, check and put this map live in the app'}
        >
          <Icon name="upload" size={16} /> Deploy live
        </button>
      </header>
      {(othersSaved || sharedUnavailable) && (
        <div className={`notice ${sharedUnavailable ? 'notice-danger' : 'notice-warn'}`} style={{ margin: 0, borderRadius: 0 }} role="status">
          <Icon name={sharedUnavailable ? 'alert' : 'info'} size={16} />
          <span>{sharedUnavailable ? `Shared saving is unavailable: ${sharedUnavailable} Your work is kept on this device.` : othersSaved}</span>
        </div>
      )}

      <div className="studio-notes">
        {(editorState === 'none' || editorState === 'ended') && (
          <div className="notice">
            <Icon name="info" size={16} />
            <span>{editorState === 'ended' ? 'Your map link has ended.' : 'You are looking around.'} Your drawing stays on this device. To save or deploy, open the map link a KampusOne admin sent you.</span>
          </div>
        )}
        {missingHere.length > 0 && !liveHidden && (
          <div className="notice notice-ok">
            <Icon name="download" size={16} />
            <span>
              The app shows {missingHere.length} {missingHere.length === 1 ? 'place that is' : 'places that are'} not on this map yet.
            </span>
            <button className="btn btn-sm" onClick={bringIn}>
              Bring {missingHere.length === 1 ? 'it' : 'them'} in
            </button>
            <button className="icon-btn" onClick={() => setLiveHidden(true)} aria-label="Hide this">
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
      </div>

      <nav className="studio-tools" aria-label="Tools">
        {TOOLS.map((t) => (
          <button key={t.mode} className="icon-btn" aria-pressed={mode === t.mode} onClick={() => setMode(t.mode)} title={`${t.label} (${t.key})`} aria-label={t.label} disabled={!doc}>
            <Icon name={t.icon} />
          </button>
        ))}
        <hr />
        <button className="icon-btn" onClick={addAtMyLocation} title="Add landmark at my GPS location" aria-label="Add landmark at my location" disabled={!doc}>
          <Icon name="gps" />
        </button>
        <button
          className="icon-btn"
          onClick={() => (recording ? stopRecording(true) : startRecording())}
          aria-pressed={!!recording}
          title={recording ? 'Stop and save GPS path' : 'Record a path by walking it (GPS)'}
          aria-label="Record GPS path"
          disabled={!doc}
          style={recording ? { color: 'var(--danger)' } : undefined}
        >
          <Icon name={recording ? 'stop' : 'record'} />
        </button>
        <span className="only-mobile">
          <hr />
          <button className="icon-btn" onClick={undo} disabled={!h?.canUndo} aria-label="Undo">
            <Icon name="undo" />
          </button>
          <button className="icon-btn" onClick={redo} disabled={!h?.canRedo} aria-label="Redo">
            <Icon name="redo" />
          </button>
        </span>
      </nav>

      <div className="studio-map">
        <div ref={mapEl} style={{ position: 'absolute', inset: 0 }} />
        {mode === 'select' && !recording && (
          <div className="studio-search">
            <SearchBar index={indexes?.search ?? null} config={style} near={null} placeholder="Find a place" onPick={selectLandmark} showChips={false} />
          </div>
        )}
        {mode !== 'select' && (
          <div className="draw-hint">
            <span>{MODE_HINT[mode]}</span>
            {mode === 'path' && (
              <div className="segmented">
                {PATH_KIND_LABELS.map(([k, label]) => (
                  <button key={k} aria-pressed={newPathKind === k} onClick={() => setNewPathKind(k)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {drawPoints > 0 && (
              <button className="btn btn-sm" onClick={() => drawRef.current?.removeLastPoint()}>
                Undo point
              </button>
            )}
            {((mode === 'path' && drawPoints >= 2) || ((mode === 'building' || mode === 'boundary') && drawPoints >= 3)) && (
              <button className="btn btn-sm btn-primary" onClick={() => drawRef.current?.finish()}>
                Finish
              </button>
            )}
            <button className="btn btn-sm" onClick={() => setMode('select')}>
              Cancel
            </button>
          </div>
        )}
        {recording && (
          <div className="draw-hint">
            <span className="spinner" style={{ borderTopColor: 'var(--danger)' }} />
            <span>
              Recording · {recording.points.length} points{recording.accuracy ? ` · ±${Math.round(recording.accuracy)} m` : ''}
            </span>
            <div className="segmented">
              {PATH_KIND_LABELS.map(([k, label]) => (
                <button key={k} aria-pressed={newPathKind === k} onClick={() => setNewPathKind(k)}>
                  {label}
                </button>
              ))}
            </div>
            <button className="btn btn-sm btn-primary" onClick={() => stopRecording(true)}>
              Save
            </button>
            <button className="btn btn-sm" onClick={() => stopRecording(false)}>
              Discard
            </button>
          </div>
        )}
        {!doc && (
          <div className="status-bar">
            <span className="spinner" /> {loadingText ?? 'Preparing the Studio…'}
          </div>
        )}
      </div>

      <aside className="studio-side">
        <div className="tabs" role="tablist">
          {(
            [
              ['feature', 'Feature'],
              ['layers', 'Layers'],
              ['style', 'Style'],
              ['camera', 'Camera'],
              ['data', 'Data'],
            ] as Array<[Tab, string]>
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="side-body">
          {tab === 'feature' &&
            (selectedFeature ? (
              <FeatureEditor
                key={selectedFeature.properties.id}
                feature={selectedFeature}
                config={style}
                onChange={updateSelected}
                onDelete={deleteSelected}
                onZoom={() => controller?.fitBBox(geometryBBox(selectedFeature.geometry), { maxZoom: 19 })}
                onGps={moveSelectedToGps}
              />
            ) : selection?.kind === 'osm' ? (
              <OsmFeatureView item={selection.item} onAdopt={() => adopt(selection.item)} />
            ) : (
              <div className="muted">
                <p style={{ marginTop: 0 }}>Select something on the map, or use a tool on the left:</p>
                <ul style={{ paddingLeft: 18 }}>
                  <li>
                    <b>Landmark</b> — faculties, hostels, ATMs, gates, shuttle parks…
                  </li>
                  <li>
                    <b>Building</b> — draw a footprint and set its height.
                  </li>
                  <li>
                    <b>Path</b> — footpaths and the shortcuts students really use. Routing picks them up immediately.
                  </li>
                  <li>
                    <b>Boundary</b> — the campus outline.
                  </li>
                </ul>
                <p>Click an OpenStreetMap building or place to adopt and correct it. On campus, use the GPS tools to drop landmarks or record a path as you walk.</p>
                <div className="notice">
                  <Icon name="info" size={16} />
                  <span>Don’t guess positions. Add what you have checked on site or from a reliable source, and keep it unverified until confirmed.</span>
                </div>
              </div>
            ))}
          {tab === 'layers' && doc && (
            <LayersPanel
              style={doc.style}
              onStyle={(s, k) => apply({ ...doc, style: s }, 'push', k)}
              threeD={threeD}
              setThreeD={setThreeD}
              basemap={basemap}
              setBasemap={setBasemap}
              previewTheme={previewTheme}
              setPreviewTheme={setPreviewTheme}
            />
          )}
          {tab === 'style' && doc && (
            <StylePanel
              style={doc.style}
              onStyle={(s, k) => apply({ ...doc, style: s }, 'push', k)}
              editTheme={editTheme}
              setEditTheme={(t) => {
                setEditTheme(t);
                setPreviewTheme(t);
              }}
              onExport={exportStyle}
              onImport={() => styleInput.current?.click()}
            />
          )}
          {tab === 'camera' && doc && <CameraPanel controller={controller} camera={doc.camera} style={doc.style} onCamera={(c) => apply({ ...doc, camera: c })} onStyle={(s, k) => apply({ ...doc, style: s }, 'push', k)} />}
          {tab === 'data' && doc && campus && (
            <DataPanel
              dataset={doc.dataset}
              loaded={loaded}
              savedAt={savedAt}
              saveError={saveError}
              unsaved={unsaved}
              sharedInfo={sharedInfo}
              campusFile={campus.dataset ?? `universities/${universityId}/${campus.id}.geojson`}
              onImport={(m) => {
                importMode.current = m;
                geojsonInput.current?.click();
              }}
              onExportDataset={exportCampus}
              onExportStyle={exportStyle}
              onExportUniversity={exportUniversity}
              onCopy={async () => setToast((await copyText(exportDataset(doc.dataset))) ? 'GeoJSON copied' : 'Copy failed — use Export instead')}
              onReset={() => {
                const synced = syncedRef.current;
                if (!synced || !university || !campus) return;
                if (!window.confirm('Discard your unsaved changes for this campus? Saved changes stay. This cannot be undone.')) return;
                clearDraft(university.id, campus.id);
                historyRef.current = new History(synced);
                dirty.current = false;
                setDoc(synced);
                setUnsaved(0);
                setSavedAt(null);
                setSelection(null);
                setToast('Unsaved changes discarded.');
              }}
              onRefreshOsm={() => reload(true)}
            />
          )}
          {!doc && <p className="muted">{loadingText ?? 'Loading…'}</p>}
        </div>
      </aside>

      <input
        ref={geojsonInput}
        type="file"
        accept=".geojson,.json,application/geo+json,application/json"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file || !historyRef.current) return;
          try {
            const res = importGeoJSON(JSON.parse(await readFileText(file)));
            const cur = historyRef.current.value;
            const ds = importMode.current === 'replace' ? res.dataset : mergeDatasets(cur.dataset, res.dataset);
            apply({ ...cur, dataset: ds });
            setToast(`Imported ${res.imported} feature(s)${res.warnings.length ? ` · ${res.warnings[0]}` : ''}`);
          } catch (err) {
            setToast(`Import failed: ${(err as Error).message}`);
          }
        }}
      />
      <input
        ref={styleInput}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file || !historyRef.current) return;
          try {
            const s = resolveStyleConfig(JSON.parse(await readFileText(file)));
            apply({ ...historyRef.current.value, style: s });
            setToast('Style imported.');
          } catch (err) {
            setToast(`Import failed: ${(err as Error).message}`);
          }
        }}
      />
      {deploying && editor && university && campus && (
        <DeploySheet
          university={university}
          campus={campus}
          editor={editor}
          unsaved={unsaved}
          save={saveAll}
          dataset={() => docRef.current?.dataset ?? null}
          onMarkChecked={markChecked}
          onShow={showFeature}
          onClose={() => setDeploying(false)}
        />
      )}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
