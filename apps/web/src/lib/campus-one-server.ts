import type { ListedUniversity } from './campus-one';

/** The Campus One API. Mapkap's own server talks to it, so the browser never needs another origin. */
export const CAMPUS_ONE_API = (process.env.CAMPUS_ONE_API_URL || 'https://platformp.divine-haze-54eb.workers.dev').replace(/\/+$/, '');

let kept: { at: number; list: ListedUniversity[] } | null = null;
/** Schools and campuses change rarely. A list from the last ten minutes also covers a short outage. */
export async function listedUniversities(): Promise<ListedUniversity[]> {
  if (kept && Date.now() - kept.at < 60_000) return kept.list;
  try {
    const r = await fetch(`${CAMPUS_ONE_API}/v1/map-registry`, { signal: AbortSignal.timeout(10_000), next: { revalidate: 60 } });
    if (!r.ok) throw new Error(`Campus One answered ${r.status}`);
    const list = ((await r.json()) as { universities: ListedUniversity[] }).universities;
    kept = { at: Date.now(), list };
    return list;
  } catch (e) {
    if (kept) return kept.list;
    throw e;
  }
}

export interface Editor {
  label: string;
  canDeploy: boolean;
  schools: string[];
  expiresAt: string;
}
/** Asks Campus One who this link belongs to, and whether it covers the campus being changed. */
export async function checkEditor(authorization: string | null, campusId: string | null): Promise<{ ok: true; editor: Editor } | { ok: false; status: number; error: string }> {
  if (!authorization || !/^Bearer mk_[A-Za-z0-9_-]{30,80}$/.test(authorization)) return { ok: false, status: 401, error: 'Open Mapkap with your Campus One link to save changes. Your work is kept on this device.' };
  const ask = async (path: string) => {
    const r = await fetch(`${CAMPUS_ONE_API}/v1/map-editor/${path}`, { headers: { Authorization: authorization }, cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    const body = (await r.json().catch(() => null)) as (Editor & { error?: { message?: string } }) | null;
    return { r, body };
  };
  try {
    const me = await ask('me');
    if (!me.r.ok || !me.body) return { ok: false, status: me.r.status === 401 || me.r.status === 403 ? 401 : 502, error: me.body?.error?.message ?? 'Campus One could not check your link. Try again in a moment.' };
    // A link for one school cannot change a map that is not known to belong to that school.
    if (me.body.schools.length && !campusId) return { ok: false, status: 403, error: 'Your link does not cover this campus.' };
    if (campusId && me.body.schools.length) {
      const campus = await ask(`campuses/${campusId}`);
      if (!campus.r.ok) return { ok: false, status: campus.r.status === 403 ? 403 : 502, error: campus.body?.error?.message ?? 'Campus One could not check your link. Try again in a moment.' };
    }
    return { ok: true, editor: me.body };
  } catch {
    return { ok: false, status: 502, error: 'Campus One could not be reached. Your work is kept on this device; try again in a moment.' };
  }
}
