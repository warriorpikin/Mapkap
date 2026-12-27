import { NextResponse } from 'next/server';
import { CAMPUS_ONE_API, listedUniversities } from '@/lib/campus-one-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Only these Campus One addresses can be reached through Mapkap. */
const ALLOWED: Array<[method: string, path: RegExp]> = [
  ['GET', /^map-editor\/me$/],
  ['GET', /^map-editor\/campuses\/[0-9a-f-]{36}(?:\/places)?$/],
  ['POST', /^map-editor\/campuses$/],
  ['POST', /^map-editor\/campuses\/[0-9a-f-]{36}\/deploy$/],
];
const noStore = { 'Cache-Control': 'no-store' };
type Params = { params: Promise<{ path: string[] }> };

async function forward(req: Request, { params }: Params) {
  const path = (await params).path.join('/');
  if (req.method === 'GET' && path === 'map-registry') {
    try {
      return NextResponse.json({ universities: await listedUniversities() }, { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=600' } });
    } catch {
      return NextResponse.json({ error: { message: 'Campus One could not be reached.' } }, { status: 502, headers: noStore });
    }
  }
  if (!ALLOWED.some(([method, allowed]) => method === req.method && allowed.test(path))) return NextResponse.json({ error: { message: 'Not found.' } }, { status: 404, headers: noStore });
  const authorization = req.headers.get('authorization') ?? '';
  try {
    const r = await fetch(`${CAMPUS_ONE_API}/v1/${path}`, {
      method: req.method,
      headers: { Authorization: authorization, ...(req.method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      ...(req.method === 'POST' ? { body: await req.text() } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(55_000),
    });
    return new NextResponse(await r.text(), { status: r.status, headers: { ...noStore, 'Content-Type': 'application/json' } });
  } catch {
    return NextResponse.json({ error: { message: 'Campus One could not be reached. Nothing was changed. Try again in a moment.' } }, { status: 502, headers: noStore });
  }
}
export { forward as GET, forward as POST };
