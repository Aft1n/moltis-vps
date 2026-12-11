// Browser-side leftovers of a deleted session. The server removes history and the session's
// media directory (crates/sessions/src/store.rs:264-282), but the browser keeps copies:
//   * IndexedDB chat cache + its key index (stores/chat.ts dropCache)
//   * offline outbox items and their uploaded file bytes (stores/outbox.ts)
//   * CacheStorage entries under `moltis-media-<build>` for /api/sessions/<key>/media URLs
//     (service worker, app/sw/service-worker.ts:126-128)
// Nothing here talks to the network; every step is best-effort and must never throw into the
// delete flow.

/** Must match `MEDIA` in app/sw/service-worker.ts. */
export const MEDIA_CACHE_PREFIX = 'moltis-media-'

const SESSION_MEDIA_RE = /^\/api\/sessions\/([^/]+)\/media\//i

/** True when `rawUrl` addresses media of exactly `sessionKey` (encoded or raw colon both work). */
export function isSessionMediaUrl(rawUrl: string, sessionKey: string): boolean {
  let pathname = rawUrl
  try {
    pathname = new URL(rawUrl, 'http://local').pathname
  } catch {
    return false
  }
  const match = SESSION_MEDIA_RE.exec(pathname)
  if (!match) return false
  let segment = match[1] ?? ''
  try {
    segment = decodeURIComponent(segment)
  } catch { /* malformed escape: compare as-is */ }
  return segment === sessionKey
}

interface CacheLike {
  keys(): Promise<Request[]>
  delete(request: Request): Promise<boolean>
}

export interface CacheStorageLike {
  keys(): Promise<string[]>
  open(name: string): Promise<CacheLike>
}

/**
 * Drop cached media responses whose URL matches `match` (default: every media entry).
 * Returns how many were evicted; a missing CacheStorage (private mode) yields 0.
 */
export async function evictMediaCache(
  match: (url: string) => boolean = () => true,
  storage: CacheStorageLike | null = typeof caches === 'undefined' ? null : (caches as unknown as CacheStorageLike),
): Promise<number> {
  if (!storage) return 0
  let evicted = 0
  for (const name of await storage.keys().catch(() => [] as string[])) {
    if (!name.startsWith(MEDIA_CACHE_PREFIX)) continue
    const cache = await storage.open(name).catch(() => null)
    if (!cache) continue
    for (const request of await cache.keys().catch(() => [] as Request[])) {
      if (!match(request.url)) continue
      if (await cache.delete(request).catch(() => false)) evicted++
    }
  }
  return evicted
}
