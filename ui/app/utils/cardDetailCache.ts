// IndexedDB cache for on-demand card detail answers, keyed per (session, card hash).
// Small, dependency-free, and failure-tolerant: a private-mode or quota failure simply misses.
const DB_NAME = 'moltis-card-details'
const DB_VERSION = 1
const STORE = 'details'

export interface CachedCardDetail {
  text: string
  updatedAt: number
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') { resolve(null); return }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
      req.onblocked = () => resolve(null)
    } catch { resolve(null) }
  })
  return dbPromise
}

export async function getCardDetailCache(key: string): Promise<CachedCardDetail | null> {
  const db = await openDb()
  if (!db) return null
  const { promise, resolve } = Promise.withResolvers<CachedCardDetail | null>()
  try {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).get(key)
    req.onsuccess = () => {
      const val = req.result as Partial<CachedCardDetail> | undefined
      resolve(val && typeof val.text === 'string' ? { text: val.text, updatedAt: Number(val.updatedAt) || 0 } : null)
    }
    req.onerror = () => resolve(null)
  } catch { resolve(null) }
  return promise
}

export async function setCardDetailCache(key: string, value: CachedCardDetail): Promise<void> {
  const db = await openDb()
  if (!db) return
  const { promise, resolve } = Promise.withResolvers<void>()
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put({ text: value.text, updatedAt: value.updatedAt }, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
    tx.onabort = () => resolve()
  } catch { resolve() }
  await promise
}
