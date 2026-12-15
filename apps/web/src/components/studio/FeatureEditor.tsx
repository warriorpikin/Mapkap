'use client';

import {
  CATEGORIES,
  describeOsmTags,
  ICONS,
  ICON_KEYS,
  needsRecapture,
  type CampusFeature,
  type CampusFeatureProperties,
  type LandmarkCategory,
  type OsmArea,
  type OsmLine,
  type OsmPoint,
  type PathKind,
  type StyleConfig,
} from '@kampusone/map-engine';
import { useState } from 'react';
import { imageFileToDataUrl } from '@/lib/platform';
import { categoryLook, MarkerImg } from '../ui/common';
import { Icon } from '../ui/Icon';

type Patch = Partial<CampusFeatureProperties>;

interface Props {
  feature: CampusFeature;
  config: StyleConfig;
  onChange: (patch: Patch, coalesceKey?: string) => void;
  onDelete: () => void;
  onZoom: () => void;
  /** Move a point feature to the device's GPS position. */
  onGps?: () => void;
}

const KIND_LABEL = { landmark: 'Landmark', building: 'Building', path: 'Path', boundary: 'Campus boundary' } as const;
const PATH_KINDS: Array<{ id: PathKind; label: string }> = [
  { id: 'footway', label: 'Footpath' },
  { id: 'shortcut', label: 'Pedestrian shortcut' },
  { id: 'road', label: 'Road' },
  { id: 'steps', label: 'Steps' },
];

function num(v: string): number | undefined {
  if (v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function FeatureEditor({ feature: f, config, onChange, onDelete, onZoom, onGps }: Props) {
  const p = f.properties;
  const id = p.id;
  const key = (field: string) => `${id}:${field}`;
  const [newPhoto, setNewPhoto] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const v = p.verification;
  const look = p.category ? categoryLook(p.category, config, { icon: p.icon, color: p.color }) : null;
  const info = Object.entries(p.info ?? {});

  const setInfo = (entries: Array<[string, string]>) => onChange({ info: Object.fromEntries(entries) }, key('info'));

  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <div className="row">
          {look && <MarkerImg icon={look.icon} color={look.color} variant={v.status === 'verified' ? 'v' : 'u'} size={24} />}
          <strong>{KIND_LABEL[p.kind]}</strong>
          <span className="mono muted">{id}</span>
        </div>
        <div className="row" style={{ gap: 2 }}>
          <button className="icon-btn" onClick={onZoom} aria-label="Zoom to feature" title="Zoom to feature">
            <Icon name="search" size={18} />
          </button>
          <button className="icon-btn" onClick={onDelete} aria-label="Delete feature" title="Delete (Del)" style={{ color: 'var(--danger)' }}>
            <Icon name="trash" size={18} />
          </button>
        </div>
      </div>

      {needsRecapture(p) && (
        <div className="notice notice-warn" style={{ marginBottom: 12 }}>
          <Icon name="alert" size={16} />
          <span>This position was reconstructed from Google Maps screenshots and can’t be published. Stand at the place and tap “Move to my GPS position”.</span>
        </div>
      )}
      {onGps && f.geometry.type === 'Point' && (
        <button className="btn btn-block" style={{ marginBottom: 14 }} onClick={onGps}>
          <Icon name="gps" size={17} /> Move to my GPS position
        </button>
      )}

      <label className="field">
        <span>Name</span>
        <input className="input" value={p.name ?? ''} onChange={(e) => onChange({ name: e.target.value || undefined }, key('name'))} placeholder={p.kind === 'path' ? 'Optional' : 'e.g. Faculty of Engineering'} />
      </label>

      {p.kind !== 'boundary' && (
        <label className="field">
          <span>Other names (comma separated, used by search)</span>
          <input
            className="input"
            value={(p.aliases ?? []).join(', ')}
            onChange={(e) =>
              onChange(
                {
                  aliases: e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
                },
                key('aliases'),
              )
            }
            placeholder="e.g. LT1, Eng Faculty"
          />
        </label>
      )}

      {(p.kind === 'landmark' || p.kind === 'building') && (
        <div className="row">
          <label className="field">
            <span>Category</span>
            <select className="select" value={p.category ?? ''} onChange={(e) => onChange({ category: (e.target.value || undefined) as LandmarkCategory | undefined })}>
              {p.kind === 'building' && <option value="">— none —</option>}
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Icon</span>
            <select className="select" value={p.icon ?? ''} onChange={(e) => onChange({ icon: e.target.value || undefined })}>
              <option value="">Category default</option>
              {ICON_KEYS.map((k) => (
                <option key={k} value={k}>
                  {ICONS[k].label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {p.kind !== 'boundary' && (
        <label className="field">
          <span>Description</span>
          <textarea className="textarea" value={p.description ?? ''} onChange={(e) => onChange({ description: e.target.value || undefined }, key('description'))} />
        </label>
      )}

      {p.kind === 'building' && (
        <div className="row">
          <label className="field">
            <span>Height (m)</span>
            <input className="input" type="number" min={0} step={0.5} value={p.height ?? ''} onChange={(e) => onChange({ height: num(e.target.value) }, key('height'))} placeholder={`${config.buildings.defaultHeight}`} />
          </label>
          <label className="field">
            <span>Floors</span>
            <input className="input" type="number" min={0} step={1} value={p.levels ?? ''} onChange={(e) => onChange({ levels: num(e.target.value) }, key('levels'))} />
          </label>
          <label className="field">
            <span>Base (m)</span>
            <input className="input" type="number" min={0} step={0.5} value={p.minHeight ?? ''} onChange={(e) => onChange({ minHeight: num(e.target.value) }, key('minHeight'))} placeholder="0" />
          </label>
        </div>
      )}

      {p.kind === 'path' && (
        <>
          <label className="field">
            <span>Path type</span>
            <select className="select" value={p.pathKind ?? 'footway'} onChange={(e) => onChange({ pathKind: e.target.value as PathKind })}>
              {PATH_KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={p.pathKind === 'road' ? p.vehicles !== false : p.vehicles === true} onChange={(e) => onChange({ vehicles: e.target.checked })} />
            Vehicles can use it
          </label>
          <label className="check">
            <input type="checkbox" checked={p.oneway === true} onChange={(e) => onChange({ oneway: e.target.checked || undefined })} />
            One-way for vehicles (in drawing direction)
          </label>
        </>
      )}

      <div className="row" style={{ margin: '4px 0 12px' }}>
        <label className="check" style={{ flex: 1 }}>
          <input type="checkbox" checked={Boolean(p.color)} onChange={(e) => onChange({ color: e.target.checked ? (look?.color ?? '#5b3fa8') : undefined })} />
          Custom colour
        </label>
        {p.color && <input type="color" value={p.color} onChange={(e) => onChange({ color: e.target.value }, key('color'))} aria-label="Feature colour" />}
      </div>

      {p.kind !== 'boundary' && p.kind !== 'path' && (
        <section>
          <h3>Photos</h3>
          <div className="photo-strip" style={{ margin: '0 0 8px', padding: 0 }}>
            {(p.photos ?? []).map((src, i) => (
              <div key={src.slice(0, 80) + i} style={{ position: 'relative' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" style={{ height: 80 }} />
                <button
                  className="icon-btn"
                  style={{ position: 'absolute', top: 2, right: 2, width: 26, height: 26, background: 'var(--surface)' }}
                  aria-label="Remove photo"
                  onClick={() => onChange({ photos: (p.photos ?? []).filter((_, j) => j !== i) })}
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
            ))}
          </div>
          <div className="row">
            <input className="input" value={newPhoto} onChange={(e) => setNewPhoto(e.target.value)} placeholder="https://… or photos/uniben/…" />
            <button
              className="btn btn-sm"
              disabled={!newPhoto.trim()}
              onClick={() => {
                onChange({ photos: [...(p.photos ?? []), newPhoto.trim()] });
                setNewPhoto('');
              }}
            >
              Add
            </button>
          </div>
          <label className="btn btn-sm" style={{ marginTop: 8 }}>
            <Icon name="upload" size={15} /> Add from device
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  setPhotoError(null);
                  const url = await imageFileToDataUrl(file);
                  onChange({ photos: [...(p.photos ?? []), url] });
                } catch (err) {
                  setPhotoError((err as Error).message);
                }
              }}
            />
          </label>
          <p className="small muted">Photos from your device are embedded in the export. For the repository, prefer committing images to data/photos and linking them.</p>
          {photoError && <p className="small" style={{ color: 'var(--danger)' }}>{photoError}</p>}
        </section>
      )}

      {p.kind !== 'boundary' && (
        <section style={{ marginTop: 18 }}>
          <h3>Additional information</h3>
          {info.map(([k, val], i) => (
            <div className="kv-row" key={i}>
              <input className="input" value={k} onChange={(e) => setInfo(info.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} aria-label="Field name" />
              <input className="input" value={val} onChange={(e) => setInfo(info.map((x, j) => (j === i ? [x[0], e.target.value] : x)))} aria-label="Field value" />
              <button className="icon-btn" style={{ width: 28, height: 36 }} aria-label="Remove field" onClick={() => setInfo(info.filter((_, j) => j !== i))}>
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
          <button
            className="btn btn-sm"
            onClick={() => {
              let name = 'Opening hours';
              let n = 2;
              while (info.some(([k]) => k === name)) name = `Field ${n++}`;
              setInfo([...info, [name, '']]);
            }}
          >
            <Icon name="plus" size={15} /> Add field
          </button>
        </section>
      )}

      <section style={{ marginTop: 18 }}>
        <h3>Verification</h3>
        <div className="segmented" style={{ marginBottom: 12 }}>
          <button aria-pressed={v.status !== 'verified'} onClick={() => onChange({ verification: { ...v, status: 'unverified' } })}>
            Unverified
          </button>
          <button
            aria-pressed={v.status === 'verified'}
            onClick={() => onChange({ verification: { ...v, status: 'verified', verifiedAt: v.verifiedAt ?? new Date().toISOString().slice(0, 10) } })}
          >
            <Icon name="check" size={15} /> Verified
          </button>
        </div>
        <label className="field">
          <span>Source {v.status === 'verified' && '(required)'}</span>
          <input className="input" value={v.source ?? ''} onChange={(e) => onChange({ verification: { ...v, source: e.target.value || undefined } }, key('vsource'))} placeholder="e.g. Site survey with GPS, Works & Estate site plan" />
        </label>
        {v.status === 'verified' && !v.source && (
          <div className="notice notice-warn" style={{ marginBottom: 12 }}>
            <Icon name="alert" size={16} /> Say how this was verified so others can trust it.
          </div>
        )}
        <div className="row">
          <label className="field">
            <span>Verified by</span>
            <input className="input" value={v.verifiedBy ?? ''} onChange={(e) => onChange({ verification: { ...v, verifiedBy: e.target.value || undefined } }, key('vby'))} placeholder="Name or GitHub handle" />
          </label>
          <label className="field">
            <span>Date</span>
            <input className="input" type="date" value={v.verifiedAt?.slice(0, 10) ?? ''} onChange={(e) => onChange({ verification: { ...v, verifiedAt: e.target.value || undefined } })} />
          </label>
        </div>
        <label className="field">
          <span>Notes</span>
          <input className="input" value={v.notes ?? ''} onChange={(e) => onChange({ verification: { ...v, notes: e.target.value || undefined } }, key('vnotes'))} />
        </label>
        {p.osmRef && (
          <p className="small muted">
            Adopted from <a href={`https://www.openstreetmap.org/${p.osmRef}`} target="_blank" rel="noopener">OpenStreetMap {p.osmRef}</a>. Consider fixing the original on OpenStreetMap too.
          </p>
        )}
      </section>

      <p className="small muted" style={{ marginTop: 16 }}>
        Drag the orange handles to move points. Drag a white midpoint to add a corner; double-click a corner to remove it. With a mouse you can drag the shape itself to move it.
      </p>
    </div>
  );
}

export function OsmFeatureView({ item, onAdopt }: { item: OsmArea | OsmPoint | OsmLine; onAdopt: () => void }) {
  const tags = Object.entries(item.properties.tags);
  return (
    <div>
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="badge badge-osm">OpenStreetMap</span>
        <strong>{item.properties.tags.name ?? describeOsmTags(item.properties.tags)}</strong>
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        This comes from OpenStreetMap and is read-only here. Adopt it to copy it into the KampusOne dataset, where you can move, reshape, rename and verify it. The original stays on OpenStreetMap.
      </p>
      <button className="btn btn-primary btn-block" onClick={onAdopt}>
        <Icon name="download" size={17} /> Adopt into KampusOne dataset
      </button>
      <table className="info-table" style={{ marginTop: 14 }}>
        <tbody>
          {tags.map(([k, v]) => (
            <tr key={k}>
              <th className="mono">{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small" style={{ marginTop: 10 }}>
        <a href={`https://www.openstreetmap.org/${item.properties.osmRef}`} target="_blank" rel="noopener">
          View {item.properties.osmRef} on openstreetmap.org <Icon name="external" size={13} style={{ verticalAlign: '-2px' }} />
        </a>
      </p>
    </div>
  );
}
