'use client';

import { formatDistance, type Landmark, type LandmarkCategory, type SearchIndex, type SearchResult, type StyleConfig, CATEGORY_BY_ID, type Position } from '@kampusone/map-engine';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CategoryMarker } from '../ui/common';
import { Icon } from '../ui/Icon';

export const CHIP_CATEGORIES: LandmarkCategory[] = ['faculty', 'hostel', 'food', 'library', 'lecture_hall', 'atm_bank', 'gate', 'shuttle_park', 'medical', 'admin', 'sports', 'religious', 'shop'];

export function ResultRow({ r, config, onPick, selected }: { r: SearchResult | { landmark: Landmark; distance?: number }; config: StyleConfig; onPick: (l: Landmark) => void; selected?: boolean }) {
  const l = r.landmark;
  return (
    <button className="result" onClick={() => onPick(l)} aria-selected={selected} role="option">
      <CategoryMarker category={l.category} config={config} status={l.verification.status} />
      <span className="result-text">
        <span className="result-name" style={{ display: 'block' }}>
          {l.name}
        </span>
        <span className="result-meta">
          {CATEGORY_BY_ID[l.category]?.label ?? 'Place'} · {l.verification.status === 'verified' ? 'Verified' : l.verification.status === 'unverified' ? 'Unverified' : 'OpenStreetMap'}
        </span>
      </span>
      {typeof r.distance === 'number' && <span className="result-dist">{formatDistance(r.distance)}</span>}
    </button>
  );
}

interface Props {
  index: SearchIndex | null;
  config: StyleConfig;
  near: Position | null;
  placeholder: string;
  onPick: (l: Landmark) => void;
  onCategory?: (c: LandmarkCategory | null) => void;
  activeCategory?: LandmarkCategory | null;
  showChips?: boolean;
  leading?: ReactNode;
  value?: string;
  onClear?: () => void;
}

export function SearchBar({ index, config, near, placeholder, onPick, onCategory, activeCategory, showChips = true, leading, value, onClear }: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (value !== undefined) setQuery(value);
  }, [value]);

  const results = useMemo(() => (index && query.trim() ? index.search(query, { near: near ?? undefined, limit: 10 }) : []), [index, query, near]);

  useEffect(() => setCursor(0), [query]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const pick = (l: Landmark) => {
    setOpen(false);
    setQuery(l.name);
    onPick(l);
  };

  return (
    <div ref={wrap} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="search-box" role="combobox" aria-expanded={open && results.length > 0} aria-haspopup="listbox">
        {leading ?? <Icon name="search" style={{ margin: '0 6px 0 10px', color: 'var(--text-3)' }} />}
        <input
          value={query}
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setCursor((c) => Math.min(c + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setCursor((c) => Math.max(c - 1, 0));
            } else if (e.key === 'Enter' && results[cursor]) {
              pick(results[cursor].landmark);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
        {query && (
          <button
            className="icon-btn"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              onClear?.();
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      {open && query.trim() && (
        <div className="floating search-results" role="listbox">
          {!index && <div className="result muted">Loading campus data…</div>}
          {index && results.length === 0 && (
            <div style={{ padding: '10px 16px' }} className="muted">
              No places match “{query}”. Missing a place? Add it in the Studio.
            </div>
          )}
          {results.map((r, i) => (
            <ResultRow key={r.landmark.id} r={r} config={config} onPick={pick} selected={i === cursor} />
          ))}
        </div>
      )}
      {showChips && onCategory && !(open && query.trim()) && (
        <div className="chips" role="toolbar" aria-label="Categories">
          {CHIP_CATEGORIES.map((c) => (
            <button key={c} className="chip" aria-pressed={activeCategory === c} onClick={() => onCategory(activeCategory === c ? null : c)}>
              <CategoryMarker category={c} config={config} size={18} />
              {CATEGORY_BY_ID[c].plural}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
