// Plain message-shape helpers for the offline outbox, shared by the chat store and the harness.
// Kept free of store imports so reload restore and server-ack dedupe can be tested in Node.
export interface OutboxBubbleLike {
  id: string
  role: string
  createdAt: number
  seq?: number
  queued?: boolean
  outboxId?: string
  runId?: string
}

/** The optimistic bubble for a queued prompt; `id` is the clientId so restore is idempotent. */
export function outboxBubble(item: { clientId: string; text: string; createdAt: number; seq?: number }) {
  return {
    id: item.clientId,
    role: 'user' as const,
    text: item.text,
    createdAt: item.createdAt,
    ...(item.seq !== undefined ? { seq: item.seq } : {}),
    queued: true,
    outboxId: item.clientId,
  }
}

export function findOutboxBubble<T extends OutboxBubbleLike>(messages: T[], clientId: string): T | undefined {
  return messages.find((m) => m.outboxId === clientId)
}

/** Server acknowledged: the bubble becomes a normal sent message exactly once. */
export function markOutboxSent(msg: { queued?: boolean; outboxId?: string }): void {
  msg.outboxId = undefined
  msg.queued = false
}

/**
 * Drop optimistic user copies the server already returned under the same seq/runId. History merges
 * must not leave both the queued bubble and its acknowledged server message on screen.
 */
export function dedupeAgainstServer<T extends OutboxBubbleLike>(extras: T[], server: T[]): T[] {
  const ids = new Set(server.map((m) => m.id))
  const seqs = new Set<number>()
  const runs = new Set<string>()
  for (const m of server) {
    if (m.role !== 'user') continue
    if (m.seq !== undefined) seqs.add(m.seq)
    if (m.runId) runs.add(m.runId)
  }
  return extras.filter((m) => {
    if (ids.has(m.id)) return false
    if (m.role !== 'user') return true
    if (m.seq !== undefined && seqs.has(m.seq)) return false
    if (m.runId && runs.has(m.runId)) return false
    return true
  })
}
