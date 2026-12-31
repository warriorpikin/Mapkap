import type { CampusConfig, LandmarkCategory, UniversityConfig, UniversityRegistry } from '@kampusone/map-engine';

/** The KampusOne app keeps the list of schools and campuses. Mapkap adds the drawings. */
export interface ListedCampus {
  id: string;
  name: string;
  slug: string;
  lat: number | null;
  lng: number | null;
  places: number;
  paths: number;
}
export interface ListedUniversity {
  id: string;
  name: string;
  slug: string;
  state: string | null;
  campuses: ListedCampus[];
}

/** Schools that were drawn here before the lists were joined. Their saved work is kept under the shorter id. */
const EARLIER: Record<string, string> = {
  'university-of-benin': 'uniben',
  'university-of-delta-agbor': 'unidel',
  'wellspring-university-evbuobanosa-edo-state': 'wellspring',
};
const SHORT: Record<string, string> = {
  'university-of-lagos': 'UNILAG', 'university-of-ibadan': 'UI', 'obafemi-awolowo-university-ile-ife': 'OAU', 'university-of-nigeria-nsukka': 'UNN', 'ahmadu-bello-university-zaria': 'ABU', 'university-of-ilorin': 'UNILORIN',
  'federal-university-of-technology-akure': 'FUTA', 'federal-university-of-technology-minna': 'FUTMINNA', 'federal-university-of-technology-owerri': 'FUTO', 'lagos-state-university-ojo': 'LASU', 'university-of-port-harcourt': 'UNIPORT',
  'university-of-calabar': 'UNICAL', 'university-of-jos': 'UNIJOS', 'university-of-uyo': 'UNIUYO', 'university-of-abuja-gwagwalada': 'UNIABUJA', 'nnamdi-azikiwe-university-awka': 'UNIZIK', 'delta-state-university-abraka': 'DELSU',
  'ambrose-alli-university-ekpoma': 'AAU', 'federal-university-of-agriculture-abeokuta': 'FUNAAB', 'olabisi-onabanjo-university-ago-iwoye': 'OOU', 'rivers-state-university': 'RSU', 'bayero-university-kano': 'BUK', 'benson-idahosa-university-benin-city': 'BIU',
  'federal-university-of-petroleum-resources-effurun': 'FUPRE', 'niger-delta-university-yenagoa': 'NDU', 'university-of-maiduguri': 'UNIMAID', 'ladoke-akintola-university-of-technology-ogbomoso': 'LAUTECH', 'covenant-university-ota': 'CU',
};

/** "Federal University of Technology, Akure" → "FUT". Only a label, never an id. */
function initials(name: string): string {
  const words = name.split(',')[0].split(/[\s-]+/).filter((w) => w && !/^(of|and|the|for|in)$/i.test(w));
  return words.length > 1 ? words.map((w) => w[0]).join('').toUpperCase().slice(0, 6) : words[0] ?? name;
}
const place = (name: string) => (name.includes(',') ? name.slice(name.indexOf(',') + 1).trim() : undefined);
const forSearch = (name: string) => name.split(',')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function campusFrom(u: ListedUniversity, c: ListedCampus, own?: CampusConfig): CampusConfig {
  const live = { platformId: c.id, live: { places: c.places, paths: c.paths } };
  if (own) return { ...own, ...live };
  return {
    id: c.slug,
    name: c.name,
    ...(c.lat !== null && c.lng !== null ? { anchor: { lat: c.lat, lng: c.lng, precision: 'approximate' as const, source: 'KampusOne campus list' } } : {}),
    osm: { match: forSearch(u.name), searchRadiusM: 2500 },
    camera: { zoom: 15.5, pitch: 0, bearing: 0 },
    ...live,
  };
}

/** Every school listed on KampusOne, with the drawings Mapkap already has. */
export function mergeRegistry(own: UniversityRegistry, listed: ListedUniversity[]): UniversityRegistry {
  const used = new Set<string>();
  const universities = listed.map((u): UniversityConfig => {
    const mine = own.universities.find((x) => x.id === (EARLIER[u.slug] ?? u.slug));
    if (mine) used.add(mine.id);
    const fromApp = u.campuses.map((c) => campusFrom(u, c, mine?.campuses.find((x) => x.id === c.slug)));
    const onlyHere = (mine?.campuses ?? []).filter((x) => !fromApp.some((c) => c.id === x.id));
    const campuses = [...fromApp, ...onlyHere];
    // Two campuses with one name ("University of Uyo" three times) need telling apart.
    const names = new Map<string, number>();
    for (const c of campuses) names.set(c.name, (names.get(c.name) ?? 0) + 1);
    const seen = new Map<string, number>();
    const labelled = campuses.map((c) => {
      if ((names.get(c.name) ?? 0) < 2) return c;
      const n = (seen.get(c.name) ?? 0) + 1;
      seen.set(c.name, n);
      return { ...c, name: `${c.name} (${n})` };
    });
    return {
      ...(mine ?? {}),
      id: mine?.id ?? u.slug,
      name: u.name,
      shortName: mine?.shortName ?? SHORT[u.slug] ?? initials(u.name),
      city: mine?.city ?? place(u.name),
      state: mine?.state ?? u.state ?? undefined,
      status: undefined,
      defaultCampus: mine && labelled.some((c) => c.id === mine.defaultCampus) ? mine.defaultCampus : labelled[0]?.id ?? '',
      campuses: labelled,
      platformId: u.id,
    };
  });
  // Work that has no place in the app yet stays reachable.
  for (const u of own.universities) if (!used.has(u.id)) universities.push(u);
  const drawn = (u: UniversityConfig) => u.campuses.reduce((n, c) => n + (c.live?.places ?? 0) + (c.dataset ? 1 : 0), 0);
  return { ...own, universities: universities.sort((a, b) => drawn(b) - drawn(a) || Number(b.campuses.length > 0) - Number(a.campuses.length > 0) || a.name.localeCompare(b.name)) };
}

/** The app's own id for a campus, worked out from Mapkap's address for it. */
export function platformCampus(listed: ListedUniversity[], universityId: string, campusId: string): string | null {
  const u = listed.find((x) => (EARLIER[x.slug] ?? x.slug) === universityId);
  return u?.campuses.find((c) => c.slug === campusId)?.id ?? null;
}

// ---------------------------------------------------------------------------
// What the app already shows, brought back for editing
// ---------------------------------------------------------------------------
export interface LivePlace {
  id: string;
  name: string;
  category: string;
  description: string | null;
  aliases: string[];
  lat: number;
  lng: number;
  osmRef: string | null;
  checked: boolean;
}
export function categoryFor(p: Pick<LivePlace, 'name' | 'category'>): LandmarkCategory {
  const n = p.name.toLowerCase();
  if (p.category === 'HOSTEL') return 'hostel';
  if (p.category === 'FOOD') return 'food';
  if (p.category === 'HEALTH') return 'medical';
  if (p.category === 'SPORT') return 'sports';
  if (p.category === 'TRANSPORT') return /gate/.test(n) ? 'gate' : /park(ing)? lot|car park/.test(n) ? 'parking' : 'shuttle_park';
  if (p.category === 'ACADEMIC') return /librar/.test(n) ? 'library' : /\blab/.test(n) ? 'laboratory' : /faculty/.test(n) ? 'faculty' : /department|dept/.test(n) ? 'department' : 'lecture_hall';
  return /\batm\b|bank/.test(n) ? 'atm_bank' : /mosque|church|chapel|fellowship/.test(n) ? 'religious' : /shop|store|market|mall|plaza/.test(n) ? 'shop' : /admin|senate|registry|bursary/.test(n) ? 'admin' : 'other';
}
