// Pure undo-send rules: what Undo does for the just-sent user message, and how to find that
// message in server history so a fork can drop it (the server has no delete-last-message RPC).
export const UNDO_WINDOW_MS = 5000

export interface UndoMessageLike {
  id: string
  role: string
  text?: string
  runId?: string
  historyIndex?: number
  streaming?: boolean
  outboxId?: string
  queued?: boolean
  failed?: boolean
  seq?: number
}

export type UndoDecision = 'cancel-outbox' | 'cancel-queued' | 'stop' | 'remove'

/** True once the assistant has produced visible text or started a tool for this send. */
export function hasMeaningfulOutput(messages: readonly UndoMessageLike[], sent: UndoMessageLike): boolean {
  const idx = messages.findIndex((m) => m.id === sent.id)
  const after = idx >= 0
    ? messages.slice(idx + 1)
    : sent.runId ? messages.filter((m) => m.runId === sent.runId && m.id !== sent.id) : []
  return after.some((m) =>
    (m.role === 'assistant' && (m.text ?? '').trim().length > 0) ||
    m.role === 'tool')
}

/**
 * What clicking Undo should do: offline outbox and server-queued prompts are simply cancelled;
 * a run with no visible assistant output yet is stopped and removed; one that already answered
 * is only stopped so real output is never deleted.
 */
export function undoDecision(sent: UndoMessageLike, messages: readonly UndoMessageLike[]): UndoDecision {
  if (sent.outboxId) return 'cancel-outbox'
  if (sent.queued) return 'cancel-queued'
  if (hasMeaningfulOutput(messages, sent)) return 'stop'
  return 'remove'
}

export interface HistoryEntryLike {
  role?: string
  historyIndex?: number | null
  messageIndex?: number | null
  seq?: number
  run_id?: string
  runId?: string
  content?: unknown
}

/** Plain text of a REST history entry (string or content-part array). */
export function historyEntryText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  let out = ''
  for (const part of content) {
    if (typeof part === 'string') { out += part; continue }
    if (!part || typeof part !== 'object') continue
    const p = part as Record<string, unknown>
    if (typeof p.text === 'string') out += p.text
    else if (typeof p.content === 'string') out += p.content
  }
  return out
}

/** History index of the sent user message (prefer seq/runId, fall back to the last matching text). */
export function findUndoHistoryIndex(
  entries: readonly HistoryEntryLike[],
  sent: { seq?: number; runId?: string; text?: string },
): number | null {
  let byId: number | null = null
  for (const e of entries) {
    if (e.role !== 'user') continue
    const idx = e.historyIndex ?? e.messageIndex
    if (typeof idx !== 'number') continue
    if ((sent.seq !== undefined && e.seq === sent.seq) ||
      (!!sent.runId && (e.run_id === sent.runId || e.runId === sent.runId))) byId = idx
  }
  if (byId !== null) return byId
  const text = (sent.text ?? '').trim()
  if (!text) return null
  let byText: number | null = null
  for (const e of entries) {
    if (e.role !== 'user') continue
    const idx = e.historyIndex ?? e.messageIndex
    if (typeof idx !== 'number') continue
    if (historyEntryText(e.content).trim() === text) byText = idx
  }
  return byText
}
