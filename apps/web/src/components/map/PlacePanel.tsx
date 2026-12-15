'use client';

import { CATEGORY_BY_ID, formatDistance, joinUrl, type Landmark, type StyleConfig } from '@kampusone/map-engine';
import Link from 'next/link';
import { env } from '@/lib/env';
import { CategoryMarker, Panel, VerificationBadge } from '../ui/common';
import { Icon } from '../ui/Icon';

interface Props {
  landmark: Landmark;
  config: StyleConfig;
  distance: number | null;
  studioHref: string;
  onClose: () => void;
  onDirections: () => void;
  onStartHere: () => void;
  onShare: () => void;
}

function photoUrl(p: string) {
  return /^(https?:|data:)/.test(p) ? p : joinUrl(env.dataBaseUrl, p);
}

export function PlacePanel({ landmark: l, config, distance, studioHref, onClose, onDirections, onStartHere, onShare }: Props) {
  const v = l.verification;
  const info = Object.entries(l.info);
  return (
    <Panel title={l.name} onClose={onClose}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <CategoryMarker category={l.category} config={config} status={v.status} size={22} />
        <span className="muted">{CATEGORY_BY_ID[l.category]?.label ?? 'Place'}</span>
        <VerificationBadge v={v} />
        {distance !== null && <span className="muted small">· {formatDistance(distance)} away</span>}
      </div>

      <div className="panel-actions">
        <button className="btn btn-primary" onClick={onDirections}>
          <Icon name="directions" size={18} /> Directions
        </button>
        <button className="btn" onClick={onStartHere}>
          Start here
        </button>
        <button className="btn" onClick={onShare} aria-label="Copy link">
          <Icon name="share" size={17} /> Share
        </button>
      </div>

      {l.photos.length > 0 && (
        <div className="photo-strip">
          {l.photos.map((p) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p} src={photoUrl(p)} alt={`Photo of ${l.name}`} loading="lazy" />
          ))}
        </div>
      )}

      {l.description && <p style={{ marginTop: 0 }}>{l.description}</p>}
      {l.aliases.length > 0 && (
        <p className="small muted" style={{ marginTop: 0 }}>
          Also known as: {l.aliases.join(', ')}
        </p>
      )}

      {info.length > 0 && (
        <table className="info-table" style={{ marginBottom: 14 }}>
          <tbody>
            {info.map(([k, val]) => (
              <tr key={k}>
                <th>{k}</th>
                <td>{/^https?:\/\//.test(val) ? <a href={val} target="_blank" rel="noopener">{val}</a> : val}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {v.status === 'osm' ? (
        <div className="notice">
          <Icon name="info" size={16} />
          <span>
            From OpenStreetMap ({l.osmRef ? <a href={`https://www.openstreetmap.org/${l.osmRef}`} target="_blank" rel="noopener">{l.osmRef}</a> : 'community data'}). KampusOne has not verified this yet.
          </span>
        </div>
      ) : v.status === 'unverified' ? (
        <div className="notice notice-warn">
          <Icon name="alert" size={16} />
          <span>Added to KampusOne but not yet confirmed on the ground.{v.source ? ` Source: ${v.source}.` : ''}</span>
        </div>
      ) : (
        <div className="notice notice-ok">
          <Icon name="check" size={16} />
          <span>
            Verified{v.verifiedBy ? ` by ${v.verifiedBy}` : ''}
            {v.verifiedAt ? ` on ${v.verifiedAt.slice(0, 10)}` : ''}
            {v.source ? ` · ${v.source}` : ''}.
          </span>
        </div>
      )}

      <hr className="divider" />
      <div className="row small muted" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <span className="mono">
          {l.coordinate[1].toFixed(6)}, {l.coordinate[0].toFixed(6)}
        </span>
        <Link href={studioHref}>
          <Icon name="edit" size={14} style={{ verticalAlign: '-2px' }} /> Correct this place
        </Link>
      </div>
    </Panel>
  );
}
