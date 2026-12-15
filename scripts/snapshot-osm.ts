#!/usr/bin/env tsx
/**
 * Download OpenStreetMap data for campuses and commit it as a snapshot.
 *
 * Snapshots make the map load instantly, work when Overpass is busy, and give
 * every contributor exactly the same base data.
 *
 *   npm run snapshot:osm                 # every campus
 *   npm run snapshot:osm -- uniben       # every UNIBEN campus
 *   npm run snapshot:osm -- uniben/ugbowo
 *   npm run snapshot:osm -- uniben --print-query   # show the Overpass queries only
 *
 * Output: data/universities/<university>/<campus>.osm.json, and the campus entry
 * in data/universities.json gets an "osmSnapshot" field.
 *
 * Data © OpenStreetMap contributors, ODbL 1.0. See DATA_LICENSE.md.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  bufferBBox,
  buildCampusDataQuery,
  buildCampusLocatorQuery,
  datasetBoundary,
  fallbackDataBBox,
  geometryBBox,
  importGeoJSON,
  parseCampusData,
  pickCampusBoundary,
  runOverpass,
  validateRegistry,
  type Fetcher,
  type UniversityRegistry,
} from '../packages/map-engine/src';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data');
const registryPath = join(dataDir, 'universities.json');

const args = process.argv.slice(2);
const printOnly = args.includes('--print-query');
const filters = args.filter((a) => !a.startsWith('--'));

const registry = JSON.parse(readFileSync(registryPath, 'utf8')) as UniversityRegistry;
const issues = validateRegistry(registry);
if (issues.length) {
  console.error('Registry is invalid:', issues);
  process.exit(1);
}

const fetcher: Fetcher = (url, init) =>
  fetch(url, {
    ...init,
    headers: { ...(init?.headers ?? {}), 'User-Agent': 'KampusOne-Maps snapshot script (open source)' },
  }) as unknown as ReturnType<Fetcher>;

const endpoints = process.env.OVERPASS_ENDPOINTS?.split(',').map((s) => s.trim()).filter(Boolean);

function wanted(uni: string, campus: string): boolean {
  if (filters.length === 0) return true;
  return filters.some((f) => f === uni || f === `${uni}/${campus}`);
}

let changed = false;
for (const uni of registry.universities) {
  for (const campus of uni.campuses) {
    if (!wanted(uni.id, campus.id)) continue;
    const label = `${uni.shortName} / ${campus.name}`;
    if (!campus.anchor || !campus.osm) {
      console.warn(`– ${label}: no anchor/osm config, skipped`);
      continue;
    }
    let curatedBoundary = null;
    if (campus.dataset) {
      try {
        curatedBoundary = datasetBoundary(importGeoJSON(JSON.parse(readFileSync(join(dataDir, campus.dataset), 'utf8'))).dataset);
      } catch {
        /* no curated dataset yet */
      }
    }
    const locator = buildCampusLocatorQuery(campus.anchor, campus.osm);
    if (printOnly) {
      console.log(`\n# ${label}\n## locator\n${locator}`);
      const bbox = curatedBoundary ? bufferBBox(geometryBBox(curatedBoundary), 150) : fallbackDataBBox(campus.anchor, campus.osm);
      console.log(`## data (bbox before boundary lookup)\n${buildCampusDataQuery(bbox)}`);
      continue;
    }
    console.log(`→ ${label}: locating campus…`);
    const loc = await runOverpass(locator, { fetcher, endpoints });
    const boundary = pickCampusBoundary(loc, campus.anchor, campus.osm);
    if (boundary) console.log(`  found ${boundary.refs.join(', ')} (${boundary.names.join(' / ') || 'unnamed'})`);
    else console.log('  no campus polygon found in OSM; using the anchor radius');
    const area = curatedBoundary ?? boundary?.geometry ?? null;
    const bbox = area ? bufferBBox(geometryBBox(area), 150) : fallbackDataBBox(campus.anchor, campus.osm);
    console.log('  downloading paths, buildings and places…');
    const json = await runOverpass(buildCampusDataQuery(bbox), { fetcher, endpoints });
    const data = parseCampusData(json, bbox);
    const rel = campus.dataset ? campus.dataset.replace(/\.geojson$/, '.osm.json') : `universities/${uni.id}/${campus.id}.osm.json`;
    writeFileSync(
      join(dataDir, rel),
      JSON.stringify({
        version: 1,
        attribution: '© OpenStreetMap contributors, ODbL 1.0',
        boundary,
        data,
      }) + '\n',
    );
    console.log(`  ✓ ${data.highways.length} ways, ${data.buildings.length} buildings, ${data.pois.length} points → data/${rel}`);
    if (campus.osmSnapshot !== rel) {
      campus.osmSnapshot = rel;
      changed = true;
    }
    // Be polite to the public Overpass servers.
    await new Promise((r) => setTimeout(r, 3000));
  }
}

if (changed) {
  writeFileSync(registryPath, JSON.stringify(registry, null, 2) + '\n');
  console.log('Updated data/universities.json with snapshot paths.');
}
