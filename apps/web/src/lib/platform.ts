import type { CacheStore, Fetcher } from '@kampusone/map-engine';

/** The browser's fetch, typed for the engine. */
export const webFetcher: Fetcher = (url, init) => fetch(url, init) as ReturnType<Fetcher>;

const memory = new Map<string, string>();

/**
 * Cache store backed by the Cache API (handles multi-megabyte OSM payloads,
 * unlike localStorage). Falls back to memory where the Cache API is missing
 * (e.g. insecure http:// origins).
 */
export function createWebCache(name = 'kampusone-osm-v1'): CacheStore {
  const hasCaches = typeof window !== 'undefined' && 'caches' in window;
  const keyUrl = (key: string) => `${window.location.origin}/__k1cache/${encodeURIComponent(key)}`;
  return {
    async get(key) {
      if (!hasCaches) return memory.get(key) ?? null;
      try {
        const c = await caches.open(name);
        const r = await c.match(keyUrl(key));
        return r ? await r.text() : null;
      } catch {
        return memory.get(key) ?? null;
      }
    },
    async set(key, value) {
      memory.set(key, value);
      if (!hasCaches) return;
      try {
        const c = await caches.open(name);
        await c.put(keyUrl(key), new Response(value, { headers: { 'Content-Type': 'application/json' } }));
      } catch {
        /* quota or private mode: memory copy is enough */
      }
    },
    async delete(key) {
      memory.delete(key);
      if (!hasCaches) return;
      try {
        const c = await caches.open(name);
        await c.delete(keyUrl(key));
      } catch {
        /* ignore */
      }
    },
  };
}

export function downloadText(filename: string, text: string, type = 'application/json'): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

/** Downscale an image file to a JPEG data URL (max side `max` px). */
export function imageFileToDataUrl(file: File, max = 1024, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read image'));
    };
    img.src = url;
  });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
