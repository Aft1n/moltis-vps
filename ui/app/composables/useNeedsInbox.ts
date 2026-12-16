// Needs-you inbox: gathers pending approvals, failed routine runs, unresolved browser handoffs,
// fresh unanswered confirm/draft cards and unread routine results into one list with local dismissals.
import { computed, ref } from 'vue'
import { asArray, createSharedComposable } from '~/api/shared'
import { useMoltis } from '~/composables/useMoltis'
import { useChatStore } from '~/stores/chat'
import { useSessions } from '~/api/sessions'
import { useGenResolved, genBlockId } from '~/composables/useGenResolved'
import { parseGenUi, splitGenUi, type GenBlock } from '~/utils/genui'
import { targetSessionKey } from '~/utils/routineDelivery'
import {
  buildNeedsInbox, CARD_WINDOW_MS, dismissInboxItem, isFailedRunStatus, readInboxDismissed, writeInboxDismissed,
  type InboxCard, type InboxFailedRun, type InboxHandoff, type InboxUnreadRoutine,
} from '~/utils/needsInbox'

function blocksOf(text: string): GenBlock[] {
  try {
    return splitGenUi(text).filter((s) => s.kind === 'ui').flatMap((s) => parseGenUi(s.text))
  } catch {
    return []
  }
}

export const useNeedsInbox = createSharedComposable(() => {
  const chat = useChatStore()
  const sessions = useSessions()
  const resolved = useGenResolved()
  const { rpc, on, onReady } = useMoltis()

  const failedRuns = ref<InboxFailedRun[]>([])
  const open = ref(false)
  const dismissed = ref<Record<string, number>>(readInboxDismissed(import.meta.client ? localStorage : null))

  function persist(next: Record<string, number>) {
    dismissed.value = next
    if (import.meta.client) writeInboxDismissed(localStorage, next)
  }

  function routineChatKey(job: Record<string, unknown>, run?: Record<string, unknown>): string | null {
    if (typeof run?.sessionKey === 'string' && run.sessionKey) return run.sessionKey
    return targetSessionKey(job.sessionTarget)
  }

  async function refreshRuns() {
    try {
      const res = await rpc<unknown>('cron.list', {})
      const jobs = asArray<Record<string, unknown>>(res, 'jobs')
      const out: InboxFailedRun[] = []
      await Promise.all(jobs.map(async (job) => {
        const id = typeof job.id === 'string' ? job.id : ''
        if (!id) return
        const name = typeof job.name === 'string' ? job.name : 'Routine'
        const state = (job.state ?? {}) as { lastStatus?: string; lastRunAtMs?: number; lastError?: string }
        const runRes = await rpc<unknown>('cron.runs', { id, limit: 1 }).catch(() => null)
        const latest = asArray<Record<string, unknown>>(runRes, 'runs')[0]
        if (latest) {
          const status = typeof latest.status === 'string' ? latest.status : state.lastStatus || ''
          if (!isFailedRunStatus(status)) return
          out.push({
            jobId: id,
            jobName: name,
            status,
            startedAtMs: Number(latest.startedAtMs ?? state.lastRunAtMs ?? 0) || 0,
            error: typeof latest.error === 'string' ? latest.error : state.lastError,
            sessionKey: routineChatKey(job, latest),
          })
        } else if (isFailedRunStatus(state.lastStatus)) {
          out.push({
            jobId: id,
            jobName: name,
            status: state.lastStatus!,
            startedAtMs: Number(state.lastRunAtMs ?? 0) || 0,
            error: state.lastError,
            sessionKey: routineChatKey(job),
          })
        }
      }))
      failedRuns.value = out
    } catch { /* inbox is best-effort */ }
  }

  const handoffs = computed<InboxHandoff[]>(() => {
    const out: InboxHandoff[] = []
    for (const [key, view] of Object.entries(chat.views)) {
      for (const m of view.messages) {
        if (m.role !== 'assistant' || !m.text) continue
        for (const b of blocksOf(m.text)) {
          if (b.type !== 'browser' && b.type !== 'handoff') continue
          const blockId = genBlockId(key, b)
          if (resolved.get(blockId)) continue
          out.push({
            chatKey: key,
            blockId,
            title: String(b.title || b.site || b.url || ''),
            url: String(b.url || ''),
            reason: String(b.reason || ''),
            at: m.createdAt,
          })
        }
      }
    }
    return out
  })

  const cards = computed<InboxCard[]>(() => {
    const cutoff = Date.now() - CARD_WINDOW_MS
    const out: InboxCard[] = []
    for (const [key, view] of Object.entries(chat.views)) {
      for (const m of view.messages) {
        if (m.role !== 'assistant' || !m.text) continue
        if (m.createdAt && m.createdAt < cutoff) continue
        for (const b of blocksOf(m.text)) {
          if (b.type !== 'confirm' && b.type !== 'draft') continue
          const blockId = genBlockId(key, b)
          if (resolved.get(blockId)) continue
          out.push({
            chatKey: key,
            blockId,
            type: b.type,
            title: String(b.title || ''),
            text: String(b.text || b.description || ''),
            at: m.createdAt,
          })
        }
      }
    }
    return out
  })

  const unreadRoutines = computed<InboxUnreadRoutine[]>(() =>
    sessions.sessions.value
      .filter((s) => s.kind === 'cron' && s.unread)
      .map((s) => ({ sessionKey: s.key, title: s.title, updatedAt: s.updatedAt })),
  )

  const items = computed(() => buildNeedsInbox({
    approvals: chat.approvals,
    failedRuns: failedRuns.value,
    handoffs: handoffs.value,
    cards: cards.value,
    unreadRoutines: unreadRoutines.value,
    dismissed: dismissed.value,
    now: Date.now(),
  }))

  const count = computed(() => items.value.length)

  function dismiss(id: string) {
    persist(dismissInboxItem(dismissed.value, id))
  }

  /** Clear every item currently shown; new items (new ids) show up again later. */
  function clear() {
    let next = { ...dismissed.value }
    const now = Date.now()
    for (const item of items.value) next = dismissInboxItem(next, item.id, now)
    persist(next)
  }

  function refresh() {
    void refreshRuns()
    void sessions.refresh({ silent: true }).catch(() => {})
  }

  function openInbox() {
    open.value = true
  }

  onReady(() => { void refreshRuns() })
  on('cron', () => { void refreshRuns() })

  return { items, count, open, openInbox, handoffs, cards, failedRuns, unreadRoutines, dismissed, dismiss, clear, refresh }
})
