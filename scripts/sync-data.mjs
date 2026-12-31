#!/usr/bin/env node
/**
 * Copies /data into apps/web/public/data so the web app can serve it.
 * Runs automatically before `dev` and `build`.
 *
 * In production you can instead point NEXT_PUBLIC_DATA_BASE_URL at any static
 * host (for example the raw GitHub URL of /data) to update universities and
 * datasets without rebuilding the site.
 */
import { buildSnapshots } from './campus-snapshots.mjs';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'data');
const dest = join(root, 'apps', 'web', 'public', 'data');

if (!existsSync(src)) {
  console.error('[sync-data] /data folder not found');
  process.exit(1);
}
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log('[sync-data] copied data/ → apps/web/public/data/');
console.log('[sync-data] generated', buildSnapshots(dest), 'campus snapshots');
