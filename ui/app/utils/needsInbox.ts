// "Needs you" inbox: pure aggregation of things waiting on the user into one calm list.
// Sources: pending exec approvals, failed routine runs, unresolved browser handoffs, unanswered
// confirm/draft cards from the last 48h, and unread routine results. Dismissals are local ids.

export type InboxKind = 'approval' | 'failed-run' | 'handoff' | 'card' | 'unread-routine'

export interface InboxApproval {
  requestId: string
  command: string
  sessionKey?: string | null
  receivedAt?: number
}

export interface InboxFailedRun {
  jobId: string
  jobName?: string
  status: string
  startedAtMs: number
  error?: string
  sessionKey?: string | null
}

export interface InboxHandoff {
  chatKey: string
  blockId: string
  title?: string
  url?: string
  reason?: string
  at?: number
}

export interface InboxCard {
  chatKey: string
  blockId: string
  type: 'confirm' | 'draft'
  title?: string
  text?: string
  at?: number
}

export interface InboxUnreadRoutine {
  sessionKey: string
  title?: string
  updatedAt?: number
}

export interface InboxInput {
  approvals: InboxApproval[]
  failedRuns: InboxFailedRun[]
  handoffs: InboxHandoff[]
  cards: InboxCard[]
  unreadRoutines: InboxUnreadRoutine[]
  dismissed: Record<string, number>
  now: number
  cardWindowMs?: number
}

export interface InboxItem {
  id: string
  kind: InboxKind
  title: string
  detail: string
  url: string
  at: number
}

export const INBOX_DISMISSED_KEY = 'moltis:needs-dismissed'
export const CARD_WINDOW_MS = 48 * 60 * 60 * 1000

export const FAILED_RUN_STATUSES = ['error', 'failed', 'failure', 'timeout']

export function isFailedRunStatus(status: string | undefined | null): boolean {
  return FAILED_RUN_STATUSES.includes(String(status ?? '').toLowerCase())
}

export function chatUrl(key: string | null | undefined): string {
  return `/c/${encodeURIComponent(key || 'main')}`
}

export function truncateInboxText(text: string, max = 110): string {
  const one = String(text ?? '').replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

export function approvalInboxId(requestId: string): string { return `approval:${requestId}` }
export function runInboxId(jobId: string, startedAtMs: number): string { return `run:${jobId}:${startedAtMs}` }
export function handoffInboxId(chatKey: string, blockId: string): string { return `handoff:${chatKey}:${blockId}` }
export function cardInboxId(chatKey: string, blockId: string): string { return `card:${chatKey}:${blockId}` }
export function routineInboxId(sessionKey: string): string { return `routine:${sessionKey}` }

const KIND_ORDER: Record<InboxKind, number> = { approval: 0, handoff: 1, card: 2, 'failed-run': 3, 'unread-routine': 4 }

export function buildNeedsInbox(input: InboxInput): InboxItem[] {
  const items: InboxItem[] = []
  for (const a of input.approvals) {
    items.push({
      id: approvalInboxId(a.requestId),
      kind: 'approval',
      title: 'Approval needed',
      detail: truncateInboxText(a.command || 'A command is waiting for your approval.'),
      url: chatUrl(a.sessionKey),
      at: a.receivedAt ?? 0,
    })
  }
  for (const r of input.failedRuns) {
    if (!isFailedRunStatus(r.status)) continue
    items.push({
      id: runInboxId(r.jobId, r.startedAtMs),
      kind: 'failed-run',
      title: `${r.jobName || 'Routine'} failed`,
      detail: truncateInboxText(r.error || `Last run finished with status “${r.status}”.`),
      url: r.sessionKey ? chatUrl(r.sessionKey) : '/routines',
      at: r.startedAtMs,
    })
  }
  for (const h of input.handoffs) {
    items.push({
      id: handoffInboxId(h.chatKey, h.blockId),
      kind: 'handoff',
      title: 'A page needs a human',
      detail: truncateInboxText(h.title || h.url || h.reason || 'The browser hit a wall and is waiting for you.'),
      url: chatUrl(h.chatKey),
      at: h.at ?? 0,
    })
  }
  const windowMs = input.cardWindowMs ?? CARD_WINDOW_MS
  for (const c of input.cards) {
    const at = c.at ?? 0
    if (at && input.now - at > windowMs) continue
    items.push({
      id: cardInboxId(c.chatKey, c.blockId),
      kind: 'card',
      title: c.type === 'draft' ? 'Draft waiting for review' : 'Confirmation waiting',
      detail: truncateInboxText(c.title || c.text || 'A card in your chat is waiting for an answer.'),
      url: chatUrl(c.chatKey),
      at,
    })
  }
  for (const u of input.unreadRoutines) {
    items.push({
      id: routineInboxId(u.sessionKey),
      kind: 'unread-routine',
      title: `${u.title || 'Routine'} has a new result`,
      detail: 'Unread routine result',
      url: chatUrl(u.sessionKey),
      at: u.updatedAt ?? 0,
    })
  }
  const live = items.filter((i) => !(i.id in input.dismissed))
  return live.sort((a, b) => (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) || (b.at - a.at) || a.id.localeCompare(b.id))
}

export function readInboxDismissed(storage: Pick<Storage, 'getItem'> | null | undefined): Record<string, number> {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(INBOX_DISMISSED_KEY) || '{}')
    if (!raw || typeof raw !== 'object') return {}
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
    return out
  } catch {
    return {}
  }
}

export function writeInboxDismissed(storage: Pick<Storage, 'setItem'> | null | undefined, dismissed: Record<string, number>): void {
  try { storage?.setItem(INBOX_DISMISSED_KEY, JSON.stringify(dismissed)) } catch { /* private mode */ }
}

export function dismissInboxItem(dismissed: Record<string, number>, id: string, now = Date.now()): Record<string, number> {
  return { ...dismissed, [id]: now }
}
