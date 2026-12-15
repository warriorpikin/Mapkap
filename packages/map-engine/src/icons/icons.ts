/**
 * Platform-neutral marker icons.
 *
 * Each icon is SVG path data on a 24×24 grid, drawn with the even-odd fill rule.
 * Web renders them with Canvas `Path2D`; React Native can render them with
 * react-native-svg. Add new icons here and reference them by key from
 * categories or from a feature's `icon` property.
 */
export interface IconDefinition {
  key: string;
  label: string;
  path: string;
}

export const ICONS: Record<string, IconDefinition> = {
  faculty: {
    key: 'faculty',
    label: 'Graduation cap',
    path: 'M12 4 2 9l10 5 8-4v5h2V9L12 4z M6 12.2V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.8l-6 3-6-3z',
  },
  department: {
    key: 'department',
    label: 'Building',
    path: 'M5 3h14v18h-5v-4h-4v4H5V3z M8 6v2h3V6H8z M13 6v2h3V6h-3z M8 10v2h3v-2H8z M13 10v2h3v-2h-3z',
  },
  lecture: {
    key: 'lecture',
    label: 'Lecture board',
    path: 'M3 4h18v2h-1v9H4V6H3V4z M6 6v7h12V6H6z M11 16h2v2l3 3h-2.8L12 19.8 10.8 21H8l3-3v-2z',
  },
  lab: {
    key: 'lab',
    label: 'Flask',
    path: 'M9 2h6v2h-1v5.3l5.6 9.5A2 2 0 0 1 17.9 22H6.1a2 2 0 0 1-1.7-3.2L10 9.3V4H9V2z M12 11.5 9.2 16h5.6L12 11.5z',
  },
  library: {
    key: 'library',
    label: 'Book',
    path: 'M3 4h7a3 3 0 0 1 2 .8A3 3 0 0 1 14 4h7v15h-7a2 2 0 0 0-2 1.2A2 2 0 0 0 10 19H3V4z M5 6v11h5c.7 0 1.4.1 2 .4V7a1 1 0 0 0-1-1H5z M19 6h-6a1 1 0 0 0-1 1v10.4c.6-.3 1.3-.4 2-.4h5V6z',
  },
  bed: {
    key: 'bed',
    label: 'Bed',
    path: 'M3 5h2v8h6V8h7a3 3 0 0 1 3 3v8h-2v-3H5v3H3V5z M7.5 7a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  },
  food: {
    key: 'food',
    label: 'Fork and knife',
    path: 'M6 2h1.4v5.5h1V2h1.2v5.5h1V2H12v6.5a2.5 2.5 0 0 1-1.6 2.3V22H8.2V10.8A2.5 2.5 0 0 1 6 8.5V2z M17.5 2C19.4 2 20 5 20 8v5h-1.8v9H16V2h1.5z',
  },
  cash: {
    key: 'cash',
    label: 'Banknote',
    path: 'M2 6h20v12H2V6z M4 8v8h16V8H4z M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  },
  gate: {
    key: 'gate',
    label: 'Gate',
    path: 'M3 21V10a9 9 0 0 1 18 0v11h-4V10a5 5 0 0 0-10 0v11H3z',
  },
  bus: {
    key: 'bus',
    label: 'Bus',
    path: 'M5 3h14a2 2 0 0 1 2 2v12a2 2 0 0 1-1 1.7V21h-3v-2H7v2H4v-2.3A2 2 0 0 1 3 17V5a2 2 0 0 1 2-2z M5 6v5h14V6H5z M7 13.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z M17 13.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  },
  columns: {
    key: 'columns',
    label: 'Administration',
    path: 'M12 2 2 7v2h20V7L12 2z M4 11h3v7H4v-7z M10.5 11h3v7h-3v-7z M17 11h3v7h-3v-7z M2 20h20v2H2v-2z',
  },
  sports: {
    key: 'sports',
    label: 'Ball',
    path: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z M11 4.1A8 8 0 0 0 4.1 11H11V4.1z M13 4.1V11h6.9A8 8 0 0 0 13 4.1z M4.1 13A8 8 0 0 0 11 19.9V13H4.1z M13 13v6.9a8 8 0 0 0 6.9-6.9H13z',
  },
  medical: {
    key: 'medical',
    label: 'Cross',
    path: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z',
  },
  worship: {
    key: 'worship',
    label: 'Place of worship',
    path: 'M12 2l2 3v2.2A5 5 0 0 1 17 12v9H7v-9a5 5 0 0 1 3-4.8V5l2-3z M11 15v4h2v-4h-2z',
  },
  shop: {
    key: 'shop',
    label: 'Shopping bag',
    path: 'M6 7h12l1 14H5L6 7z M9 7V6a3 3 0 0 1 6 0v1h-2V6a1 1 0 0 0-2 0v1H9z',
  },
  parking: {
    key: 'parking',
    label: 'Parking',
    path: 'M5 3h14v18H5V3z M9 6v12h2.5v-4H13a4 4 0 0 0 0-8H9z M11.5 8.2H13a1.8 1.8 0 0 1 0 3.6h-1.5V8.2z',
  },
  dot: {
    key: 'dot',
    label: 'Dot',
    path: 'M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10z',
  },
  star: {
    key: 'star',
    label: 'Star',
    path: 'M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9L12 2.5z',
  },
};

export const ICON_KEYS = Object.keys(ICONS);

export function getIcon(key: string | undefined): IconDefinition {
  return (key && ICONS[key]) || ICONS.dot;
}

/** Image id used by renderers for a marker: `k1-<icon>-<color hex without #>-<v|u|o>`. */
export function markerImageId(icon: string, color: string, variant: 'v' | 'u' | 'o'): string {
  return `k1-${icon}-${color.replace('#', '').toLowerCase()}-${variant}`;
}

export function parseMarkerImageId(id: string): { icon: string; color: string; variant: 'v' | 'u' | 'o' } | null {
  const m = /^k1-([a-z0-9_]+)-([0-9a-f]{6})-([vuo])$/.exec(id);
  if (!m) return null;
  return { icon: m[1], color: `#${m[2]}`, variant: m[3] as 'v' | 'u' | 'o' };
}
