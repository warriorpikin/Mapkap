'use client';

import { buildMapStyle, DEFAULT_STYLE_CONFIG, type UniversityConfig } from '@kampusone/map-engine';
import type { Map as MLMap, Marker, StyleSpecification } from 'maplibre-gl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { campusOne, useEditor } from '@/lib/editor';
import { ATTRIBUTION, env } from '@/lib/env';
import { useTheme } from '@/lib/theme';
import { forgetRegistry, useRegistry } from '@/lib/use-registry';
import { loadMapLibre } from '@/map/maplibre-adapter';
import { Icon } from '../ui/Icon';

function campusHref(mode: 'map' | 'studio', u: UniversityConfig, campusId?: string) {
  const base = mode === 'studio' ? `/studio/${u.id}` : `/u/${u.id}`;
  return campusId && campusId !== u.defaultCampus ? `${base}?campus=${campusId}` : base;
}
const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const PAGE = 40;

export function Directory({ mode }: { mode: 'map' | 'studio' }) {
  const { registry, error } = useRegistry();
  const { editor, state } = useEditor();
  const { resolved } = useTheme();
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const router = useRouter();
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markerRef = useRef<Marker | null>(null);

  // Adding a campus: the person taps where it is.
  const [adding, setAdding] = useState<UniversityConfig | null>(null);
  const [name, setName] = useState('Main campus');
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const addingRef = useRef(false);
  addingRef.current = !!adding;

  const universities = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = registry?.universities ?? [];
    if (!words.length) return list;
    return list.filter((u) => {
      const text = [u.name, u.shortName, u.city, u.state, ...u.campuses.map((c) => c.name)].join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [registry, query]);
  useEffect(() => setShown(PAGE), [query]);
  const campuses = registry?.universities.reduce((n, u) => n + u.campuses.length, 0) ?? 0;

  // Overview map: one dot per campus
  useEffect(() => {
    if (!registry || !mapEl.current) return;
    let disposed = false;
    const features = registry.universities.flatMap((u) =>
      u.campuses
        .filter((c) => c.anchor)
        .map((c) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [c.anchor!.lng, c.anchor!.lat] },
          properties: { href: campusHref(mode, u, c.id), label: u.campuses.length > 1 ? `${u.shortName} · ${c.name}` : u.shortName, drawn: (c.live?.places ?? 0) > 0 },
        })),
    );
    void loadMapLibre().then((lib) => {
      if (disposed || !mapEl.current) return;
      const style = buildMapStyle(DEFAULT_STYLE_CONFIG, { theme: resolved, threeD: false, vectorTilesUrl: env.vectorTilesUrl, glyphs: env.glyphsUrl });
      const map = new lib.Map({ container: mapEl.current, style: style as unknown as StyleSpecification, center: [8, 9], zoom: 5, attributionControl: false });
      map.addControl(new lib.AttributionControl({ compact: true, customAttribution: ATTRIBUTION }), 'bottom-right');
      map.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
      mapRef.current = map;
      const ink = resolved === 'dark' ? '#ecebe8' : '#1c1c1a';
      map.on('load', () => {
        map.addSource('unis', { type: 'geojson', data: { type: 'FeatureCollection', features } });
        map.addLayer({
          id: 'unis-dot',
          type: 'circle',
          source: 'unis',
          paint: {
            'circle-radius': ['case', ['get', 'drawn'], 8, 5.5],
            'circle-color': ['case', ['get', 'drawn'], '#0b8f5a', resolved === 'dark' ? '#8d9299' : '#6d7278'],
            'circle-stroke-color': resolved === 'dark' ? '#111214' : '#ffffff',
            'circle-stroke-width': 2,
          },
        });
        map.addLayer({
          id: 'unis-label',
          type: 'symbol',
          source: 'unis',
          layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top' },
          paint: { 'text-color': ink, 'text-halo-color': resolved === 'dark' ? '#111214' : '#ffffff', 'text-halo-width': 1.5 },
        });
        if (features.length) {
          const lngs = features.map((f) => f.geometry.coordinates[0]);
          const lats = features.map((f) => f.geometry.coordinates[1]);
          map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 60, maxZoom: 11, duration: 0 });
        }
        map.on('click', (e) => {
          if (addingRef.current) {
            setPoint({ lat: Number(e.lngLat.lat.toFixed(6)), lng: Number(e.lngLat.lng.toFixed(6)) });
            return;
          }
          const href = map.queryRenderedFeatures(e.point, { layers: ['unis-dot'] })[0]?.properties?.href;
          if (typeof href === 'string') router.push(href);
        });
        map.on('mouseenter', 'unis-dot', () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', 'unis-dot', () => (map.getCanvas().style.cursor = addingRef.current ? 'crosshair' : ''));
      });
    });
    return () => {
      disposed = true;
      markerRef.current = null;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, [registry, resolved, mode, router]);

  useEffect(() => {
    const map = mapRef.current;
    if (map) map.getCanvas().style.cursor = adding ? 'crosshair' : '';
    markerRef.current?.remove();
    markerRef.current = null;
    if (!map || !point) return;
    void loadMapLibre().then((lib) => {
      if (mapRef.current !== map) return;
      markerRef.current = new lib.Marker({ color: '#0b8f5a' }).setLngLat([point.lng, point.lat]).addTo(map);
    });
  }, [adding, point]);

  const startAdding = (u: UniversityConfig) => {
    setAdding(u);
    setPoint(null);
    setProblem(null);
    setName(u.campuses.length ? '' : 'Main campus');
  };
  const here = () => {
    setProblem(null);
    navigator.geolocation?.getCurrentPosition(
      (p) => {
        const at = { lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) };
        setPoint(at);
        mapRef.current?.flyTo({ center: [at.lng, at.lat], zoom: 15 });
      },
      () => setProblem('Your location is not available. Tap the campus on the map instead.'),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  const saveCampus = async () => {
    if (!adding?.platformId || !point || busy) return;
    setBusy(true);
    const r = await campusOne<{ id: string; slug: string }>('map-editor/campuses', { universityId: adding.platformId, name: name.trim(), latitude: point.lat, longitude: point.lng });
    setBusy(false);
    if (!r.ok) {
      setProblem(r.error);
      return;
    }
    forgetRegistry();
    // A full load, so the new campus is in the list the Studio reads.
    window.location.assign(`/studio/${adding.id}?campus=${r.data.slug}`);
  };

  const mayAdd = mode === 'studio' && editor?.canDeploy;
  return (
    <div className="directory">
      <div className="directory-list">
        <div className="directory-header">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <Icon name="map" size={17} />
            </span>
            Mapkap
            {mode === 'studio' && state !== 'checking' && (
              <span className={`badge ${editor ? 'badge-verified' : 'badge-osm'}`} title={editor ? editor.label : undefined}>
                {editor ? (editor.canDeploy ? 'Save and deploy' : 'Save only') : 'View only'}
              </span>
            )}
          </div>
          <p>{mode === 'studio' ? 'Pick a school, then the campus you want to draw.' : 'Campus maps for Campus One: buildings, paths, places and walking directions.'}</p>
          {mode === 'studio' && (state === 'none' || state === 'ended') && (
            <div className="notice" style={{ marginTop: 12 }}>
              <Icon name="info" size={16} />
              <span>{state === 'ended' ? 'Your map link has ended. ' : ''}You can draw here, and your work stays on this device. To save and deploy, open the map link a Campus One admin sent you.</span>
            </div>
          )}
          <div className="search-box search-box-flat">
            <Icon name="search" style={{ margin: '0 6px 0 8px', color: 'var(--text-3)' }} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search school, short name or state" aria-label="Search schools" />
            {query && (
              <button className="icon-btn" onClick={() => setQuery('')} aria-label="Clear search">
                <Icon name="close" size={16} />
              </button>
            )}
          </div>
          {registry && <p className="small muted">{query ? plural(universities.length, 'school') : `${plural(registry.universities.length, 'school')} · ${plural(campuses, 'campus', 'campuses')} on the map`}</p>}
        </div>
        <div className="directory-scroll">
          {error && (
            <div className="notice notice-danger">
              <Icon name="alert" size={16} />
              <span style={{ whiteSpace: 'pre-wrap' }}>{error}</span>
            </div>
          )}
          {!registry && !error && (
            <div aria-label="Loading schools" role="status">
              {Array.from({ length: 7 }, (_, i) => (
                <div className="uni skeleton-row" key={i} />
              ))}
            </div>
          )}
          {universities.slice(0, shown).map((u) => (
            <section className="uni" key={u.id} aria-label={u.name}>
              <h2>
                {u.name} <span className="muted">{u.shortName}</span>
              </h2>
              {u.campuses.length > 0 ? (
                <ul className="campus-list">
                  {u.campuses.map((c) => (
                    <li key={c.id}>
                      <Link href={campusHref(mode, u, c.id)}>
                        <span className={`dot${(c.live?.places ?? 0) > 0 ? ' dot-on' : ''}`} aria-hidden="true" />
                        <span className="campus-name">{c.name}</span>
                        <span className="campus-count">
                          {c.live?.places ? `${plural(c.live.places, 'place')} · ${plural(c.live.paths, 'path')}` : c.platformId ? 'Nothing live yet' : 'Not in the app yet'}
                        </span>
                        <Icon name={mode === 'studio' ? 'edit' : 'map'} size={16} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                !mayAdd && <p className="small muted uni-empty">No campus on the map yet</p>
              )}
              {mayAdd && u.platformId && (
                <button className="btn btn-sm uni-add" onClick={() => startAdding(u)}>
                  <Icon name="plus" size={14} /> Add {u.campuses.length ? 'another ' : 'a '}campus
                </button>
              )}
            </section>
          ))}
          {universities.length > shown && (
            <button className="btn btn-block" onClick={() => setShown((n) => n + PAGE)}>
              Show more schools
            </button>
          )}
          {registry && universities.length === 0 && <p className="muted" style={{ padding: 12 }}>No school matches “{query}”. Schools are added in the Campus One dashboard.</p>}
        </div>
        <div className="directory-footer">
          {mode === 'studio' ? <Link href="/">See the public map</Link> : <Link href="/studio">Edit a map</Link>}
          <span>
            Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>
          </span>
        </div>
      </div>
      <div className="directory-map">
        <div ref={mapEl} style={{ position: 'absolute', inset: 0 }} />
        {adding && (
          <form
            className="floating add-campus"
            onSubmit={(e) => {
              e.preventDefault();
              void saveCampus();
            }}
          >
            <strong>New campus for {adding.shortName}</strong>
            <p className="small muted">{point ? `${point.lat}, ${point.lng}` : 'Zoom in and tap the middle of the campus.'}</p>
            <label className="field">
              <span>Campus name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={120} required placeholder="Main campus" />
            </label>
            {problem && (
              <p className="small" style={{ color: 'var(--danger)' }} role="alert">
                {problem}
              </p>
            )}
            <div className="row">
              <button className="btn btn-sm" type="button" onClick={here}>
                <Icon name="gps" size={14} /> I’m there now
              </button>
              <span style={{ flex: 1 }} />
              <button className="btn btn-sm" type="button" onClick={() => setAdding(null)}>
                Cancel
              </button>
              <button className="btn btn-sm btn-primary" type="submit" disabled={!point || busy || name.trim().length < 2}>
                {busy ? 'Adding…' : 'Add campus'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
