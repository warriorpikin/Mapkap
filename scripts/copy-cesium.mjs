#!/usr/bin/env node
/**
 * Copies CesiumJS's static assets (web workers, textures, widget CSS) into
 * apps/web/public/cesium so the Realistic 3D view can load them at runtime
 * (window.CESIUM_BASE_URL = '/cesium'). Runs before `dev` and `build`.
 */
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const candidates = [join(root, 'apps', 'web', 'node_modules', 'cesium'), join(root, 'node_modules', 'cesium')];
const pkg = candidates.find((p) => existsSync(join(p, 'Build', 'Cesium')));
if (!pkg) {
  console.warn('[copy-cesium] cesium is not installed; the Realistic 3D view will be unavailable.');
  process.exit(0);
}
const src = join(pkg, 'Build', 'Cesium');
const dest = join(root, 'apps', 'web', 'public', 'cesium');
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
for (const dir of ['Workers', 'ThirdParty', 'Assets', 'Widgets']) {
  if (existsSync(join(src, dir))) cpSync(join(src, dir), join(dest, dir), { recursive: true });
}
console.log('[copy-cesium] copied Cesium assets → apps/web/public/cesium/');
