// Chat state: per-session timelines, live streaming reducer, sending, approvals. API documented in docs/API-MAP.md.
import { defineStore } from 'pinia'
import { computed, reactive, ref, shallowRef } from 'vue'
import {
  APPROVAL_TIMEOUT_MS, CONTINUE_PROMPT, MAX_WS_FRAME, RETRY_PROMPTS, SLASH_COMMANDS,
  contextUsage as computeContextUsage, fetchHistory, historyToMessages, localId, makeToolMessage, parseSlash,
  stripChannelPrefix, toolAttachments, transcribe, uploadFile,
} from '~/api/chat'
import type {
  ApprovalRequest, ChatContext, ChatErrorInfo, ChatMessage, ChatPayload, CompactInfo, RetryKind, SendInput,
  SessionStatus, SessionView, UploadedDocument,
} from '~/api/chat'
import { asArray, baseName, errMsg, uuid, whenConnected } from '~/api/shared'
import { del as cacheDel, get as cacheGet, set as cacheSet, loadSync, saveSync } from '~/core/persist'
import { useMoltis } from '~/composables/useMoltis'
import { moltis, RpcFailure } from '~/core/rpc'
import { api, mediaUrl } from '~/core/api'
import { autoRead, fetchVoiceProviders, probeVoiceCapabilities, serverSttConfigured, serverSttProvider, serverTtsConfigured, serverTtsProvider, sttLocal, ttsLocal, speak } from '~/composables/useVoiceCapabilities'
import { deviceSpeechSupported, speechTextFromMessage, speakOnDevice } from '~/utils/speech'
import { VoiceFailover, isVoiceRetryable, sttAttempts, ttsAttempts } from '~/utils/voice-chain'
import { useConnection } from '~/stores/connection'
import { compressImage } from '~/utils/images'
import { ChainFailover, modelParts, orderChain, readChain, retryThroughChain, type ChainEntry, type FallbackTarget, type ModelRef } from '~/utils/provider-chain'
import { useOutbox } from '~/stores/outbox'
import { shouldQueueSend, type OutboxFile, type OutboxItem, type OutboxOutcome } from '~/utils/outbox'
import { dedupeAgainstServer, findOutboxBubble, markOutboxSent, outboxBubble } from '~/utils/outboxMessages'
import { rewindPoint } from '~/utils/rewind'
import { isTombstoned, readTombstones, tombstoneKeys } from '~/utils/sessionTombstones'
import {
  canDeliverToOrigin, detectRoutinePrompt, getRoutineOrigin, isRoutineActivity, isRoutineOriginSessionKey,
  isRoutineSessionKey, rederiveRoutinePrompts, ROUTINE_REPORT_PREFIX, syncRoutineOriginsFromJobs,
} from '~/utils/routineDelivery'

const MODEL_KEY = 'molt-ui:model'
const OFFICIAL_RICH_REPLIES_KEY = 'moltis-official-rich-replies'
const MAX_UPLOAD = 25 * 1024 * 1024
const COMPACT_DEBOUNCE_MS = 500
// Offline cache: 400 messages per session, newest 40 sessions overall.
const CHAT_CACHE_CAP = 400
const CHAT_CACHE_KEYS = 40
// Bump when message derivation changes (e.g. folded routine prompt detection) to discard stale cached shapes.
const CHAT_CACHE_VERSION = 'v2'
const CHAT_KEYS_INDEX = `chat-keys-${CHAT_CACHE_VERSION}`
// Launchpad ("entry") chat hygiene: compact when it is 70% full, digest every 20 user messages.
const ENTRY_COMPACT_PCT = 70
const ENTRY_COMPACT_WINDOW_MS = 10 * 60_000
const ENTRY_LEAN_KEY = 'moltis-entry-lean'
const ENTRY_DIGEST_COUNT_KEY = 'moltis-entry-digest-count'
const ENTRY_DIGEST_EVERY = 20
const ENTRY_DIGEST_PROMPT = [
  'Housekeeping for Launchpad. Do not reply with chatter.',
  'Read the last 40 messages of session `main` with sessions_history (key: "main", limit: 40).',
  'Choose the 5 most durable facts — stable preferences, ongoing projects, people, decisions — that should survive a context wipe.',
  'Save them with memory_save: file "MEMORY.md", append true, content starting with "<!-- entry-digest -->" followed by a dated markdown bullet list of exactly those facts.',
  'If nothing durable is there, save nothing.',
].join('\n')
// Progressively smaller encodes until a message with images fits one WebSocket frame.
const IMAGE_LEVELS = [{ maxEdge: 1600, quality: 0.82 }, { maxEdge: 1280, quality: 0.75 }, { maxEdge: 1024, quality: 0.7 }, { maxEdge: 768, quality: 0.6 }, { maxEdge: 512, quality: 0.5 }]

const emptyView = (key: string): SessionView => ({
  key, messages: [], queue: [], loaded: false, loading: false, loadingOlder: false, error: null,
  hasMore: false, nextCursor: null, total: null, lastHistoryIndex: -1, lastSeq: 0, commandMode: false,
  historyLoaded: false,
})
const idleStatus = (): SessionStatus => ({ replying: false, runId: null, thinking: false, thinkingText: '', voicePending: false, retry: null, unread: false, routine: false })
const IDLE: Readonly<SessionStatus> = Object.freeze(idleStatus())
const EMPTY_VIEW: Readonly<SessionView> = Object.freeze(emptyView(''))

interface SwitchPayload {
  entry?: { key?: string; model?: string | null; messageCount?: number }
  replying?: boolean
  thinkingText?: string
  voicePending?: boolean
}
interface PeekPayload { active?: boolean; thinkingText?: string | null; toolCalls?: { id: string; name: string; arguments?: Record<string, unknown>; startedAt?: number }[] }
interface SendResponse { ok?: boolean; runId?: string; queued?: boolean; rejected?: boolean; reason?: string }

/** How a send ended: 'queued' is a fresh offline prompt, 'retry' left it in the outbox. */
type SendOutcome = 'sent' | 'queued' | 'retry' | 'failed'

interface FailoverRun { key: string; params: Record<string, unknown>; chain: ChainFailover; models: ModelRef[] }

/** Opt-in official v2 rich-reply directives; off by default so v1 receives identical params. */
function officialRichRepliesEnabled(): boolean {
  try { return localStorage.getItem(OFFICIAL_RICH_REPLIES_KEY) === '1' } catch { return false }
}

function errorInfo(error: ChatPayload['error'], fallback?: string): ChatErrorInfo {
  if (typeof error === 'string') return { detail: error }
  const detail = error?.detail || error?.message || fallback || 'Something went wrong'
  return { title: error?.title, detail, type: error?.type, canContinue: error?.canContinue, retryAfterMs: error?.retryAfterMs, resetsAt: error?.resetsAt, provider: error?.provider }
}

const errorText = (error: ChatPayload['error']) => (error ? errorInfo(error).detail : undefined)

export const useChatStore = defineStore('chat', () => {
  const { rpc, on, onReady } = useMoltis()

  const activeKey = ref('main')
  const views = reactive<Record<string, SessionView>>({})
  const statuses = reactive<Record<string, SessionStatus>>({})
  const approvals = ref<ApprovalRequest[]>([])
  const context = shallowRef<ChatContext | null>(null)
  const sessionModels = reactive<Record<string, string>>({})
  const preferredModel = ref(localStorage.getItem(MODEL_KEY) || '')
  const feedbackEnabled = ref(false)

  const stale = new Set<string>()
  const pendingToolEnds = new Map<string, ChatPayload>()
  const routineRunStarts = new Map<string, number>()
  const routineForwarding = new Set<string>()
  let originsSynced = false
  const lastCompactAt = new Map<string, number>()
  const compactingNotice = new Map<string, string>()
  let entryCompactAt = 0
  let entryCompactInFlight = false
  let entryDigestInFlight = false
  let entryDigestCount = -1
  const cacheTimers = new Map<string, ReturnType<typeof setTimeout>>()
  let openSeq = 0
  let contextTimer: ReturnType<typeof setTimeout> | undefined

  // ── getters ────────────────────────────────────────────────
  const view = computed<SessionView>(() => views[activeKey.value] ?? EMPTY_VIEW)
  const messages = computed(() => view.value.messages)
  const queue = computed(() => view.value.queue)
  const status = computed<SessionStatus>(() => statuses[activeKey.value] ?? IDLE)
  const replying = computed(() => status.value.replying)
  const anyReplying = computed(() => Object.values(statuses).some((s) => s.replying))
  const activeApprovals = computed(() => approvals.value.filter((a) => !a.sessionKey || a.sessionKey === activeKey.value))
  const contextUsage = computed(() => computeContextUsage(context.value))
  const model = computed(() => sessionModels[activeKey.value] || preferredModel.value)

  /** Status for any session (read-only defaults when unknown). */
  const statusOf = (key: string): SessionStatus => statuses[key] ?? IDLE

  function viewOf(key: string): SessionView {
    if (!views[key]) views[key] = emptyView(key)
    return views[key]!
  }
  function statusFor(key: string): SessionStatus {
    if (!statuses[key]) statuses[key] = idleStatus()
    return statuses[key]!
  }
  /** Push and return the reactive proxy (mutating the raw object would not re-render). */
  function pushMsg(list: ChatMessage[], msg: ChatMessage): ChatMessage {
    list.push(msg)
    return list[list.length - 1]!
  }
  function notice(key: string, text: string, extra: Partial<ChatMessage> = {}): ChatMessage {
    return pushMsg(viewOf(key).messages, { id: localId(), role: 'notice', text, createdAt: Date.now(), ...extra })
  }
  function errorItem(key: string, error: ChatErrorInfo, runId?: string): ChatMessage {
    return pushMsg(viewOf(key).messages, { id: localId(), role: 'error', text: error.detail, createdAt: Date.now(), error, runId })
  }
  function dismiss(id: string) {
    for (const v of Object.values(views)) {
      const i = v.messages.findIndex((m) => m.id === id)
      if (i >= 0) v.messages.splice(i, 1)
    }
  }
  function settle(st: SessionStatus) {
    Object.assign(st, { replying: false, runId: null, thinking: false, thinkingText: '', voicePending: false, retry: null })
  }

  // ── provider failover (primary → fallbacks from the provider chain) ──
  const failovers = new Map<string, FailoverRun>()

  /** Order saved in Settings → Models, merged over the providers `/api/bootstrap` reports. */
  function chainForSend(): { chain: ChainEntry[]; models: ModelRef[] } {
    const models = (useConnection().models ?? []) as ModelRef[]
    const providers = [...new Map(models.filter((m) => m.provider).map((m) => [m.provider!, { name: m.provider!, model: m.id }])).values()]
    return { chain: orderChain(readChain(), providers), models }
  }

  function watchFailover(runId: string, key: string, params: Record<string, unknown>) {
    const { chain, models } = chainForSend()
    if (chain.length < 2) return
    const chosen = typeof params.model === 'string' ? params.model : ''
    const failover = new ChainFailover({ chain, models })
    failover.start(modelParts(chosen).provider, chosen || null)
    failovers.set(runId, { key, params, chain: failover, models })
  }

  /** Retry on the next chain provider; false means surface the error. */
  function attemptFailover(runId: string | undefined, payload: ChatPayload, key: string, st: SessionStatus, v: SessionView | undefined): boolean {
    const attempt = runId ? failovers.get(runId) : undefined
    if (!attempt || attempt.key !== key) return false
    failovers.delete(runId!)
    const info = errorInfo(payload.error, payload.message)
    if (info.provider) attempt.chain.start(info.provider, null)
    const from = attempt.chain.failedFrom
    const target = attempt.chain.onError(info)
    if (!target) return false
    clearPendingEnds(key)
    if (v) {
      closeStream(v, runId)
      finishRunningTools(v, runId, 'error')
    }
    st.replying = true
    void retryThroughChain({
      failover: attempt.chain,
      error: info,
      target,
      from,
      label: (provider: string) => provider ? provider.charAt(0).toUpperCase() + provider.slice(1) : 'The provider',
      note: (text) => notice(key, text),
      resend: async (chosen: FallbackTarget) => {
        const params: Record<string, unknown> = { ...attempt.params, model: chosen.model, _seq: ++viewOf(key).lastSeq }
        try {
          await rpc('sessions.patch', { key, model: chosen.model }).catch(() => {})
          const res = await rpc<SendResponse>('chat.send', params)
          if (!res || res.rejected) {
            settle(st)
            errorItem(key, { title: 'Message not delivered', detail: res?.reason || 'The fallback provider rejected the retry.' })
            return false
          }
          if (res.runId) {
            st.runId = res.runId
            st.replying = true
            failovers.set(res.runId, { key, params, chain: attempt.chain, models: attempt.models })
          }
          return true
        } catch (e) {
          settle(st)
          errorItem(key, { detail: errMsg(e, 'The fallback send failed') })
          return false
        }
      },
    })
    return true
  }
  /** The assistant message still receiving deltas for this run (usually the last item). */
  function streamOf(v: SessionView, runId?: string): ChatMessage | undefined {
    return v.messages.findLast((m) => m.role === 'assistant' && m.streaming && (!runId || !m.runId || m.runId === runId))
  }
  /** Ends the streaming assistant bubble; drops it when it only held whitespace (returns its reasoning). */
  function closeStream(v: SessionView, runId?: string): string | undefined {
    const msg = streamOf(v, runId)
    if (!msg) return undefined
    msg.streaming = false
    if (msg.text.trim()) return undefined
    v.messages.splice(v.messages.indexOf(msg), 1)
    return msg.reasoning
  }
  function finishRunningTools(v: SessionView, runId: string | undefined, toStatus: 'ok' | 'error', error?: string) {
    for (const m of v.messages) {
      if (m.role === 'tool' && m.tool?.status === 'running' && (!runId || m.runId === runId)) {
        m.tool.status = toStatus
        if (error) m.tool.error = error
        m.streaming = false
      }
    }
  }
  function clearPendingEnds(key: string) {
    for (const k of pendingToolEnds.keys()) if (k.startsWith(`${key}\n`)) pendingToolEnds.delete(k)
  }
  function scheduleContext() {
    clearTimeout(contextTimer)
    contextTimer = setTimeout(() => { refreshContext().catch(() => {}) }, 800)
  }

  // ── offline cache ──────────────────────────────────────────
  const chatCacheKey = (key: string) => `chat:${CHAT_CACHE_VERSION}:${key}`

  function chatCacheKeys(): string[] {
    return loadSync<string[]>(CHAT_KEYS_INDEX) ?? []
  }

  /** Remember the newest N session keys and evict the rest, so the cache cannot grow forever. */
  function touchChatCacheKey(key: string) {
    if (isTombstoned(key, readTombstones())) { void cacheDel(chatCacheKey(key)); return }
    const keys = chatCacheKeys().filter((k) => k !== key)
    keys.push(key)
    for (const k of keys.slice(0, Math.max(0, keys.length - CHAT_CACHE_KEYS))) void cacheDel(chatCacheKey(k))
    saveSync(CHAT_KEYS_INDEX, keys.slice(-CHAT_CACHE_KEYS))
  }

  /** Cache stores raw messages only; routine prompt flags are re-derived on load so they never go stale. */
  function cacheSafeMessages(messages: ChatMessage[]): ChatMessage[] {
    return messages.map((m) => {
      if (!m.routinePrompt && !m.streaming && !m.pending) return m
      const copy = { ...m }
      delete copy.streaming
      delete copy.pending
      delete copy.routinePrompt
      return copy
    })
  }

  async function persistChat(key: string) {
    const v = views[key]
    if (!v?.loaded) return
    await cacheSet(chatCacheKey(key), { messages: cacheSafeMessages(v.messages.slice(-CHAT_CACHE_CAP)) })
    touchChatCacheKey(key)
  }

  /** Debounced so a streaming turn writes once, not per token. */
  function scheduleCache(key: string) {
    clearTimeout(cacheTimers.get(key))
    cacheTimers.set(key, setTimeout(() => {
      cacheTimers.delete(key)
      if (!isTombstoned(key, readTombstones())) void persistChat(key)
    }, 300))
  }

  /** Load a conversation from IndexedDB before the socket answers. */
  async function hydrateCache(key: string): Promise<boolean> {
    const v = viewOf(key)
    if (v.loaded) return v.cached === true
    if (isTombstoned(key, readTombstones())) return false
    const env = await cacheGet<{ v?: number; messages: ChatMessage[] }>(chatCacheKey(key))
    const cached = env?.data.messages
    if (!cached?.length) return false
    v.messages = rederiveRoutinePrompts(cached.map((m) => ({ ...m, streaming: false, pending: false })), key)
    v.loaded = true
    v.historyLoaded = false
    v.cached = true
    return true
  }

  function dropCache(key: string) {
    clearTimeout(cacheTimers.get(key))
    cacheTimers.delete(key)
    void cacheDel(chatCacheKey(key))
    saveSync(CHAT_KEYS_INDEX, chatCacheKeys().filter((k) => k !== key))
  }

  // ── idle prefetch ──────────────────────────────────────────
  // Warm the newest 10 sessions while the browser is idle, so the next visit paints from cache.
  const PREFETCH_KEYS = 10
  const PREFETCH_COOLDOWN_MS = 5 * 60_000
  let prefetchGen = 0
  let prefetchHandle: number | null = null
  let lastPrefetchAt = 0

  function idle(fn: () => void): number {
    if (typeof requestIdleCallback === 'function') return requestIdleCallback(fn, { timeout: 1500 }) as unknown as number
    return setTimeout(fn, 200) as unknown as number
  }

  function cancelPrefetch() {
    prefetchGen++
    if (prefetchHandle === null) return
    if (typeof cancelIdleCallback === 'function') cancelIdleCallback(prefetchHandle)
    clearTimeout(prefetchHandle)
    prefetchHandle = null
  }

  async function prefetch(keys: string[]) {
    if (!keys.length || (typeof navigator !== 'undefined' && !navigator.onLine)) return
    if (Date.now() - lastPrefetchAt < PREFETCH_COOLDOWN_MS) return
    lastPrefetchAt = Date.now()
    const gen = ++prefetchGen
    const queue = keys.slice(0, PREFETCH_KEYS)
    const step = async () => {
      prefetchHandle = null
      if (gen !== prefetchGen) return
      const key = queue.shift()
      if (!key) return
      // Skip only the conversation already open and reconciled; Launchpad itself is a prefetch target.
      if ((key === activeKey.value && views[key]?.historyLoaded) || isTombstoned(key, readTombstones())) {
        prefetchHandle = idle(step)
        return
      }
      try {
        const page = await fetchHistory(key, { limit: 120 })
        const loaded = historyToMessages(page.history, key)
        const env = await cacheGet<{ messages: ChatMessage[] }>(chatCacheKey(key))
        const merged = rederiveRoutinePrompts(mergeMessages(loaded, env?.data.messages ?? []), key)
        await cacheSet(chatCacheKey(key), { messages: cacheSafeMessages(merged.slice(-CHAT_CACHE_CAP)) })
        touchChatCacheKey(key)
      } catch { /* a prefetch failure must not surface */ }
      if (gen === prefetchGen) prefetchHandle = idle(step)
    }
    // Wait a beat so prefetch never competes with the first paint or its own revalidation request.
    prefetchHandle = setTimeout(() => { prefetchHandle = idle(step) }, 500) as unknown as number
  }

  // ── history ────────────────────────────────────────────────
  /** Server history wins per message id; cached messages the server no longer returns survive. */
  function mergeMessages(server: ChatMessage[], existing: ChatMessage[]): ChatMessage[] {
    const out = server.slice()
    const seen = new Set(out.map((m) => m.id))
    const extras: ChatMessage[] = []
    for (const m of existing) {
      if (seen.has(m.id)) continue
      const keep = m.streaming || m.pending || m.historyIndex !== undefined ||
        (m.role === 'user' && (m.runId !== undefined || m.seq !== undefined))
      if (!keep) continue
      extras.push(m)
      seen.add(m.id)
    }
    // A queued bubble and its acknowledged server copy (same seq/runId) must render once.
    out.push(...dedupeAgainstServer(extras, out))
    // Stable order: server numbering first, live/optimistic messages after it.
    return out.sort((a, b) => {
      const ai = a.historyIndex
      const bi = b.historyIndex
      if (ai === undefined && bi === undefined) return 0
      if (ai === undefined) return 1
      if (bi === undefined) return -1
      return ai - bi
    })
  }

  async function loadLatest(key: string, opts: { replace?: boolean } = {}) {
    const v = viewOf(key)
    const page = await fetchHistory(key, { limit: 120 })
    const loaded = historyToMessages(page.history, key)
    let maxIdx = -1
    let maxSeq = 0
    for (const m of loaded) {
      if (m.historyIndex !== undefined && m.historyIndex > maxIdx) maxIdx = m.historyIndex
      if (m.role === 'user' && (m.seq ?? 0) > maxSeq) maxSeq = m.seq ?? 0
    }
    const loadedRuns = new Set(loaded.filter((m) => m.role === 'user' && m.runId).map((m) => m.runId))
    // Keep what history cannot know yet: optimistic sends and live output of a running reply.
    const previous = v.messages
    const live = previous.filter((m) =>
      (m.pending && !(m.seq !== undefined && m.seq <= maxSeq)) ||
      (m.streaming && m.historyIndex === undefined) ||
      (m.role === 'user' && m.historyIndex === undefined && m.runId && !loadedRuns.has(m.runId) && !m.failed),
    )
    // Reconcile instead of blanking: cached messages the server dropped remain until an explicit delete.
    v.messages = rederiveRoutinePrompts(opts.replace ? [...loaded, ...live] : mergeMessages(loaded, previous), key)
    v.queue = v.queue.filter((m) => (m.seq ?? 0) > maxSeq)
    v.hasMore = page.hasMore
    v.nextCursor = page.nextCursor
    v.total = page.totalMessages
    v.lastHistoryIndex = Math.max(maxIdx, -1)
    const kept = [...live, ...v.queue].filter((m) => m.role === 'user').map((m) => m.seq ?? 0)
    v.lastSeq = Math.max(maxSeq, ...kept)
    v.loaded = true
    v.historyLoaded = true
    v.cached = false
    v.error = null
    stale.delete(key)
    scheduleCache(key)
  }

  async function loadOlder() {
    const v = views[activeKey.value]
    if (!v || !v.hasMore || v.loadingOlder || v.nextCursor === null) return
    v.loadingOlder = true
    try {
      const page = await fetchHistory(v.key, { cursor: v.nextCursor })
      const have = new Set(v.messages.map((m) => m.historyIndex).filter((i) => i !== undefined))
      const older = rederiveRoutinePrompts(historyToMessages(page.history, v.key).filter((m) => m.historyIndex === undefined || !have.has(m.historyIndex)), v.key)
      v.messages.unshift(...older)
      v.hasMore = page.hasMore
      v.nextCursor = page.nextCursor
      v.total = page.totalMessages ?? v.total
      scheduleCache(v.key)
    } finally {
      v.loadingOlder = false
    }
  }

  /** Restore live state after (re)opening a session whose reply is still running. */
  async function resumeRun(key: string) {
    const v = viewOf(key)
    const st = statusFor(key)
    const lastUser = v.messages.findLast((m) => m.role === 'user' && m.runId)
    if (lastUser?.runId && !st.runId) st.runId = lastUser.runId
    const peek = await rpc<PeekPayload>('chat.peek', { sessionKey: key }).catch(() => null)
    if (!peek?.active) return
    if (peek.thinkingText) { st.thinkingText = peek.thinkingText; st.thinking = true }
    for (const tc of peek.toolCalls ?? []) {
      if (v.messages.some((m) => m.role === 'tool' && m.tool?.id === tc.id)) continue
      v.messages.push(makeToolMessage({ id: tc.id, name: tc.name, args: tc.arguments, status: 'running' }, key, { runId: st.runId ?? undefined, streaming: true, createdAt: tc.startedAt ?? Date.now() }))
    }
  }

  // ── open / navigation ──────────────────────────────────────
  /** Make `key` the active conversation: switch server-side (creates new keys), load history, restore status. */
  async function open(key: string, opts: { projectId?: string; isNew?: boolean } = {}) {
    if (activeKey.value !== key) context.value = null
    activeKey.value = key
    const my = ++openSeq
    cancelPrefetch()
    const v = viewOf(key)
    const st = statusFor(key)
    st.unread = false
    st.routine = false
    const cached = await hydrateCache(key)
    restoreOutbox(key)
    if (opts.isNew) {
      v.loaded = true
      v.historyLoaded = true
      v.cached = false
    }
    const reconcile = async () => {
      let history: Promise<void> = Promise.resolve()
      if (!v.historyLoaded || stale.has(key)) {
        v.loading = !v.loaded
        if (!v.cached) v.error = null
        history = loadLatest(key)
          .catch((e) => { if (!v.messages.length) v.error = errMsg(e, 'Failed to load conversation') })
          .finally(() => { v.loading = false })
      }
      // Offline: cached messages are already on screen; retry this exact view once the socket returns.
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const off = moltis.onReady(() => { off(); void open(key) })
        await history
        return
      }
      try {
        await whenConnected()
        const params: Record<string, unknown> = { key, include_history: false }
        if (opts.projectId) params.project_id = opts.projectId
        const sw = await rpc<SwitchPayload>('sessions.switch', params)
        await history
        if (sw?.entry?.model) sessionModels[key] = sw.entry.model
        if (sw?.replying) {
          st.replying = true
          st.voicePending = sw.voicePending === true
          if (sw.thinkingText) { st.thinkingText = sw.thinkingText; st.thinking = true }
          await resumeRun(key)
        } else {
          settle(st)
        }
        if (my === openSeq) scheduleContext()
      } catch (e) {
        if (!v.loaded) v.error = errMsg(e, 'Failed to open conversation')
      }
      await history
      restoreOutbox(key)
    }
    // Cached content is the first paint: reconciliation runs after it, never before or beside it.
    if (cached) {
      const start = () => { void reconcile() }
      if (typeof requestIdleCallback === 'function') requestIdleCallback(start, { timeout: 400 })
      else setTimeout(start, 16)
    } else await reconcile()
  }

  /** Start a fresh conversation (`session:<uuid>`); the server creates it on switch and inherits the agent. */
  async function newSession(opts: { projectId?: string } = {}): Promise<string> {
    const key = `session:${uuid()}`
    await open(key, { ...opts, isNew: true })
    return key
  }

  async function reload() {
    const v = views[activeKey.value]
    if (!v) return open(activeKey.value)
    v.loading = true
    try { await loadLatest(v.key) } catch (e) { v.error = errMsg(e) } finally { v.loading = false }
  }

  // ── sending ────────────────────────────────────────────────
  function isLocalSlash(name: string, args: string) {
    if (name === 'sh') return !args || ['on', 'off', 'exit'].includes(args.toLowerCase())
    return SLASH_COMMANDS.some((c) => c.name === name)
  }

  async function encodeImages(sources: (File | string)[], level: number, cache: Map<File, string>): Promise<string[]> {
    return Promise.all(sources.map(async (src) => {
      if (level === 0) {
        const hit = typeof src === 'string' ? src : cache.get(src)
        if (hit) return hit
      }
      const file = typeof src === 'string' ? new File([await (await fetch(src)).blob()], 'image') : src
      return (await compressImage(file, IMAGE_LEVELS[level])).dataUrl
    }))
  }

  /** Send a message (text, images, files, voice) to the active (or given) session. */
  async function send(input: SendInput & { resume?: ChatMessage; newSession?: boolean; agentId?: string }): Promise<SendOutcome> {
    const key = input.sessionKey || activeKey.value
    const v = viewOf(key)
    const st = statusFor(key)
    const typed = (input.text ?? '').trim()
    const files = input.files ?? []
    const hasAttachments = files.length > 0 || (input.images?.length ?? 0) > 0
    if (!typed && !hasAttachments) return 'failed'

    const slash = !hasAttachments && !input.voice ? parseSlash(typed) : null
    if (slash && isLocalSlash(slash.name, slash.args)) { runSlash(slash.name, slash.args); return 'sent' }
    const outgoing = v.commandMode && typed && !hasAttachments && slash?.name !== 'sh' ? `/sh ${typed}` : typed
    const resume = input.resume
    const offline = typeof navigator !== 'undefined' && !navigator.onLine

    // Offline prompt: queue it even when the socket still looks connected (CDP offline, flaky
    // link), and never reach chat.send in that state. Auth errors go to the wire instead.
    if (!resume && shouldQueueSend(moltis.state.status, offline)) {
      const seq = ++v.lastSeq
      const { item, files: encoded } = await useOutbox().enqueue({
        sessionKey: key, text: outgoing, model: input.model, agentId: input.agentId, seq, newSession: input.newSession, files,
      })
      const msg = pushMsg(v.messages, { id: item.clientId, role: 'user', text: outgoing, createdAt: item.createdAt, seq, queued: true, outboxId: item.clientId })
      const images = encoded.filter((f) => f.type.startsWith('image/'))
      if (images.length) msg.images = images.map((f) => ({ url: f.dataUrl, name: f.name }))
      const docs = encoded.filter((f) => !f.type.startsWith('image/'))
      if (docs.length) msg.documents = docs.map((f) => ({ url: f.dataUrl, name: f.name, mime: f.type, size: f.size }))
      return 'queued'
    }

    // A queued prompt cannot be delivered while the browser is offline; keep it for the next flush.
    if (resume && offline) return 'retry'
    const seq = resume?.seq ?? ++v.lastSeq
    const msg = resume ?? pushMsg(v.messages, { id: localId(), role: 'user', text: typed, createdAt: Date.now(), seq, pending: true })
    if (resume) {
      msg.pending = true
      msg.failed = false
    }
    if (input.voice?.audioFilename) msg.audio = mediaUrl(key, input.voice.audioFilename)
    try {
      const imageSources: (File | string)[] = [...(input.images ?? [])]
      const docs: UploadedDocument[] = []
      const firstPass = new Map<File, string>()
      for (const f of files) {
        if (f.type.startsWith('image/') && f.type !== 'image/svg+xml') {
          // Decode now so formats the browser can't read (e.g. HEIC on Chrome) fall back to a document upload.
          try {
            firstPass.set(f, (await compressImage(f, IMAGE_LEVELS[0])).dataUrl)
            imageSources.push(f)
            continue
          } catch { /* upload instead */ }
        }
        if (f.size > MAX_UPLOAD) throw new Error(`${f.name} is larger than 25 MB`)
        docs.push(await uploadFile(key, f))
      }
      if (docs.length) msg.documents = docs.map((d) => ({ url: d.url || mediaUrl(key, d.stored_filename), name: d.display_name, mime: d.mime_type, size: d.size_bytes }))

      const params: Record<string, unknown> = { _session_key: key, _seq: seq }
      let chosenModel = input.model || sessionModels[key] || preferredModel.value
      const known = useConnection().models
      // A remembered model that was since removed would fail the turn; let the server pick instead.
      if (chosenModel && known.length && !known.some((m: { id?: string }) => m.id === chosenModel)) chosenModel = ''
      if (chosenModel) params.model = chosenModel
      if (officialRichRepliesEnabled()) params.richReplies = true
      if (docs.length) params._document_files = docs
      if (input.voice) {
        params._input_medium = 'voice'
        if (input.voice.audioFilename) params._audio_filename = input.voice.audioFilename
        if (input.voice.sttProvider) params._stt_provider = input.voice.sttProvider
      }
      if (imageSources.length) {
        for (let level = 0; ; level++) {
          const urls = await encodeImages(imageSources, level, firstPass)
          params.content = [...(outgoing ? [{ type: 'text', text: outgoing }] : []), ...urls.map((url) => ({ type: 'image_url', image_url: { url } }))]
          msg.images = urls.map((url) => ({ url, name: 'image' }))
          const frame = new TextEncoder().encode(JSON.stringify({ type: 'req', id: 'ui-0000000000-0000', method: 'chat.send', params })).length
          if (frame <= MAX_WS_FRAME - 2048) break
          if (level === IMAGE_LEVELS.length - 1) throw new Error('These images are too large to send together. Try fewer images.')
        }
      } else {
        params.text = outgoing
      }

      st.replying = true
      const res = await rpc<SendResponse>('chat.send', params)
      msg.pending = false
      if (res?.rejected) {
        msg.failed = true
        if (!st.runId) settle(st)
        errorItem(key, { title: 'Message not delivered', detail: res.reason || 'The message was rejected' })
        return 'failed'
      } else if (res?.queued) {
        msg.queued = true
        const i = v.messages.indexOf(msg)
        if (i >= 0) v.queue.push(...v.messages.splice(i, 1))
      } else if (res?.runId) {
        msg.runId = res.runId
        st.runId = res.runId
        watchFailover(res.runId, key, params)
      }
      return 'sent'
    } catch (e) {
      msg.pending = false
      const offline = typeof navigator !== 'undefined' && !navigator.onLine
      const retryable = e instanceof RpcFailure ? e.code === 'DISCONNECTED' || e.code === 'TIMEOUT' : offline
      if (!(resume && retryable)) {
        msg.failed = true
        if (!st.runId) settle(st)
        errorItem(key, { detail: errMsg(e, 'Message failed to send') })
      } else if (!st.runId) settle(st)
      return retryable ? 'retry' : 'failed'
    }
  }

  /** The queued bubble for an outbox prompt, created once per clientId in its session. */
  /** Put every persisted queued prompt back on screen for `key`, before or after connect. */
  function restoreOutbox(key: string) {
    for (const item of useOutbox().items) if (item.sessionKey === key) ensureOutboxMessage(item)
  }

  function ensureOutboxMessage(item: OutboxItem): ChatMessage {
    const v = viewOf(item.sessionKey)
    const existing = findOutboxBubble(v.messages, item.clientId)
    if (existing) return existing
    const bubble = outboxBubble({ ...item, seq: item.seq ?? ++v.lastSeq })
    return pushMsg(v.messages, bubble)
  }

  /** Deliver one queued prompt exactly once; the outbox removes it only after 'sent'. */
  async function deliverOutbox(item: OutboxItem, loadFiles: () => Promise<OutboxFile[]>): Promise<OutboxOutcome> {
    const msg = ensureOutboxMessage(item)
    if (item.agentId) {
      // Best effort: the chat should switch to the chosen persona, but the prompt must still send.
      await moltis.rpc('agents.set_session', { session_key: item.sessionKey, agent_id: item.agentId }).catch(() => {})
    }
    const files: File[] = []
    for (const f of await loadFiles()) {
      if (!f.dataUrl) continue
      try {
        const blob = await (await fetch(f.dataUrl)).blob()
        files.push(new File([blob], f.name, { type: f.type }))
      } catch { /* unreadable attachment: send the text alone */ }
    }
    const outcome = await send({ text: item.text, model: item.model, files, sessionKey: item.sessionKey, resume: msg })
    if (outcome === 'sent') {
      markOutboxSent(msg)
      // Without a seq echo the server appends its own user message: keep exactly one copy.
      const v = viewOf(item.sessionKey)
      if (msg.runId && v.messages.some((m) => m !== msg && m.role === 'user' && m.runId === msg.runId)) {
        const i = v.messages.indexOf(msg)
        if (i >= 0) v.messages.splice(i, 1)
      }
    }
    return outcome === 'queued' ? 'retry' : outcome
  }

  /** Drop a queued prompt and its bubble. */
  function cancelOutbox(clientId: string) {
    useOutbox().cancel(clientId)
    for (const v of Object.values(views)) {
      const i = v.messages.findIndex((m) => m.outboxId === clientId)
      if (i >= 0) v.messages.splice(i, 1)
    }
  }

  /** Record → ordered STT chain → send as a voice message. Returns the transcript. */
  async function sendVoice(blob: Blob, opts: { provider?: string; language?: string } = {}): Promise<string> {
    const key = activeKey.value
    const voice = await fetchVoiceProviders()
    let chain = sttAttempts(voice.stt)
    if (!chain.some((p) => !p.device) && serverSttConfigured.value) {
      chain = [{ id: '', label: serverSttProvider.value || 'Server STT', configured: true, local: sttLocal.value, enabled: true, preferred: true }, ...chain]
    }
    if (opts.provider) {
      const explicit = { id: opts.provider, label: opts.provider, configured: true, local: false, enabled: true, preferred: true }
      chain = [explicit, ...chain.filter((p) => p.id !== opts.provider)]
    }
    if (!chain.some((p) => !p.device)) throw new Error('transcription failed: no server STT provider configured')

    const failover = new VoiceFailover(chain)
    let provider = failover.start()
    let lastError: unknown
    while (provider) {
      if (provider.device) break
      try {
        const { text, filename } = await transcribe(key, blob, { ...(provider.id ? { provider: provider.id } : {}), language: opts.language })
        await send({ text, voice: { audioFilename: filename || undefined, sttProvider: provider.id || opts.provider }, sessionKey: key })
        return text
      } catch (e) {
        lastError = e
        const nextStep = failover.nextProvider(e)
        if (!nextStep) break
        notice(key, `STT fallback: ${nextStep.label}`)
        provider = nextStep
      }
    }
    throw new Error(`transcription failed: ${errMsg(lastError, 'all STT providers failed')}`)
  }

  /**
   * Interrupt the running reply and immediately send this message as the next turn.
   * Moltis has no web-side mid-run injection (its /steer command only exists on channels),
   * so steering here = stop current run, then send with the whole history intact.
   */
  async function steer(input: SendInput): Promise<void> {
    const key = input.sessionKey || activeKey.value
    const st = statusFor(key)
    if (st.replying) {
      await abort(key).catch(() => {})
      const until = Date.now() + 2500
      while (statusFor(key).replying && Date.now() < until) await new Promise((r) => setTimeout(r, 120))
    }
    await send({ ...input, sessionKey: key })
  }

  async function abort(key = activeKey.value) {
    const st = statusFor(key)
    const params: Record<string, unknown> = { sessionKey: key }
    if (st.runId) params.runId = st.runId
    await rpc('chat.abort', params)
    settle(st)
  }

  async function cancelQueued(key = activeKey.value) {
    await rpc('chat.cancel_queued', { sessionKey: key })
    viewOf(key).queue = []
  }

  // clear/compact/context act on the active session only: older servers resolve them from the connection's
  // switched session and may ignore `_session_key`, so never aim them at another session.
  async function clear() {
    const key = activeKey.value
    await rpc('chat.clear', { _session_key: key })
    resetView(key)
  }

  async function compact() {
    const key = activeKey.value
    const pending = notice(key, 'Compacting conversation…')
    try {
      await rpc('chat.compact', { _session_key: key }, 300_000)
      await loadLatest(key, { replace: true })
    } finally {
      dismiss(pending.id)
    }
  }

  // ── default ("entry") chat hygiene ─────────────────────────
  // Toggle lives in Settings → Appearance; localStorage is read at call time so it applies immediately.
  function entryLeanOn() {
    try { return localStorage.getItem(ENTRY_LEAN_KEY) !== 'false' } catch { return true }
  }

  function entryDigestTally() {
    if (entryDigestCount < 0) {
      try { entryDigestCount = Number(localStorage.getItem(ENTRY_DIGEST_COUNT_KEY) ?? 0) || 0 } catch { entryDigestCount = 0 }
    }
    return entryDigestCount
  }

  /** One turn finished on `main`: compact when it is ≥70% full, at most once per 10 minutes. */
  async function compactEntryIfHeavy() {
    if (!entryLeanOn() || entryCompactInFlight) return
    if (Date.now() - entryCompactAt < ENTRY_COMPACT_WINDOW_MS) return
    entryCompactInFlight = true
    try {
      const ctx = await rpc<ChatContext>('chat.context', { _session_key: 'main' })
      const usage = computeContextUsage(ctx)
      if (!usage || usage.percent < ENTRY_COMPACT_PCT) return
      entryCompactAt = Date.now()
      await rpc('chat.compact', { _session_key: 'main' }, 300_000)
      notice('main', 'Compacted Launchpad')
      if (activeKey.value === 'main') scheduleContext()
    } catch { /* best effort: the next final turn retries */ }
    finally { entryCompactInFlight = false }
  }

  /** Every 20 user messages on `main`, distil 5 durable facts into memory via a throwaway session. */
  async function digestEntryIfDue() {
    if (!entryLeanOn() || entryDigestInFlight) return
    if (entryDigestTally() < ENTRY_DIGEST_EVERY) return
    entryDigestInFlight = true
    entryDigestCount = 0
    try { localStorage.setItem(ENTRY_DIGEST_COUNT_KEY, '0') } catch { /* private mode */ }
    const key = 'session:entry-digest'
    try {
      await rpc('sessions.resolve', { key, include_history: false, inherit_agent_from: 'main' })
      await rpc('chat.send_sync', { _session_key: key, text: ENTRY_DIGEST_PROMPT }, 300_000)
    } catch { /* a failed digest must never surface as a chat error */ }
    finally {
      try {
        await rpc('sessions.delete', { key, force: true })
        tombstoneKeys([key])
      } catch { /* best effort: the throwaway session may not exist */ }
      dropCache(key)
      entryDigestInFlight = false
    }
  }

  const retry = (kind: RetryKind) => send({ text: RETRY_PROMPTS[kind] })
  const continueRun = () => send({ text: CONTINUE_PROMPT })

  async function refreshContext() {
    const key = activeKey.value
    const ctx = await rpc<ChatContext>('chat.context', { _session_key: key })
    if (key === activeKey.value) context.value = ctx
    return ctx
  }
  const rawPrompt = () => rpc<Record<string, unknown>>('chat.raw_prompt', { _session_key: activeKey.value }, 120_000)
  const fullContext = () => rpc<Record<string, unknown>>('chat.full_context', { _session_key: activeKey.value }, 120_000)
  const refreshPromptMemory = () => rpc<Record<string, unknown>>('chat.prompt_memory.refresh', { _session_key: activeKey.value })

  function resetView(key: string) {
    const v = viewOf(key)
    Object.assign(v, { messages: [], queue: [], hasMore: false, nextCursor: null, total: 0, lastHistoryIndex: -1, lastSeq: 0, loaded: true, historyLoaded: true, cached: false })
    clearPendingEnds(key)
    scheduleCache(key)
    if (key === activeKey.value) scheduleContext()
  }

  // ── message actions ────────────────────────────────────────
  // One shared, gesture-unlocked player for Read aloud. The click that starts this request is the gesture;
  // the silent pre-roll keeps browsers from blocking the later play() after the TTS round trip.
  const TTS_SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
  let ttsPlayer: HTMLAudioElement | null = null
  let ttsObjectUrl: string | null = null

  function chatTtsPlayer(): HTMLAudioElement {
    if (!document.body) return new Audio()
    if (!ttsPlayer) {
      ttsPlayer = new Audio()
      ttsPlayer.preload = 'auto'
      ttsPlayer.style.display = 'none'
      document.body.append(ttsPlayer)
    }
    return ttsPlayer
  }

  function stopChatAudio() {
    if (!ttsPlayer) return
    ttsPlayer.onended = null
    ttsPlayer.onerror = null
    ttsPlayer.pause()
    ttsPlayer.removeAttribute('src')
    ttsPlayer.load()
    if (ttsObjectUrl) URL.revokeObjectURL(ttsObjectUrl)
    ttsObjectUrl = null
  }

  /** Must be called synchronously from the click handler, before any await. */
  function unlockChatAudio() {
    stopChatAudio()
    const el = chatTtsPlayer()
    el.volume = 0
    el.src = TTS_SILENCE
    void el.play().catch(() => {})
  }

  async function playChatAudioUrl(url: string): Promise<void> {
    const res = await fetch(url, { credentials: 'same-origin' })
    if (!res.ok) throw new Error('Stored audio is unavailable')
    await playChatAudioBlob(await res.blob())
  }

  async function playChatAudioBlob(blob: Blob): Promise<void> {
    stopChatAudio()
    const el = chatTtsPlayer()
    ttsObjectUrl = URL.createObjectURL(blob)
    el.volume = 1
    el.src = ttsObjectUrl
    el.onended = () => stopChatAudio()
    el.onerror = () => stopChatAudio()
    try {
      await el.play()
    } catch (e) {
      stopChatAudio()
      const name = (e as { name?: string } | null)?.name
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw new Error('Audio playback was blocked — tap Read aloud again to allow sound.')
      }
      throw new Error('Could not play the generated voice.')
    }
  }

  async function playChatAudio(b64: string, mime: string): Promise<void> {
    const normalized = b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '=')
    const bytes = Uint8Array.from(atob(normalized), (c) => c.charCodeAt(0))
    await playChatAudioBlob(new Blob([bytes], { type: mime }))
  }

  async function resolveApproval(requestId: string, decision: 'approved' | 'denied') {
    const req = approvals.value.find((a) => a.requestId === requestId)
    const params: Record<string, unknown> = { requestId, decision }
    if (decision === 'approved' && req) params.command = req.command
    await rpc('exec.approval.resolve', params)
    approvals.value = approvals.value.filter((a) => a.requestId !== requestId)
  }

  /** Read a message (prose + GenUI words) or an exact selected excerpt through the voice chain. */
  async function voiceIt(msg: ChatMessage, text?: string) {
    const source = speechTextFromMessage(msg.text, text)
    if (!source) throw new Error('Nothing to read aloud')
    // Same gesture: unlock the shared player before the network round trip.
    unlockChatAudio()
    // A reply that already has spoken audio is faster and uses the successful synthesis it was made with.
    if (!text && msg.audio) {
      try { await playChatAudioUrl(msg.audio); return } catch { /* stored file broken: synthesize below */ }
    }
    await probeVoiceCapabilities()
    const key = activeKey.value
    const voice = await fetchVoiceProviders()
    let chain = ttsAttempts(voice.tts)
    if (!chain.some((p) => !p.device) && serverTtsConfigured.value) {
      chain = [{ id: '', label: serverTtsProvider.value || 'Server voice', configured: true, local: ttsLocal.value, enabled: true, preferred: true }, ...chain]
    }
    const failover = new VoiceFailover(chain)
    let provider = failover.start()
    let lastError: unknown
    let triedServer = false
    while (provider) {
      if (provider.device) break
      triedServer = true
      try {
        const params: Record<string, unknown> = { text: source }
        if (provider.id) params.provider = provider.id
        const res = await rpc<{ audio?: string; mimeType?: string; content_type?: string }>('tts.convert', params, 120_000)
        if (!res?.audio) throw new Error('TTS returned no audio')
        await playChatAudio(res.audio, res.mimeType || res.content_type || 'audio/mpeg')
        return
      } catch (e) {
        lastError = e
        const nextStep = failover.nextProvider(e)
        if (!nextStep) break
        notice(key, `TTS fallback: ${nextStep.label}`)
        provider = nextStep
      }
    }
    if (lastError && !isVoiceRetryable(lastError)) throw lastError
    if (deviceSpeechSupported()) {
      try {
        await speakOnDevice(source)
        // The stored spoken reply (if any) may be broken; on-device is still audible and must be announced.
        if (triedServer) notice(key, 'Server voice failed — used the device voice instead.')
        return
      } catch (deviceError) {
        throw new Error(`Could not read this aloud. ${errMsg(lastError, 'No server voice answered')} · Device voice: ${errMsg(deviceError, 'unavailable')}`)
      }
    }
    throw lastError ?? new Error('Text to speech is not available')
  }

  /** Thumbs up/down (same signal again clears it). Needs `feedbackEnabled` and `msg.runId`. */
  async function rate(msg: ChatMessage, signal: 'positive' | 'negative') {
    if (!msg.runId) throw new Error('This message cannot be rated')
    const next = msg.feedback === signal ? 'clear' : signal
    const res = await rpc<{ ok?: boolean; outcome?: string }>('feedback.submit', { sessionKey: activeKey.value, messageId: msg.runId, signal: next })
    if (!res?.ok) {
      throw new Error(res?.outcome === 'unknown_message' ? 'This message is too old to rate' : res?.outcome === 'disabled' ? 'Feedback collection is turned off' : 'Could not record feedback')
    }
    msg.feedback = next === 'clear' ? null : signal
  }

  /** Rewind to `msg` by forking there (this message kept); stops a running reply first, returns the replacement session key. */
  async function rewindTo(msg: ChatMessage, label?: string): Promise<string> {
    const key = activeKey.value
    const forkPoint = rewindPoint(msg)
    if (forkPoint === null) throw new Error('Rewind needs a completed user or assistant message')
    if (statusFor(key).replying) await abort(key)
    const res = await rpc<{ sessionKey: string }>('sessions.fork', { key, forkPoint, label })
    return res.sessionKey
  }

  /** Model for a session (effective id, may include `@reasoning-*`); remembered as the default for new chats. */
  async function setModel(id: string, key = activeKey.value) {
    const prev = sessionModels[key]
    sessionModels[key] = id
    preferredModel.value = id
    localStorage.setItem(MODEL_KEY, id)
    try {
      await rpc('sessions.patch', { key, model: id })
    } catch (e) {
      if (sessionModels[key] === id) {
        if (prev === undefined) delete sessionModels[key]
        else sessionModels[key] = prev
      }
      throw e
    }
  }

  // ── slash commands ─────────────────────────────────────────
  async function runSlash(name: string, args: string): Promise<void> {
    const key = activeKey.value
    const v = viewOf(key)
    try {
      switch (name) {
        case 'clear': return await clear()
        case 'compact': return await compact()
        case 'new': await newSession(); return
        case 'reset': {
          await rpc('sessions.reset', { key })
          resetView(key)
          return
        }
        case 'context': {
          const ctx = await refreshContext()
          notice(key, '', { title: 'Context', context: ctx })
          return
        }
        case 'btw': {
          if (!args) throw new Error('Usage: /btw <question>')
          // Side questions belong in the Canvas panel, not the transcript.
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('moltis:btw', { detail: { question: args, sessionKey: key } }))
          return
        }
        case 'fast': {
          const res = await rpc<{ text?: string } | string>('chat.send_sync', { text: `/fast ${args}`.trim(), _session_key: key }, 120_000)
          notice(key, (typeof res === 'string' ? res : res?.text) || 'Done', { title: 'Fast mode' })
          return
        }
        case 'mode': return await slashMode(key, args)
        case 'insights': {
          const days = Number.parseInt(args, 10) || 30
          const d = await api<{ days: number; completions: number; input_tokens: number; output_tokens: number; total_tokens: number; errors: number; tool_executions: number; by_provider?: Record<string, { input_tokens: number; output_tokens: number; completions: number }> }>(`/api/metrics/insights?days=${days}`)
          const rows = [`**Last ${d.days} days**`, '', '| | |', '|---|---|', `| Replies | ${d.completions} |`, `| Tokens | ${d.total_tokens} (${d.input_tokens} in / ${d.output_tokens} out) |`, `| Tool runs | ${d.tool_executions} |`, `| Errors | ${d.errors} |`]
          for (const [prov, s] of Object.entries(d.by_provider ?? {})) rows.push(`| ${prov} | ${s.completions} replies, ${s.input_tokens + s.output_tokens} tokens |`)
          notice(key, rows.join('\n'), { title: 'Insights' })
          return
        }
        case 'split': {
          const res = await rpc<{ sessionKey?: string; key?: string }>('sessions.fork', { key, label: args || undefined })
          const newKey = res.sessionKey ?? res.key
          if (!newKey) throw new Error('no session key returned')
          notice(key, 'Split into a new chat. Find it in your conversations.')
          return
        }
        case 'sh': {
          v.commandMode = !['off', 'exit'].includes(args.toLowerCase())
          notice(key, v.commandMode ? 'Shell mode on: messages run as commands. Type `/sh off` to leave.' : 'Shell mode off.', { title: 'Shell' })
          return
        }
        case 'rollback':
          notice(key, 'File checkpoints can be restored with `/rollback` from a channel (Telegram, Discord…) or the CLI.')
          return
        default:
          throw new Error(`Unknown command: /${name}`)
      }
    } catch (e) {
      errorItem(key, { detail: errMsg(e) })
    }
  }

  async function slashMode(key: string, args: string) {
    const res = await rpc<{ modes?: { id: string; name?: string; description?: string }[] }>('modes.list', {})
    const modes = res?.modes ?? []
    if (!args) {
      notice(key, modes.length ? modes.map((m, i) => `${i + 1}. **${m.name || m.id}**${m.description ? ` — ${m.description}` : ''}`).join('\n') : 'No modes are configured.', { title: 'Modes' })
      return
    }
    const a = args.toLowerCase()
    if (['none', 'off', 'clear', 'default', 'reset'].includes(a)) {
      await rpc('modes.set_session', { session_key: key, mode_id: null })
      notice(key, 'Mode cleared.', { title: 'Mode' })
      return
    }
    const n = Number.parseInt(a, 10)
    const m = String(n) === a ? modes[n - 1] : modes.find((x) => x.id.toLowerCase() === a || x.name?.toLowerCase() === a)
    if (!m) throw new Error(`Unknown mode: ${args}`)
    await rpc('modes.set_session', { session_key: key, mode_id: m.id })
    notice(key, `Mode: **${m.name || m.id}**`, { title: 'Mode' })
  }

  // ── streaming reducer ──────────────────────────────────────
  /** Safety net: if a cron routine finished without landing its report in the origin chat, forward it. */
  async function deliverRoutineReport(cronKey: string, report: string, startedAt: number) {
    const origin = getRoutineOrigin(cronKey)?.originSessionKey
    if (!origin || !canDeliverToOrigin(origin)) return
    const guard = `${cronKey}\n${startedAt}`
    if (routineForwarding.has(guard)) return
    routineForwarding.add(guard)
    try {
      // Give a sessions_send call from the final tool step time to persist before deciding it is missing.
      const { promise, resolve } = Promise.withResolvers<void>()
      setTimeout(resolve, 2500)
      await promise
      const page = await fetchHistory(origin, { limit: 20 })
      const flatReport = report.replace(/\s+/g, ' ').trim()
      const snippet = flatReport.slice(0, 80)
      const delivered = page.history.some((h) => {
        const raw = typeof h.content === 'string' ? h.content : JSON.stringify(h.content ?? '')
        const flat = raw.replace(/\s+/g, ' ')
        return flat.includes(ROUTINE_REPORT_PREFIX.trim()) || (snippet.length >= 20 && flat.includes(snippet))
      })
      if (delivered) return
      await rpc('chat.send', { text: `${ROUTINE_REPORT_PREFIX}${report}`, _session_key: origin })
    } catch {
      // Best-effort: the routine chat still holds the report and the Launchpad card links to it.
    } finally {
      routineForwarding.delete(guard)
    }
  }

  function onChat(p: ChatPayload) {
    const key = p.sessionKey || activeKey.value
    const st = statusFor(key)
    const v = views[key]
    const runId = p.runId
    if (isRoutineSessionKey(key) && !routineRunStarts.has(key)
      && (p.state === 'user_message' || p.state === 'thinking' || p.state === 'delta')) {
      routineRunStarts.set(key, Date.now())
    }
    switch (p.state) {
      case 'thinking':
        Object.assign(st, { replying: true, thinking: true, thinkingText: '', retry: null })
        if (runId) st.runId = runId
        return
      case 'thinking_text': {
        st.replying = true
        if (runId) st.runId = runId
        const stream = v && streamOf(v, runId)
        if (stream) stream.reasoning = p.text || ''
        else Object.assign(st, { thinking: true, thinkingText: p.text || '' })
        return
      }
      case 'thinking_done':
        return
      case 'voice_pending':
        st.voicePending = true
        return
      case 'delta': {
        if (runId) st.runId = runId
        st.replying = true
        if (!p.text || !v) return
        let msg = streamOf(v, runId)
        if (!msg) {
          if (!p.text.trim()) return
          msg = pushMsg(v.messages, { id: localId(), role: 'assistant', text: '', createdAt: Date.now(), runId, streaming: true })
          if (st.thinkingText) msg.reasoning = st.thinkingText
        }
        msg.text += p.text
        st.thinking = false
        st.thinkingText = ''
        st.retry = null
        return
      }
      case 'tool_call_start': {
        if (runId) st.runId = runId
        Object.assign(st, { replying: true, thinking: false })
        if (!v || !p.toolCallId) return
        const leftover = closeStream(v, runId)
        if (v.messages.some((m) => m.role === 'tool' && m.tool?.id === p.toolCallId && m.runId === runId)) return
        const reasoning = st.thinkingText || leftover
        st.thinkingText = ''
        const msg = pushMsg(v.messages, makeToolMessage(
          { id: p.toolCallId, name: p.toolName || 'tool', args: p.arguments, status: 'running', executionMode: p.executionMode, reasoning },
          key, { runId, streaming: true },
        ))
        const endKey = `${key}\n${runId}\n${p.toolCallId}`
        const end = pendingToolEnds.get(endKey)
        if (end) {
          pendingToolEnds.delete(endKey)
          applyToolEnd(msg, end, key)
        }
        return
      }
      case 'tool_call_end': {
        if (runId) st.runId = runId
        if (!v || !p.toolCallId) return
        const msg = v.messages.findLast((m) => m.role === 'tool' && m.tool?.id === p.toolCallId && (!runId || m.runId === runId))
        if (msg) applyToolEnd(msg, p, key)
        else pendingToolEnds.set(`${key}\n${runId}\n${p.toolCallId}`, p)
        return
      }
      case 'final': return onFinal(key, st, v, p)
      case 'error': {
        if (attemptFailover(runId, p, key, st, v)) return
        clearPendingEnds(key)
        settle(st)
        if (!v) return
        closeStream(v, runId)
        finishRunningTools(v, runId, 'error')
        errorItem(key, errorInfo(p.error, p.message), runId)
        return
      }
      case 'aborted': return onAborted(key, st, v, p)
      case 'retrying': {
        if (runId) st.runId = runId
        const err = typeof p.error === 'object' ? p.error : undefined
        const inMs = Number(p.retryAfterMs ?? err?.retryAfterMs ?? 0) || 0
        Object.assign(st, { replying: true, thinking: true, retry: { at: Date.now(), inMs, rateLimited: err?.type === 'rate_limit_exceeded' } })
        return
      }
      case 'notice':
        if (v) notice(key, p.message || '', p.title ? { title: p.title } : {})
        if (String(p.title).toLowerCase() === 'sandbox' && key === activeKey.value) scheduleContext()
        return
      case 'auto_compact':
      case 'compact':
        return onCompact(key, p)
      case 'queue_cleared':
        if (v) v.queue = []
        return
      case 'session_cleared':
        st.runId = null
        if (v) resetView(key)
        return
      case 'channel_user': {
        st.routine = false
        if (key !== activeKey.value) st.unread = true
        if (!v) return
        const audio = p.channel?.audio_filename
        v.messages.push({ id: localId(), role: 'user', text: stripChannelPrefix(p.text || ''), createdAt: Date.now(), channel: p.channel, ...(audio ? { audio: mediaUrl(key, audio) } : {}) })
        return
      }
      case 'user_message': return onUserMessage(key, st, v, p)
      case 'rejected':
        if (!st.runId) settle(st)
        if (v) errorItem(key, { title: 'Message not delivered', detail: p.reason || 'The message was rejected' })
        return
      default:
        // 'queued' is handled from the chat.send response; 'iteration' and 'sub_agent_*' are covered by tool cards.
    }
  }

  function applyToolEnd(msg: ChatMessage, p: ChatPayload, key: string) {
    if (!msg.tool) return
    msg.tool.status = p.rejected ? 'rejected' : p.success ? 'ok' : 'error'
    msg.tool.result = p.result ?? null
    msg.tool.error = errorText(p.error)
    Object.assign(msg, toolAttachments(p.result, key))
    msg.streaming = false
  }

  function onFinal(key: string, st: SessionStatus, v: SessionView | undefined, p: ChatPayload) {
    if (p.runId) failovers.delete(p.runId)
    clearPendingEnds(key)
    settle(st)
    scheduleCache(key)
    if (key === 'main') {
      void compactEntryIfHeavy()
      void digestEntryIfDue()
    }
    st.routine = isRoutineSessionKey(key) || (st.routine && isRoutineOriginSessionKey(key))
    if (key !== activeKey.value) st.unread = true
    else scheduleContext()
    if (isRoutineSessionKey(key)) {
      const report = (p.text || '').trim()
      const startedAt = routineRunStarts.get(key) ?? Date.now()
      routineRunStarts.delete(key)
      if (report) void deliverRoutineReport(key, report, startedAt)
    }
    if (!v) return
    finishRunningTools(v, p.runId, 'ok')
    if (p.messageIndex !== undefined && p.messageIndex <= v.lastHistoryIndex) {
      closeStream(v, p.runId)
      return
    }
    if (p.messageIndex !== undefined) v.lastHistoryIndex = p.messageIndex
    const text = p.text || ''
    let msg = streamOf(v, p.runId)
    if (!(text.trim() || p.reasoning?.trim() || p.audio)) {
      closeStream(v, p.runId)
      return
    }
    msg ??= pushMsg(v.messages, { id: localId(), role: 'assistant', text: '', createdAt: Date.now(), runId: p.runId })
    msg.text = text
    const shownOnTool = p.reasoning && v.messages.some((m) => m.role === 'tool' && m.runId === p.runId && m.reasoning?.trim() === p.reasoning?.trim())
    if (p.reasoning && !shownOnTool) msg.reasoning = p.reasoning
    else if (shownOnTool) delete msg.reasoning
    Object.assign(msg, {
      streaming: false,
      runId: p.runId,
      historyIndex: p.messageIndex,
      model: p.model,
      provider: p.provider,
      replyMedium: p.replyMedium,
      usage: { input: p.inputTokens ?? 0, output: p.outputTokens ?? 0, cacheRead: p.cacheReadTokens ?? 0, cacheWrite: p.cacheWriteTokens ?? 0, durationMs: p.durationMs ?? 0 },
    })
    if (p.audio) msg.audio = mediaUrl(p.sessionKey || key, baseName(p.audio))
    // "Auto read replies": speak each final answer with the best engine (server or device).
    if (key === activeKey.value && autoRead.value && msg.text.trim() && !msg.audio) {
      speak(msg.text).catch(() => {})
    }
  }

  function onAborted(key: string, st: SessionStatus, v: SessionView | undefined, p: ChatPayload) {
    if (p.runId) failovers.delete(p.runId)
    clearPendingEnds(key)
    settle(st)
    scheduleCache(key)
    if (!v) return
    finishRunningTools(v, p.runId, 'error', 'Stopped')
    const partial = p.partialMessage
    let msg = streamOf(v, p.runId)
    if (partial && (partial.content?.trim() || partial.reasoning?.trim())) {
      msg ??= pushMsg(v.messages, { id: localId(), role: 'assistant', text: '', createdAt: partial.created_at ?? Date.now(), runId: p.runId })
      msg.text = partial.content || msg.text
      if (partial.reasoning) msg.reasoning = partial.reasoning
      Object.assign(msg, { streaming: false, aborted: true, model: partial.model, provider: partial.provider, historyIndex: p.messageIndex })
      if (p.messageIndex !== undefined && p.messageIndex > v.lastHistoryIndex) v.lastHistoryIndex = p.messageIndex
    } else if (msg) {
      msg.aborted = true
      closeStream(v, p.runId)
    }
  }

  function onCompact(key: string, p: ChatPayload) {
    const v = views[key]
    if (!v) return
    const dropStatus = () => {
      const id = compactingNotice.get(key)
      compactingNotice.delete(key)
      if (id) dismiss(id)
    }
    if (p.state === 'auto_compact' && p.phase === 'start') {
      compactingNotice.set(key, notice(key, 'Compacting conversation (it got long)…').id)
      return
    }
    if (p.phase === 'error') {
      dropStatus()
      if (p.state === 'auto_compact') errorItem(key, { title: 'Auto-compact failed', detail: errorText(p.error) || 'unknown error' })
      return
    }
    if (p.phase !== 'done') return
    dropStatus()
    // Auto-compact broadcasts both `compact done` and `auto_compact done`: render one card.
    const now = Date.now()
    if (now - (lastCompactAt.get(key) ?? 0) < COMPACT_DEBOUNCE_MS) return
    lastCompactAt.set(key, now)
    const pick = (k: string) => (typeof p[k] === 'number' ? (p[k] as number) : undefined)
    const info: CompactInfo = {
      mode: p.mode,
      messageCount: pick('messageCount'),
      totalTokens: pick('totalTokens'),
      estimatedNextInputTokens: pick('estimatedNextInputTokens'),
      contextWindow: pick('contextWindow'),
      compactionTotalTokens: pick('compactionTotalTokens'),
      settingsHint: typeof p.settingsHint === 'string' ? p.settingsHint : undefined,
    }
    notice(key, '', { title: 'Conversation compacted', compact: info })
    if (key === activeKey.value) scheduleContext()
  }

  function onUserMessage(key: string, st: SessionStatus, v: SessionView | undefined, p: ChatPayload) {
    scheduleCache(key)
    if (key === 'main') {
      entryDigestCount = entryDigestTally() + 1
      try { localStorage.setItem(ENTRY_DIGEST_COUNT_KEY, String(entryDigestCount)) } catch { /* private mode */ }
    }
    const seq = p.seq
    // Routine deliveries from sessions_send arrive without a client seq; cron sessions are always routine.
    const incomingRoutine = isRoutineActivity(key, seq === undefined || seq === null)
    if (seq !== undefined && seq !== null) st.routine = false
    if (!v) {
      if (key !== activeKey.value) st.unread = true
      st.routine = incomingRoutine
      return
    }
    if (seq !== undefined && seq !== null) {
      // A queued message (or, in "collect" mode, all queued up to it) is now being answered.
      const qi = v.queue.findIndex((m) => m.seq === seq)
      if (qi >= 0) {
        const started = v.queue.splice(0, qi + 1)
        for (const m of started) Object.assign(m, { queued: false, pending: false })
        started[started.length - 1]!.runId = p.runId
        v.messages.push(...started)
        return
      }
      const mine = v.messages.findLast((m) => m.role === 'user' && m.seq === seq && !m.runId && !m.failed)
      if (mine) {
        Object.assign(mine, { pending: false, runId: p.runId })
        return
      }
    }
    if (p.runId && v.messages.some((m) => m.role === 'user' && m.runId === p.runId)) return
    const text = p.text || ''
    const routinePrompt = detectRoutinePrompt(text, key)
    v.messages.push({ id: localId(), role: 'user', text, createdAt: Date.now(), seq, runId: p.runId, ...(routinePrompt ? { routinePrompt } : {}) })
    if (seq !== undefined && seq > v.lastSeq) v.lastSeq = seq
    st.routine = incomingRoutine
    if (key !== activeKey.value) st.unread = true
  }

  // ── non-chat events ────────────────────────────────────────
  function addApproval(requestId: string, command: string, sessionKey: string | null) {
    if (approvals.value.some((a) => a.requestId === requestId)) return
    const now = Date.now()
    approvals.value = [...approvals.value, { requestId, command, sessionKey, receivedAt: now, expiresAt: now + APPROVAL_TIMEOUT_MS }]
    setTimeout(() => { approvals.value = approvals.value.filter((a) => a.requestId !== requestId) }, APPROVAL_TIMEOUT_MS)
  }

  async function syncApprovals() {
    const res = await rpc<{ requests?: { id: string; command: string; sessionKey?: string | null }[] }>('exec.approval.request', {}).catch(() => null)
    for (const r of res?.requests ?? []) addApproval(r.id, r.command, r.sessionKey ?? null)
  }

  function answerLocation(p: { requestId?: string; precision?: string }) {
    const requestId = p.requestId
    if (!requestId) return
    const reply = (body: Record<string, unknown>) => { rpc('location.result', { requestId, ...body }).catch(() => {}) }
    if (!navigator.geolocation) return reply({ error: { code: 0, message: 'Geolocation not supported' } })
    const coarse = p.precision === 'coarse'
    navigator.geolocation.getCurrentPosition(
      (pos) => reply({ location: { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy } }),
      (err) => reply({ error: { code: err.code, message: err.message } }),
      coarse ? { enableHighAccuracy: false, timeout: 10_000, maximumAge: 1_800_000 } : { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    )
  }

  on<ChatPayload>('chat', onChat)
  on<{ requestId: string; command: string; sessionKey?: string | null }>('exec.approval.requested', (p) => addApproval(p.requestId, p.command, p.sessionKey ?? null))
  on<{ requestId?: string }>('exec.approval.resolved', (p) => { approvals.value = approvals.value.filter((a) => a.requestId !== p.requestId) })
  on<{ message?: string }>('error', (p) => { if (views[activeKey.value]) errorItem(activeKey.value, { detail: p.message || 'Unknown error' }) })
  on<{ requestId?: string; precision?: string }>('location.request', answerLocation)

  let connectedBefore = false
  onReady(() => {
    rpc<{ enabled?: boolean; instrumentation_active?: boolean }>('feedback.status', {})
      .then((s) => { feedbackEnabled.value = !!(s?.enabled && s.instrumentation_active) })
      .catch(() => {})
    if (!originsSynced) {
      originsSynced = true
      rpc('cron.list', {})
        .then((res) => {
          syncRoutineOriginsFromJobs(asArray(res, 'jobs'))
          for (const [key, view] of Object.entries(views)) view.messages = rederiveRoutinePrompts(view.messages, key)
        })
        .catch(() => { originsSynced = false })
    }
    syncApprovals()
    if (!connectedBefore) {
      connectedBefore = true
      return
    }
    // Reconnected: anything may have happened while offline. Re-sync the open conversation, reload others lazily.
    for (const k of Object.keys(views)) if (k !== activeKey.value) stale.add(k)
    for (const [k, s] of Object.entries(statuses)) if (k !== activeKey.value) settle(s)
    if (views[activeKey.value]) {
      stale.add(activeKey.value)
      open(activeKey.value)
    }
  })

  return {
    activeKey, views, statuses, approvals, activeApprovals, context, contextUsage, feedbackEnabled,
    view, messages, queue, status, replying, anyReplying, model,
    statusOf, open, newSession, loadOlder, reload, send, steer, sendVoice, abort, cancelQueued, clear, compact, retry,
    continueRun, resolveApproval, voiceIt, rate, rewindTo, setModel, runSlash, refreshContext, rawPrompt,
    fullContext, refreshPromptMemory, dismiss, dropCache, prefetch, chatCacheKeys,
    deliverOutbox, cancelOutbox,
  }
})
