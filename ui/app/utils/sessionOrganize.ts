// Session organization: pinned/main/recency ordering, local pin fallback for v1 servers,
// and the sessions.organize -> sessions.patch feature-detection fallback.
import { isTombstoned, type Tombstones } from './sessionTombstones.ts'

export const SESSION_PINS_KEY = 'moltis:pins'

export interface OrganizeFields {
  pinned?: boolean
  projectId?: string | null
}

export interface OrganizeCache {
  unsupported: boolean
}

export type RpcCall = (method: string, params: Record<string, unknown>) => Promise<unknown>

export interface SessionLike {
  key: string
  kind?: string
  pinned?: boolean
  updatedAt?: number
  createdAt?: number
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function defaultStorage(): StorageLike | null {
  try { return globalThis.localStorage ?? null } catch { return null }
}

/** Server entries merged with locally stored pins (v1 fallback). */
export function applyLocalPins<T extends { key: string; pinned?: boolean }>(
  entries: readonly T[],
  pins: readonly string[],
): (T & { pinned: boolean })[] {
  const set = new Set(pins)
  return entries.map((e) => ({ ...e, pinned: e.pinned === true || set.has(e.key) }))
}

/** Pinned first, then main, then most recently updated/created. */
export function sortSessions<T extends SessionLike>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    const pa = a.pinned ? 1 : 0
    const pb = b.pinned ? 1 : 0
    if (pa !== pb) return pb - pa
    const ma = a.key === 'main' || a.kind === 'main' ? 1 : 0
    const mb = b.key === 'main' || b.kind === 'main' ? 1 : 0
    if (ma !== mb) return mb - ma
    return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
  })
}

/** Move a chat's local updatedAt forward when a message event arrives, before the server list refresh lands. */
export function bumpSessionActivity<T extends { key: string; updatedAt?: number }>(
  entries: readonly T[], key: string, at: number, tombstones?: Tombstones,
): T[] {
  if (tombstones && isTombstoned(key, tombstones, at)) return entries as T[]
  const idx = entries.findIndex((e) => e.key === key)
  if (idx < 0 || (entries[idx]!.updatedAt || 0) >= at) return entries as T[]
  const next = entries.slice()
  next[idx] = { ...entries[idx]!, updatedAt: at }
  return next
}

export function readLocalPins(storage: StorageLike | null = defaultStorage()): string[] {
  if (!storage) return []
  try {
    const parsed: unknown = JSON.parse(storage.getItem(SESSION_PINS_KEY) || '[]')
    if (!Array.isArray(parsed)) return []
    return [...new Set(parsed.filter((k): k is string => typeof k === 'string' && k.length > 0))]
  } catch {
    return []
  }
}

export function writeLocalPins(keys: readonly string[], storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return
  try {
    storage.setItem(SESSION_PINS_KEY, JSON.stringify([...new Set(keys.filter((k) => typeof k === 'string' && k.length > 0))]))
  } catch { /* private mode: pins last for this visit only */ }
}

const UNKNOWN_METHOD_RE = /unknown[ _]method|method not found|no such method|no handler|not implemented|unsupported method/i

export function isUnknownMethodError(e: unknown): boolean {
  if (!e) return false
  const obj = typeof e === 'object' ? (e as { message?: unknown; code?: unknown }) : null
  const text = [typeof e === 'string' ? e : obj?.message, obj?.code]
    .filter((v): v is string => typeof v === 'string')
    .join(' ')
  return UNKNOWN_METHOD_RE.test(text)
}

/**
 * Call `sessions.organize` (v2); on "unknown method" fall back to `sessions.patch` and
 * remember that for the rest of the session. Other errors propagate unchanged.
 */
export async function callOrganize(
  rpc: RpcCall,
  key: string,
  fields: OrganizeFields,
  cache: OrganizeCache = { unsupported: false },
): Promise<'organize' | 'patch'> {
  if (!cache.unsupported) {
    try {
      await rpc('sessions.organize', { key, ...fields })
      return 'organize'
    } catch (e) {
      if (!isUnknownMethodError(e)) throw e
      cache.unsupported = true
    }
  }
  await rpc('sessions.patch', { key, ...fields })
  return 'patch'
}
