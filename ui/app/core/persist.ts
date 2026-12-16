// Offline cache: IndexedDB for conversations, synchronous localStorage envelopes for boot state.
// Everything here is best-effort: private mode or a missing IndexedDB must never break the UI.
const DB_NAME = 'moltis-ui'
const STORE = 'kv'
const V = 1
const LS_PREFIX = 'moltis:ui:'

export interface Envelope<T> { v: 1; savedAt: number; data: T }

let opening: Promise<IDBDatabase | null> | null = null

function db(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (!opening) {
    const { promise, resolve } = Promise.withResolvers<IDBDatabase | null>()
    opening = promise
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE) }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch { resolve(null) }
  }
  return opening
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T | null> {
  const d = await db()
  if (!d) return null
  const { promise, resolve } = Promise.withResolvers<T | null>()
  try {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => resolve(req.result as T)
    req.onerror = () => resolve(null)
  } catch { resolve(null) }
  return promise
}

/** Versioned envelope, or null when absent/corrupt. */
export async function get<T>(key: string): Promise<Envelope<T> | null> {
  const env = await run<Envelope<T>>('readonly', (s) => s.get(key))
  return env && env.v === V && 'data' in env ? env : null
}

export async function set<T>(key: string, data: T): Promise<void> {
  try {
    // JSON round-trip so Vue proxies and File handles never reach structured clone.
    const env = JSON.parse(JSON.stringify({ v: V, savedAt: Date.now(), data }))
    await run('readwrite', (s) => s.put(env, key))
  } catch { /* best effort */ }
}

export async function del(key: string): Promise<void> {
  await run('readwrite', (s) => s.delete(key))
}

/** Keys of every IndexedDB entry matching `predicate` (schema migration). */
export async function keys(predicate: (key: string) => boolean): Promise<string[]> {
  const all = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys())
  return (all ?? []).filter((key): key is string => typeof key === 'string' && predicate(key))
}

/** Delete every IndexedDB entry whose key matches `predicate` (schema migration). */
export async function delWhere(predicate: (key: string) => boolean): Promise<void> {
  for (const key of await keys(predicate)) await run('readwrite', (s) => s.delete(key))
}

export const persist = { get, set, del }

/** Synchronous hydrate path: boot state must be on screen before the first network call. */
export function loadSync<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key)
    const env = raw ? JSON.parse(raw) as Envelope<T> : null
    return env && env.v === V ? env.data : null
  } catch { return null }
}

export function saveSync<T>(key: string, data: T): void {
  try {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify({ v: V, savedAt: Date.now(), data }))
  } catch { /* quota or private mode */ }
}

export function delSync(key: string): void {
  try { localStorage.removeItem(LS_PREFIX + key) } catch { /* private mode */ }
}
