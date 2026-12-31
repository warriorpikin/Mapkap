#!/usr/bin/env tsx
/**
 * Validate the university registry and every curated campus dataset.
 * Run before opening a pull request:  npm run validate:data
 */
import { buildSnapshots } from './campus-snapshots.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importGeoJSON, validateRegistry, type UniversityRegistry } from '../packages/map-engine/src';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data');
const generated = join(root,'apps/web/public/data');
buildSnapshots(generated, dataDir);
let failed = false;

const registry = JSON.parse(readFileSync(join(dataDir, 'universities.json'), 'utf8')) as UniversityRegistry;
const issues = validateRegistry(registry);
for (const i of issues) {
  console.error(`✗ universities.json ${i.path}: ${i.message}`);
  failed = true;
}

for (const u of registry.universities ?? []) {
  for (const c of u.campuses ?? []) {
    for (const rel of [c.dataset, c.osmSnapshot]) {
      if (rel && !existsSync(join(rel.startsWith('atlas/') ? generated : dataDir, rel))) {
        console.error(`✗ ${u.id}/${c.id}: file not found: data/${rel}`);
        failed = true;
      }
    }
    if (!c.dataset || !existsSync(join(dataDir, c.dataset))) continue;
    try {
      const raw = JSON.parse(readFileSync(join(dataDir, c.dataset), 'utf8'));
      const res = importGeoJSON(raw);
      if (res.skipped) {
        console.error(`✗ ${c.dataset}: ${res.skipped} feature(s) have invalid geometry`);
        failed = true;
      }
      const missingIds = (raw.features ?? []).filter((f: { properties?: { id?: string } }) => !f.properties?.id).length;
      if (missingIds) {
        console.error(`✗ ${c.dataset}: ${missingIds} feature(s) have no properties.id`);
        failed = true;
      }
      for (const w of res.warnings) console.warn(`! ${c.dataset}: ${w}`);
      const screenshot = res.dataset.features.filter((f) => /google maps screenshot/i.test(f.properties.verification.source ?? ''));
      if (screenshot.length) {
        console.error(`✗ ${c.dataset}: ${screenshot.length} feature(s) still use positions reconstructed from Google Maps screenshots. Re-capture them with GPS in the Studio first: ${screenshot.slice(0, 5).map((f) => f.properties.name).join(', ')}${screenshot.length > 5 ? '…' : ''}`);
        failed = true;
      }
      const verified = res.dataset.features.filter((f) => f.properties.verification.status === 'verified');
      const noSource = verified.filter((f) => !f.properties.verification.source);
      if (noSource.length) {
        console.error(`✗ ${c.dataset}: ${noSource.length} verified feature(s) have no verification.source`);
        failed = true;
      }
      console.log(`✓ ${c.dataset}: ${res.imported} features (${verified.length} verified)`);
    } catch (err) {
      console.error(`✗ ${c.dataset}: ${(err as Error).message}`);
      failed = true;
    }
  }
}

if (failed) process.exit(1);
console.log('All data is valid.');
