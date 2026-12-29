import { list, put } from '@vercel/blob';
import { NextResponse } from 'next/server';
import { platformCampus } from '@/lib/campus-one';
import { checkEditor, listedUniversities } from '@/lib/campus-one-server';
import { cleanName, emptyOverlay, foldPatch, ID_RE, validatePatch, type SharedOverlay, type StoredPatch } from '@/lib/shared-map';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Shared Studio saves for one campus, stored in Vercel Blob:
 *
 *   shared/v1/<university>/<campus>/p/<time>-<random>.json   one file per Save (never overwritten)
 *   shared/v1/<university>/<campus>/s/<time>.json            snapshot of the merged result, to keep reads fast
 *
 * Because each Save is a separate file, saves never overwrite each other and
 * the full history stays available to the maintainer.
 */

const MAX_BODY = 4_000_000; // Vercel functions accept ~4.5 MB request bodies.
const SNAPSHOT_AFTER = 20; // write a snapshot once this many saves are past the last one
const SNAPSHOT_MIN_AGE_MS = 60_000;

type Params = { params: Promise<{ universityId: string; campusId: string }> };

const noStore = { 'Cache-Control': 'no-store' };
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: noStore });

const prefixFor = (u: string, c: string) => `shared/v1/${u}/${c}/`;
const stamp = (t = Date.now()) => String(t).padStart(15, '0');
const nameOf = (pathname: string) => pathname.slice(pathname.lastIndexOf('/') + 1).replace(/\.json$/, '');

interface BlobItem {
  url: string;
  pathname: string;
}

async function listAll(prefix: string): Promise<BlobItem[]> {
  const out: BlobItem[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix, cursor, limit: 1000 });
    for (const b of r.blobs) out.push({ url: b.url, pathname: b.pathname });
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out.sort((a, b) => (a.pathname < b.pathname ? -1 : 1));
}

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`Could not read ${url} (${r.status})`);
  return (await r.json()) as T;
}

async function mapLimit<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

interface Snapshot {
  overlay: SharedOverlay;
  /** Name of the last save included. */
  through: string;
}

async function readOverlay(u: string, c: string, justWritten?: { name: string; stored: StoredPatch }): Promise<SharedOverlay> {
  const prefix = prefixFor(u, c);
  const [snaps, patches] = await Promise.all([listAll(`${prefix}s/`), listAll(`${prefix}p/`)]);

  let overlay = emptyOverlay();
  let through = '';
  const lastSnap = snaps[snaps.length - 1];
  if (lastSnap) {
    try {
      const s = await getJson<Snapshot>(lastSnap.url);
      overlay = s.overlay;
      through = s.through;
    } catch {
      /* fall back to replaying every save */
    }
  }

  const pending = patches.filter((p) => nameOf(p.pathname) > through);
  const bodies = await mapLimit(pending, 8, (p) => getJson<StoredPatch>(p.url));
  let lastFolded = through;
  const cutoff = stamp(Date.now() - SNAPSHOT_MIN_AGE_MS);
  let snapshotBase: { overlay: SharedOverlay; through: string } | null = null;
  pending.forEach((p, k) => {
    const name = nameOf(p.pathname);
    foldPatch(overlay, bodies[k], name);
    lastFolded = name;
    if (name < cutoff) snapshotBase = { overlay: structuredClone(overlay), through: name };
  });

  // The listing can lag a moment behind a write; make sure the save we just stored is included.
  if (justWritten && justWritten.name > lastFolded) foldPatch(overlay, justWritten.stored, justWritten.name);

  // Compact: snapshot saves that are at least a minute old so later reads fetch fewer files.
  const base = snapshotBase as { overlay: SharedOverlay; through: string } | null;
  if (base && pending.length >= SNAPSHOT_AFTER) {
    try {
      await put(`${prefix}s/${stamp()}.json`, JSON.stringify({ overlay: base.overlay, through: base.through } satisfies Snapshot), {
        access: 'public',
        contentType: 'application/json',
        addRandomSuffix: false,
      });
    } catch {
      /* a failed snapshot only costs speed */
    }
  }
  return overlay;
}

async function ids(params: Params['params']) {
  const { universityId, campusId } = await params;
  return ID_RE.test(universityId) && ID_RE.test(campusId) ? { u: universityId, c: campusId } : null;
}

const configured = () => !!process.env.BLOB_READ_WRITE_TOKEN;

export async function GET(_req: Request, { params }: Params) {
  const id = await ids(params);
  if (!id) return fail(400, 'Unknown university or campus.');
  if (!configured()) return fail(503, 'Shared saving is not set up on this server yet.');
  try {
    return NextResponse.json(await readOverlay(id.u, id.c), { headers: noStore });
  } catch (e) {
    console.error('[shared] read failed', e);
    return fail(502, 'Could not load the shared map. Try again in a moment.');
  }
}

export async function POST(req: Request, { params }: Params) {
  const id = await ids(params);
  if (!id) return fail(400, 'Unknown university or campus.');
  if (!configured()) return fail(503, 'Shared saving is not set up on this server yet.');

  // The saved map can go live in the app, so only people with a link from Campus One may change it.
  const listed = await listedUniversities().catch(() => []);
  const who = await checkEditor(req.headers.get('authorization'), platformCampus(listed, id.u, id.c));
  if (!who.ok) return fail(who.status, who.error);

  const text = await req.text();
  if (text.length > MAX_BODY) return fail(413, 'This save is too large (over 4 MB). Large embedded photos are the usual cause: remove some and save again.');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail(400, 'Invalid JSON.');
  }
  const b = (body ?? {}) as { patch?: unknown; by?: unknown };
  const v = validatePatch(b.patch);
  if (!v.ok) return fail(400, v.error);

  const stored: StoredPatch = { v: 1, at: new Date().toISOString(), by: cleanName(b.by) ?? cleanName(who.editor.label), patch: v.patch };
  const name = `${stamp()}-${crypto.randomUUID().slice(0, 8)}`;
  try {
    await put(`${prefixFor(id.u, id.c)}p/${name}.json`, JSON.stringify(stored), {
      access: 'public',
      contentType: 'application/json',
      addRandomSuffix: false,
    });
  } catch (e) {
    console.error('[shared] write failed', e);
    return fail(502, 'Could not save. Your changes are still on this device; try Save again.');
  }
  try {
    return NextResponse.json(await readOverlay(id.u, id.c, { name, stored }), { headers: noStore });
  } catch (e) {
    console.error('[shared] read after write failed', e);
    // The save itself succeeded.
    return NextResponse.json({ saved: name }, { status: 202, headers: noStore });
  }
}
