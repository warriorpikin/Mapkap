'use client';

import { CATEGORY_BY_ID, type LandmarkCategory, type StyleConfig, type Verification } from '@kampusone/map-engine';
import { useEffect, useState, type ReactNode } from 'react';
import { markerDataUrl } from '@/map/marker-images';
import { Icon } from './Icon';

const urlCache = new Map<string, string>();

/** Marker image as used on the map (rendered client-side). */
export function MarkerImg({ icon, color, variant = 'o', size = 26, alt = '' }: { icon: string; color: string; variant?: 'v' | 'u' | 'o'; size?: number; alt?: string }) {
  const key = `${icon}|${color}|${variant}`;
  const [src, setSrc] = useState(() => urlCache.get(key) ?? '');
  useEffect(() => {
    if (urlCache.has(key)) {
      setSrc(urlCache.get(key)!);
      return;
    }
    const url = markerDataUrl(icon, color, variant);
    urlCache.set(key, url);
    setSrc(url);
  }, [key, icon, color, variant]);
  if (!src) return <span style={{ width: size, height: size, display: 'inline-block', flex: 'none' }} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} width={size} height={size} alt={alt} style={{ flex: 'none' }} />;
}

export function categoryLook(category: LandmarkCategory, config: StyleConfig, override?: { icon?: string; color?: string }) {
  const def = CATEGORY_BY_ID[category] ?? CATEGORY_BY_ID.other;
  const o = config.markers.categories[category] ?? {};
  return { icon: override?.icon ?? o.icon ?? def.icon, color: override?.color ?? o.color ?? def.color, label: def.label };
}

export function CategoryMarker({ category, config, status, size = 26 }: { category: LandmarkCategory; config: StyleConfig; status?: Verification['status']; size?: number }) {
  const look = categoryLook(category, config);
  return <MarkerImg icon={look.icon} color={look.color} size={size} variant={status === 'verified' ? 'v' : status === 'unverified' ? 'u' : 'o'} />;
}

export function VerificationBadge({ v }: { v: Verification }) {
  if (v.status === 'verified') {
    return (
      <span className="badge badge-verified" title={v.source ? `Source: ${v.source}` : undefined}>
        <Icon name="check" size={13} strokeWidth={2.4} /> Verified
      </span>
    );
  }
  if (v.status === 'unverified') {
    return (
      <span className="badge badge-unverified" title="In the KampusOne dataset but not yet confirmed">
        <Icon name="alert" size={13} /> Unverified
      </span>
    );
  }
  return (
    <span className="badge badge-osm" title="Community data from OpenStreetMap, not yet reviewed by KampusOne">
      OpenStreetMap
    </span>
  );
}

export function Panel({ children, onClose, title, actions, expandedDefault = false }: { children: ReactNode; onClose?: () => void; title?: ReactNode; actions?: ReactNode; expandedDefault?: boolean }) {
  const [expanded, setExpanded] = useState(expandedDefault);
  return (
    <aside className={`panel${expanded ? ' expanded' : ''}`} aria-label={typeof title === 'string' ? title : undefined}>
      <button className="panel-handle" onClick={() => setExpanded((e) => !e)} aria-label={expanded ? 'Collapse panel' : 'Expand panel'}>
        <span />
      </button>
      {(title || onClose) && (
        <div className="panel-header">
          <h2>{title}</h2>
          {actions}
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <Icon name="close" />
            </button>
          )}
        </div>
      )}
      <div className="panel-body">{children}</div>
    </aside>
  );
}

export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onDone, 3200);
    return () => clearTimeout(t);
  }, [message, onDone]);
  if (!message) return null;
  return (
    <div className="toast" role="status">
      {message}
    </div>
  );
}
