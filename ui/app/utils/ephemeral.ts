// Disposable deep-dive threads opened from a text selection. They live only while their
// modal is open and are never added to the Canvas sidechat list or the chat cache.
export const EPHEMERAL_KEY = 'moltis:ephemeral-threads:v1'

export interface EphemeralThread {
  id: string
  title: string
  sourceSessionKey: string
  selection: string
  sourceExcerpt: string
  createdAt: number
}

let pruned = false

function read(): EphemeralThread[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(EPHEMERAL_KEY) || '[]')
    return Array.isArray(raw) ? (raw as EphemeralThread[]).filter((t) => t && typeof t.id === 'string') : []
  } catch { return [] }
}

function write(list: EphemeralThread[]) {
  try { localStorage.setItem(EPHEMERAL_KEY, JSON.stringify(list)) }
  catch { /* private mode / quota */ }
}

export function saveEphemeralThread(thread: EphemeralThread) {
  const list = read().filter((t) => t.id !== thread.id)
  list.push(thread)
  write(list)
}

export function removeEphemeralThread(id: string) {
  write(read().filter((t) => t.id !== id))
}

/** A reload must not resurrect a modal that is gone; run this once per page load. */
export function pruneEphemeralThreadsOnce() {
  if (pruned) return
  pruned = true
  try { localStorage.removeItem(EPHEMERAL_KEY) } catch { /* private mode */ }
}
