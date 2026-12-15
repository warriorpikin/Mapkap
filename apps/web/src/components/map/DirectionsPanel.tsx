'use client';

import { formatDistance, formatDuration, type Landmark, type Position, type RouteResult, type RouteStep, type SearchIndex, type StyleConfig, type TravelMode } from '@kampusone/map-engine';
import { useMemo, useState } from 'react';
import { Panel } from '../ui/common';
import { Icon, type IconName } from '../ui/Icon';
import { ResultRow } from './SearchBar';

export type Endpoint = { kind: 'landmark'; landmark: Landmark } | { kind: 'me' } | { kind: 'point'; coordinate: Position; label: string };

export function endpointLabel(e: Endpoint | null): string {
  if (!e) return '';
  if (e.kind === 'me') return 'Your location';
  if (e.kind === 'landmark') return e.landmark.name;
  return e.label;
}

function EndpointField({
  value,
  onChange,
  placeholder,
  index,
  config,
  near,
  isEnd,
  onPickOnMap,
}: {
  value: Endpoint | null;
  onChange: (e: Endpoint | null) => void;
  placeholder: string;
  index: SearchIndex | null;
  config: StyleConfig;
  near: Position | null;
  isEnd?: boolean;
  onPickOnMap: () => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const shown = text ?? endpointLabel(value);
  const results = useMemo(() => (index && text?.trim() ? index.search(text, { near: near ?? undefined, limit: 6 }) : []), [index, text, near]);
  const done = (e: Endpoint | null) => {
    onChange(e);
    setText(null);
    setFocused(false);
  };
  return (
    <div className="dir-field">
      <span className={`dot${isEnd ? ' dot-end' : ''}`} />
      <input
        className="input"
        value={shown}
        placeholder={placeholder}
        aria-label={placeholder}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        onChange={(e) => setText(e.target.value)}
      />
      {focused && (
        <div className="dir-suggest" role="listbox">
          <button className="result" onMouseDown={(e) => e.preventDefault()} onClick={() => done({ kind: 'me' })}>
            <Icon name="locate" />
            <span className="result-text">Your location</span>
          </button>
          <button
            className="result"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setFocused(false);
              setText(null);
              onPickOnMap();
            }}
          >
            <Icon name="crosshair" />
            <span className="result-text">Choose on map</span>
          </button>
          {results.map((r) => (
            <div key={r.landmark.id} onMouseDown={(e) => e.preventDefault()}>
              <ResultRow r={r} config={config} onPick={(l) => done({ kind: 'landmark', landmark: l })} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const MANEUVER_ICON: Record<RouteStep['maneuver'], IconName> = {
  depart: 'navigate',
  continue: 'chevron-up',
  'slight-left': 'back',
  left: 'back',
  'sharp-left': 'back',
  'slight-right': 'back',
  right: 'back',
  'sharp-right': 'back',
  'u-turn': 'refresh',
  arrive: 'pin',
};
const MANEUVER_ROTATE: Partial<Record<RouteStep['maneuver'], number>> = {
  'slight-left': 45,
  'sharp-left': -30,
  'slight-right': 135,
  right: 180,
  'sharp-right': 210,
};

interface Props {
  origin: Endpoint | null;
  destination: Endpoint | null;
  setOrigin: (e: Endpoint | null) => void;
  setDestination: (e: Endpoint | null) => void;
  mode: TravelMode;
  setMode: (m: TravelMode) => void;
  result: RouteResult | null;
  message: string | null;
  index: SearchIndex | null;
  config: StyleConfig;
  near: Position | null;
  onPickOnMap: (which: 'origin' | 'destination') => void;
  onStart: () => void;
  onClose: () => void;
  onStep: (s: RouteStep) => void;
}

export function DirectionsPanel(p: Props) {
  const r = p.result;
  return (
    <Panel title="Directions" onClose={p.onClose}>
      <div className="dir-fields">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <EndpointField value={p.origin} onChange={p.setOrigin} placeholder="Choose starting point" index={p.index} config={p.config} near={p.near} onPickOnMap={() => p.onPickOnMap('origin')} />
          <EndpointField value={p.destination} onChange={p.setDestination} placeholder="Choose destination" index={p.index} config={p.config} near={p.near} isEnd onPickOnMap={() => p.onPickOnMap('destination')} />
        </div>
        <button
          className="icon-btn"
          aria-label="Swap start and destination"
          onClick={() => {
            const o = p.origin;
            p.setOrigin(p.destination);
            p.setDestination(o);
          }}
        >
          <Icon name="swap" />
        </button>
      </div>

      <div style={{ marginTop: 12 }}>
        <div className="segmented" role="group" aria-label="Travel mode">
          <button aria-pressed={p.mode === 'walk'} onClick={() => p.setMode('walk')}>
            <Icon name="walk" size={17} /> Walk
          </button>
          <button aria-pressed={p.mode === 'drive'} onClick={() => p.setMode('drive')}>
            <Icon name="car" size={17} /> Drive
          </button>
        </div>
      </div>

      {p.message && (
        <div className="notice" style={{ marginTop: 14 }}>
          <Icon name="info" size={16} />
          <span>{p.message}</span>
        </div>
      )}

      {r && !r.ok && (
        <div className="notice notice-warn" style={{ marginTop: 14 }}>
          <Icon name="alert" size={16} />
          <span>
            {r.reason === 'no-network'
              ? `No ${p.mode === 'walk' ? 'walkable paths' : 'roads'} are mapped here yet.`
              : r.reason === 'too-far-from-network'
                ? 'One of the points is too far from any mapped path.'
                : 'The mapped paths between these points are not connected.'}{' '}
            Straight-line estimate: {formatDistance(r.straightLine.distance)}, about {formatDuration(r.straightLine.duration)} on foot. You can draw the missing paths in the Studio.
          </span>
        </div>
      )}

      {r && r.ok && (
        <>
          <div className="summary">
            <strong>{formatDuration(r.route.duration)}</strong>
            <span className="muted">{formatDistance(r.route.distance)}</span>
          </div>
          <div className="small muted">
            {p.mode === 'walk'
              ? r.route.footpathShare > 0.05
                ? `${Math.round(r.route.footpathShare * 100)}% on footpaths and shortcuts`
                : 'Mostly along roads'
              : 'Along campus roads'}
            {r.route.offNetwork.start + r.route.offNetwork.end > 20 ? ' · includes a short walk to the nearest mapped path' : ''}
          </div>
          <div className="panel-actions">
            <button className="btn btn-primary" onClick={p.onStart}>
              <Icon name="navigate" size={17} /> Start
            </button>
          </div>
          <ol className="steps">
            {r.route.steps.map((s, i) => (
              <li key={i} onClick={() => p.onStep(s)} style={{ cursor: 'pointer' }}>
                <span className="step-icon">
                  <Icon name={MANEUVER_ICON[s.maneuver]} size={16} style={{ transform: `rotate(${MANEUVER_ROTATE[s.maneuver] ?? 0}deg)` }} />
                </span>
                <span>
                  <div>{s.instruction}</div>
                  {s.distance > 0 && <div className="step-dist">{formatDistance(s.distance)}</div>}
                </span>
              </li>
            ))}
          </ol>
          <p className="small muted" style={{ marginTop: 12 }}>
            Times assume a walking speed of about 4.8 km/h. Routes use OpenStreetMap paths plus KampusOne footpaths and shortcuts.
          </p>
        </>
      )}
    </Panel>
  );
}
