import type { LandmarkCategory } from '../types';

export interface CategoryDefinition {
  id: LandmarkCategory;
  label: string;
  plural: string;
  /** Default marker colour. Overridable from the style config. */
  color: string;
  /** Default icon key (see icons/icons.ts). */
  icon: string;
  /** Words that suggest this category when they appear in a feature name. */
  nameKeywords: string[];
  /** Extra search words. */
  searchTerms: string[];
}

export const CATEGORIES: CategoryDefinition[] = [
  { id: 'faculty', label: 'Faculty', plural: 'Faculties', color: '#5b3fa8', icon: 'faculty', nameKeywords: ['faculty', 'college of', 'school of'], searchTerms: ['faculty', 'college', 'school'] },
  { id: 'department', label: 'Department', plural: 'Departments', color: '#6d55b8', icon: 'department', nameKeywords: ['department', 'dept', 'institute', 'centre for', 'center for'], searchTerms: ['department', 'dept', 'institute'] },
  { id: 'lecture_hall', label: 'Lecture hall', plural: 'Lecture halls', color: '#3d6fd1', icon: 'lecture', nameKeywords: ['lecture', 'theatre', 'theater', 'auditorium', 'hall 1', 'hall 2', 'classroom', ' lt'], searchTerms: ['lecture', 'theatre', 'lt', 'auditorium', 'class'] },
  { id: 'laboratory', label: 'Laboratory', plural: 'Laboratories', color: '#1f8a9a', icon: 'lab', nameKeywords: ['laboratory', 'lab ', ' lab', 'workshop', 'studio'], searchTerms: ['lab', 'laboratory', 'workshop'] },
  { id: 'library', label: 'Library', plural: 'Libraries', color: '#9a5b1f', icon: 'library', nameKeywords: ['library'], searchTerms: ['library', 'books', 'reading'] },
  { id: 'hostel', label: 'Hostel', plural: 'Hostels', color: '#c0392b', icon: 'bed', nameKeywords: ['hostel', 'hall of residence', 'lodge', 'quarters'], searchTerms: ['hostel', 'hall', 'residence', 'accommodation'] },
  { id: 'food', label: 'Food', plural: 'Restaurants & cafeterias', color: '#d9711c', icon: 'food', nameKeywords: ['cafeteria', 'restaurant', 'canteen', 'buka', 'eatery', 'kitchen', 'cafe', 'café', 'food'], searchTerms: ['food', 'cafeteria', 'restaurant', 'canteen', 'buka', 'eat'] },
  { id: 'atm_bank', label: 'ATM / bank', plural: 'ATMs & banks', color: '#1f8a4c', icon: 'cash', nameKeywords: ['bank', 'atm', 'microfinance'], searchTerms: ['atm', 'bank', 'cash', 'money'] },
  { id: 'gate', label: 'Gate', plural: 'Gates', color: '#4a5563', icon: 'gate', nameKeywords: ['gate'], searchTerms: ['gate', 'entrance', 'exit'] },
  { id: 'shuttle_park', label: 'Shuttle park', plural: 'Shuttle parks', color: '#b3821a', icon: 'bus', nameKeywords: ['shuttle', 'bus stop', 'bus park', 'motor park', 'keke', 'taxi'], searchTerms: ['shuttle', 'bus', 'park', 'keke', 'taxi', 'transport'] },
  { id: 'admin', label: 'Administration', plural: 'Administrative buildings', color: '#2f4f7f', icon: 'columns', nameKeywords: ['senate', 'registry', 'bursary', 'administration', 'admin', 'vice-chancellor', 'vice chancellor', 'office of', 'directorate', 'council'], searchTerms: ['admin', 'senate', 'registry', 'bursary', 'office'] },
  { id: 'sports', label: 'Sports', plural: 'Sports facilities', color: '#2e8b57', icon: 'sports', nameKeywords: ['sport', 'stadium', 'pitch', 'field', 'court', 'gym', 'pool'], searchTerms: ['sports', 'stadium', 'field', 'gym', 'court', 'pool'] },
  { id: 'medical', label: 'Medical', plural: 'Medical centres', color: '#d0314f', icon: 'medical', nameKeywords: ['health', 'clinic', 'hospital', 'medical', 'pharmacy'], searchTerms: ['health', 'clinic', 'hospital', 'medical', 'pharmacy', 'doctor'] },
  { id: 'religious', label: 'Religious centre', plural: 'Religious centres', color: '#7a5a3a', icon: 'worship', nameKeywords: ['chapel', 'church', 'mosque', 'cathedral', 'parish', 'fellowship'], searchTerms: ['chapel', 'church', 'mosque', 'worship', 'prayer'] },
  { id: 'shop', label: 'Shop', plural: 'Shops', color: '#a23f8f', icon: 'shop', nameKeywords: ['shop', 'store', 'mart', 'market', 'bookshop', 'business centre', 'business center', 'printing', 'photocopy'], searchTerms: ['shop', 'store', 'market', 'printing', 'photocopy', 'buy'] },
  { id: 'parking', label: 'Parking', plural: 'Car parks', color: '#3f6fb5', icon: 'parking', nameKeywords: ['car park', 'parking'], searchTerms: ['parking', 'car park'] },
  { id: 'other', label: 'Place', plural: 'Other places', color: '#5f6b7a', icon: 'dot', nameKeywords: [], searchTerms: [] },
];

export const CATEGORY_BY_ID: Record<LandmarkCategory, CategoryDefinition> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c]),
) as Record<LandmarkCategory, CategoryDefinition>;

export function isLandmarkCategory(v: unknown): v is LandmarkCategory {
  return typeof v === 'string' && v in CATEGORY_BY_ID;
}

/** Guess a category from a name. Used for OSM features with weak tags. */
export function categoryFromName(name: string | undefined): LandmarkCategory | null {
  if (!name) return null;
  const n = ` ${name.toLowerCase()} `;
  // Order matters: more specific categories first.
  const order: LandmarkCategory[] = [
    'gate', 'library', 'hostel', 'lecture_hall', 'laboratory', 'medical', 'religious', 'atm_bank',
    'food', 'shuttle_park', 'sports', 'admin', 'shop', 'parking', 'faculty', 'department',
  ];
  for (const id of order) {
    if (CATEGORY_BY_ID[id].nameKeywords.some((k) => n.includes(k))) return id;
  }
  return null;
}

/**
 * Map OpenStreetMap tags to a KampusOne category. Returns null for objects
 * that are not interesting as campus landmarks.
 */
export function categoryFromOsmTags(tags: Record<string, string>): LandmarkCategory | null {
  const a = tags.amenity;
  const b = tags.building;
  const name = tags.name;

  if (tags.barrier === 'gate' || tags.barrier === 'entrance' || tags.entrance === 'main') return 'gate';
  if (a === 'library') return 'library';
  if (a === 'atm' || a === 'bank' || a === 'bureau_de_change') return 'atm_bank';
  if (a === 'restaurant' || a === 'cafe' || a === 'fast_food' || a === 'food_court' || a === 'canteen' || a === 'bar' || a === 'pub') return 'food';
  if (a === 'clinic' || a === 'hospital' || a === 'doctors' || a === 'pharmacy' || a === 'dentist' || tags.healthcare) return 'medical';
  if (a === 'place_of_worship' || b === 'church' || b === 'chapel' || b === 'mosque' || b === 'cathedral') return 'religious';
  if (a === 'bus_station' || tags.highway === 'bus_stop' || a === 'taxi' || tags.public_transport === 'station' || tags.public_transport === 'platform') return 'shuttle_park';
  if (a === 'parking') return 'parking';
  if (b === 'dormitory' || tags.residential === 'university' || (tags.tourism === 'hostel')) return 'hostel';
  if (tags.leisure && ['sports_centre', 'stadium', 'pitch', 'swimming_pool', 'fitness_centre', 'track', 'sports_hall'].includes(tags.leisure)) return 'sports';
  if (tags.shop) return 'shop';
  if (tags.office || a === 'townhall' || b === 'office' || b === 'government') {
    return categoryFromName(name) ?? 'admin';
  }
  if (a === 'lecture_hall' || a === 'auditorium' || a === 'theatre') return 'lecture_hall';
  if (a === 'research_institute' || tags.laboratory) return 'laboratory';

  const fromName = categoryFromName(name);
  if (fromName) return fromName;

  if (b === 'university' || b === 'college' || b === 'school' || a === 'school' || a === 'college') return 'department';
  if (b && name) return 'other';
  if (a && name) return 'other';
  return null;
}

/** Where a landmark of this category sits in label priority (lower = more important). */
export const CATEGORY_RANK: Record<LandmarkCategory, number> = {
  gate: 1,
  faculty: 2,
  library: 2,
  admin: 3,
  hostel: 3,
  medical: 3,
  lecture_hall: 4,
  department: 4,
  sports: 4,
  shuttle_park: 4,
  religious: 5,
  food: 5,
  atm_bank: 5,
  laboratory: 6,
  shop: 6,
  parking: 7,
  other: 8,
};
