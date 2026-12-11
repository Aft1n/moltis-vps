// Offline outbox: prompts typed while the assistant is unreachable are kept verbatim, shown as
// queued bubbles, and delivered once the socket is ready. Everything here is a plain function so
// the queue/flush rules can be tested without the app; the Pinia store wires persistence and the
// chat store together.
export const OUTBOX_KEY = 'moltis:outbox:v1'
export type OutboxOutcome = 'sent' | 'retry' | 'failed'

export interface OutboxAttachment {
  name: string
  type: string
  size: number
}

/** Local file bytes kept out of the queue itself (IndexedDB entry, keyed by clientId). */
export interface OutboxFile extends OutboxAttachment {
  dataUrl: string
}

export interface OutboxItem {
  clientId: string
  sessionKey: string
  text: string
  model?: string
  /** Persona to bind to the chat before the deferred send. */
  agentId?: string
  seq?: number
  /** A chat started while offline: create the session before the first send. */
  newSession?: boolean
  createdAt: number
  attempts: number
  nextAttemptAt?: number
  attachments?: OutboxAttachment[]
}

export interface OutboxStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/**
 * A prompt must queue whenever the browser says it is offline (even if the WebSocket still looks
 * connected), or when the socket is not connected. Auth errors are not queued.
 */
export function shouldQueueSend(status: string, offline: boolean): boolean {
  return status !== 'unauthorized' && (offline || status !== 'connected')
}

export interface FlushDeps {
  isReady: () => boolean
  /** Must resolve only after the server acknowledged the message. */
  send: (item: OutboxItem) => Promise<OutboxOutcome>
  /** Creates a server session for `newSession` items; idempotent. */
  ensureSession?: (item: OutboxItem) => Promise<void>
  save: (items: OutboxItem[]) => void
  now?: () => number
}

/** Retryable failures wait a little longer each time, capped so a recovered link still sends soon. */
export function outboxBackoffMs(attempts: number): number {
  return Math.min(1000 * 2 ** Math.max(0, attempts - 1), 30_000)
}

export function readOutbox(storage?: OutboxStorage | null): OutboxItem[] {
  const s = storage ?? (typeof localStorage === 'undefined' ? null : localStorage)
  if (!s) return []
  try {
    const raw = JSON.parse(s.getItem(OUTBOX_KEY) ?? 'null') as { v?: number; items?: OutboxItem[] } | null
    return raw?.v === 1 && Array.isArray(raw.items) ? raw.items.filter((i) => i?.clientId && i.sessionKey && i.text) : []
  } catch { return [] }
}

export function writeOutbox(items: OutboxItem[], storage?: OutboxStorage | null): void {
  const s = storage ?? (typeof localStorage === 'undefined' ? null : localStorage)
  if (!s) return
  try {
    // Queue metadata only: attachment bytes live in IndexedDB.
    s.setItem(OUTBOX_KEY, JSON.stringify({ v: 1, items }))
  } catch { /* quota or private mode */ }
}

/**
 * Split the queue on a deleted session: `kept` goes back into the outbox, `removed` holds the
 * items whose file blobs (`outbox-files:<clientId>`) must also be deleted. Pure so the delete
 * flow can be tested without Pinia.
 */
export function dropSessionItems(
  items: readonly OutboxItem[],
  sessionKey: string,
): { kept: OutboxItem[]; removed: OutboxItem[] } {
  const kept: OutboxItem[] = []
  const removed: OutboxItem[] = []
  for (const item of items) (item.sessionKey === sessionKey ? removed : kept).push(item)
  return { kept, removed }
}

/**
 * Deliver queued prompts in order, one at a time. An item leaves the queue only after `send`
 * resolves 'sent'; failures stay queued with a backoff. Concurrent calls must be serialised by
 * the caller (the outbox store owns that lock).
 */
export async function flushOutbox(items: OutboxItem[], deps: FlushDeps): Promise<void> {
  const now = deps.now ?? (() => Date.now())
  let i = 0
  while (i < items.length) {
    if (!deps.isReady()) return
    const item = items[i]!
    if ((item.nextAttemptAt ?? 0) > now()) return
    let outcome: OutboxOutcome
    try {
      if (item.newSession && deps.ensureSession) await deps.ensureSession(item)
      outcome = await deps.send(item)
    } catch { outcome = 'retry' }
    if (outcome === 'sent') {
      items.splice(i, 1)
      deps.save(items)
      continue
    }
    item.attempts += 1
    item.nextAttemptAt = now() + outboxBackoffMs(item.attempts)
    deps.save(items)
    return // keep per-session order; retry after the backoff
  }
}
