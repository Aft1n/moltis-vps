// Deleted-session tombstones and the offline session-list merge. Pure so both rules can be
// tested without Pinia: a deleted key stays dead for 7 days, and an authoritative server list
// prunes cached rows the server no longer knows about.

export const TOMBSTONE_KEY = 'moltis:deleted-sessions'
export const TOMBSTONE_TTL_MS = 7 * 24 * 60 * 60_000

export type Tombstones = Record<string, number>

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function defaultStorage(): StorageLike | null {
  try { return globalThis.localStorage ?? null } catch { return null }
}

export function pruneTombstones(map: Tombstones, now = Date.now()): Tombstones {
  const out: Tombstones = {}
  for (const [key, ts] of Object.entries(map)) {
    if (typeof ts === 'number' && now - ts < TOMBSTONE_TTL_MS) out[key] = ts
  }
  return out
}

export function readTombstones(storage: StorageLike | null = defaultStorage(), now = Date.now()): Tombstones {
  if (!storage) return {}
  try {
    const parsed: unknown = JSON.parse(storage.getItem(TOMBSTONE_KEY) ?? 'null')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return pruneTombstones(parsed as Tombstones, now)
  } catch { return {} }
}

export function writeTombstones(map: Tombstones, storage: StorageLike | null = defaultStorage(), now = Date.now()): void {
  if (!storage) return
  try {
    storage.setItem(TOMBSTONE_KEY, JSON.stringify(pruneTombstones(map, now)))
  } catch { /* quota or private mode */ }
}

/** Mark `keys` deleted; they cannot be re-merged from cache or a stale list for 7 days. */
export function tombstoneKeys(
  keys: Iterable<string>,
  storage: StorageLike | null = defaultStorage(),
  now = Date.now(),
): Tombstones {
  const map = readTombstones(storage, now)
  for (const key of keys) if (key) map[key] = now
  writeTombstones(map, storage, now)
  return map
}

export function isTombstoned(key: string, tombstones: Tombstones = readTombstones(), now = Date.now()): boolean {
  const ts = tombstones[key]
  return typeof ts === 'number' && now - ts < TOMBSTONE_TTL_MS
}

export function filterTombstoned<T extends { key: string }>(
  entries: readonly T[],
  tombstones: Tombstones = readTombstones(),
  now = Date.now(),
): T[] {
  const dead = pruneTombstones(tombstones, now)
  return entries.filter((e) => !dead[e.key])
}

export interface MergeOptions<T extends { key: string; updatedAt?: number; createdAt?: number }> {
  cached: readonly T[]
  server: readonly T[]
  tombstones?: Tombstones
  /** Keys allowed to survive an authoritative list that omits them (open chat, queued outbox). */
  keep?: ReadonlySet<string>
  /** Only a complete server list may prune cached rows; a paginated page keeps them. */
  authoritative?: boolean
  now?: number
}

/** Server entries refresh cached ones; tombstoned keys are dropped; a full list prunes stale cached rows. */
export function mergeSessionEntries<T extends SessionLike>({
  cached,
  server,
  tombstones = {},
  keep,
  authoritative = true,
  now = Date.now(),
}: MergeOptions<T>): T[] {
  const dead = pruneTombstones(tombstones, now)
  const serverKeys = new Set(server.map((e) => e.key))
  const byKey = new Map<string, T>()
  for (const entry of cached) {
    if (dead[entry.key]) continue
    if (authoritative && !serverKeys.has(entry.key) && !keep?.has(entry.key)) continue
    byKey.set(entry.key, entry)
  }
  for (const entry of server) {
    if (dead[entry.key]) continue
    byKey.set(entry.key, { ...byKey.get(entry.key), ...entry } as T)
  }
  return [...byKey.values()].sort(
    (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0),
  )
}
