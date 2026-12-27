'use client';

import { useCallback, useEffect, useState } from 'react';

/** Who is editing. The key comes from a link that staff make in the Campus One dashboard. */
export interface Editor {
  label: string;
  canDeploy: boolean;
  schools: string[];
  expiresAt: string;
}
const KEY = 'mapkap:key';
const CHANGED = 'mapkap:key-changed';

export function editorKey(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function setEditorKey(value: string | null): void {
  try {
    if (value) localStorage.setItem(KEY, value);
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: the link works again when it is opened again */
  }
  window.dispatchEvent(new Event(CHANGED));
}

export type Reply<T> = { ok: true; data: T } | { ok: false; status: number; error: string };
export async function campusOne<T>(path: string, body?: unknown): Promise<Reply<T>> {
  try {
    const key = editorKey();
    const r = await fetch(`/api/campus-one/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await r.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
    if (r.ok && json) return { ok: true, data: json };
    return { ok: false, status: r.status, error: json?.error?.message ?? 'Campus One could not answer. Try again in a moment.' };
  } catch {
    return { ok: false, status: 0, error: 'You are offline. Your work is kept on this device.' };
  }
}

export function useEditor() {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [state, setState] = useState<'checking' | 'none' | 'ready' | 'ended' | 'offline'>('checking');
  const check = useCallback(async () => {
    if (!editorKey()) {
      setEditor(null);
      setState('none');
      return;
    }
    setState('checking');
    const r = await campusOne<Editor>('map-editor/me');
    if (r.ok) {
      setEditor(r.data);
      setState('ready');
    } else {
      setEditor(null);
      setState(r.status === 401 || r.status === 403 ? 'ended' : 'offline');
    }
  }, []);
  useEffect(() => {
    void check();
    window.addEventListener(CHANGED, check);
    return () => window.removeEventListener(CHANGED, check);
  }, [check]);
  return { editor, state, check };
}
