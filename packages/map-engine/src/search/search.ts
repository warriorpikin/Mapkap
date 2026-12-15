import { CATEGORIES, CATEGORY_BY_ID } from '../data/categories';
import { normaliseName } from '../data/landmarks';
import { haversine } from '../geo';
import type { Landmark, LandmarkCategory, Position } from '../types';

/**
 * Abbreviations students actually type. Expanded both in the query and in the
 * indexed names so "fac of eng" finds "Faculty of Engineering".
 */
export const DEFAULT_ABBREVIATIONS: Record<string, string> = {
  fac: 'faculty',
  dept: 'department',
  dep: 'department',
  lt: 'lecture theatre',
  lib: 'library',
  eng: 'engineering',
  engr: 'engineering',
  sci: 'science',
  sciences: 'science',
  mgt: 'management',
  mgmt: 'management',
  admin: 'administration',
  hq: 'headquarters',
  med: 'medical',
  vc: 'vice chancellor',
  ict: 'information communication technology',
  theater: 'theatre',
  centre: 'center',
};

export interface SearchResult {
  landmark: Landmark;
  score: number;
  /** Distance from the reference point, if one was given. */
  distance?: number;
  matched: 'name' | 'alias' | 'category' | 'fuzzy';
}

export interface SearchOptions {
  limit?: number;
  /** Rank nearer results higher when scores tie. */
  near?: Position;
  category?: LandmarkCategory;
}

interface Entry {
  landmark: Landmark;
  name: string;
  nameTokens: string[];
  aliasStrings: string[];
  aliasTokens: string[];
  categoryWords: string[];
}

function expand(text: string, abbr: Record<string, string>): string {
  return normaliseName(text)
    .split(' ')
    .map((t) => abbr[t] ?? t)
    .join(' ');
}

/** Bounded Damerau–Levenshtein distance (returns max+1 when exceeded). */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const m = a.length;
  const n = b.length;
  let prev2: number[] = [];
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[n];
}

const STATUS_BONUS = { verified: 6, unverified: 3, osm: 0 } as const;

export class SearchIndex {
  private entries: Entry[] = [];

  constructor(private abbreviations: Record<string, string> = DEFAULT_ABBREVIATIONS) {}

  setLandmarks(landmarks: Landmark[]): void {
    this.entries = landmarks.map((l) => {
      const name = expand(l.name, this.abbreviations);
      const aliasStrings = l.aliases.map((a) => expand(a, this.abbreviations));
      const def = CATEGORY_BY_ID[l.category];
      return {
        landmark: l,
        name,
        nameTokens: name.split(' ').filter(Boolean),
        aliasStrings,
        aliasTokens: aliasStrings.flatMap((a) => a.split(' ')).filter(Boolean),
        categoryWords: def ? [...def.searchTerms, normaliseName(def.label), normaliseName(def.plural)] : [],
      };
    });
  }

  /** Which category (if any) a query is asking for, e.g. "hostels" → hostel. */
  static categoryForQuery(q: string): LandmarkCategory | null {
    const n = normaliseName(q);
    if (!n) return null;
    for (const c of CATEGORIES) {
      if (c.id === 'other') continue;
      if (normaliseName(c.label) === n || normaliseName(c.plural) === n || c.searchTerms.includes(n)) return c.id;
    }
    return null;
  }

  search(query: string, opts: SearchOptions = {}): SearchResult[] {
    const limit = opts.limit ?? 12;
    const q = expand(query, this.abbreviations);
    const qTokens = q.split(' ').filter(Boolean);
    const results: SearchResult[] = [];
    const categoryQuery = SearchIndex.categoryForQuery(query);

    for (const e of this.entries) {
      if (opts.category && e.landmark.category !== opts.category) continue;
      let score = 0;
      let matched: SearchResult['matched'] = 'name';

      if (!q) {
        score = 1;
      } else if (e.name === q) score = 100;
      else if (e.aliasStrings.includes(q)) {
        score = 95;
        matched = 'alias';
      } else if (e.name.startsWith(q)) score = 85;
      else if (e.aliasStrings.some((a) => a.startsWith(q))) {
        score = 80;
        matched = 'alias';
      } else {
        // Every query token must match some name/alias token (prefix or fuzzy).
        const pool = [...e.nameTokens, ...e.aliasTokens];
        let total = 0;
        let fuzzyUsed = false;
        let allMatched = true;
        for (const qt of qTokens) {
          let bestTok = 0;
          for (const t of pool) {
            if (t === qt) bestTok = Math.max(bestTok, 10);
            else if (t.startsWith(qt)) bestTok = Math.max(bestTok, qt.length >= 2 ? 8 : 4);
            else if (qt.length >= 4) {
              const max = qt.length >= 8 ? 2 : 1;
              const d = editDistance(qt, t.slice(0, Math.max(qt.length, Math.min(t.length, qt.length + 1))), max);
              if (d <= max) {
                bestTok = Math.max(bestTok, 6 - d);
                fuzzyUsed = true;
              }
            }
          }
          if (bestTok === 0) {
            allMatched = false;
            break;
          }
          total += bestTok;
        }
        if (allMatched && qTokens.length) {
          score = 30 + (total / (qTokens.length * 10)) * 40;
          matched = fuzzyUsed ? 'fuzzy' : 'name';
        } else if (categoryQuery && e.landmark.category === categoryQuery) {
          score = 50;
          matched = 'category';
        } else if (qTokens.every((qt) => e.categoryWords.some((w) => w.startsWith(qt)))) {
          score = 25;
          matched = 'category';
        }
      }
      if (score <= 0) continue;
      score += STATUS_BONUS[e.landmark.verification.status];
      const distance = opts.near ? haversine(opts.near, e.landmark.coordinate) : undefined;
      results.push({ landmark: e.landmark, score, distance, matched });
    }

    results.sort((a, b) => b.score - a.score || (a.distance ?? 0) - (b.distance ?? 0) || a.landmark.name.localeCompare(b.landmark.name));
    return results.slice(0, limit);
  }
}
