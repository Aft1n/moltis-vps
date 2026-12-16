// Sessions: list/search/mutate/fork/share plus the pure helpers the sidebar and chat page share.
// Contract: docs/API-MAP.md ("Sessions"). Shared composable: one fetch/one listener set for the whole app.
import { computed, ref, shallowRef, type ComputedRef, type Ref, type ShallowRef } from 'vue'
import { loadSync, saveSync } from '~/core/persist'
import { api } from '~/core/api'
import { asArray, createSharedComposable, errMsg, uuid } from '~/api/shared'
import { useMoltis } from '~/composables/useMoltis'
import { useChatStore } from '~/stores/chat'
import { useOutbox } from '~/stores/outbox'
import { evictMediaCache, isSessionMediaUrl } from '~/utils/sessionMedia'
import { filterTombstoned, isTombstoned, mergeSessionEntries, readTombstones, tombstoneKeys } from '~/utils/sessionTombstones'
import { applyLocalPins, bumpSessionActivity, callOrganize, readLocalPins, sortSessions, writeLocalPins, type OrganizeCache, type OrganizeFields } from '~/utils/sessionOrganize'
import { messageProse } from '~/utils/genui'

export interface SessionEntry {
  key: string
  id: string
  label: string | null
  preview: string | null
  model: string | null
  messageCount: number
  lastSeenMessageCount: number
  createdAt: number
  updatedAt: number
  version: number
  archived: boolean
  agentId: string | null
  agent_id: string | null
  projectId: string | null
  /** v2 pin flag; v1 entries omit it. */
  pinned?: boolean
  modeId: string | null
  mode_id: string | null
  node_id: string | null
  mcpDisabled: boolean
  sandbox_enabled: boolean | null
  sandbox_image: string | null
  worktree_branch: string | null
  parentSessionKey: string | null
  forkPoint: number | null
  channelBinding: string | null
  activeChannel: boolean
  externalAgentKind: string | null
  replying: boolean
  /** Server-reported unread flag (the chat store overrides it while the app is open). */
  unread?: boolean
}

export type SessionKind = 'main' | 'chat' | 'channel' | 'cron'

export interface SessionItem extends SessionEntry {
  replying: boolean
  unread: boolean
  routine: boolean
  title: string
  kind: SessionKind
}

export interface SearchHit {
  sessionKey: string
  snippet: string
  role?: string
  messageIndex?: number
  label?: string | null
  archived?: boolean
  key?: string
  preview?: string | null
  pinned?: boolean
  projectId?: string | null
}

export interface SessionShare {
  id: string
  url: string
  visibility: 'public' | 'private'
  accessKey?: string
  createdAt?: number
  [k: string]: unknown
}

export interface ChannelBinding {
  channel_type?: string
  account_id?: string
  chat_id?: string
  thread_id?: string
  [k: string]: unknown
}

interface SessionsPage {
  sessions: SessionEntry[]
  hasMore?: boolean
  nextCursor?: string | null
  total?: number
}

// ── Pure helpers ────────────────────────────────────────────────────────────

export const sessionKind = (key: string): SessionKind => {
  if (key === 'main') return 'main'
  if (key.startsWith('cron:')) return 'cron'
  if (key.startsWith('session:') || key.startsWith('web:')) return 'chat'
  return 'channel'
}

/** Channel type prefix of a channel-bound key ("telegram:acct:chat" -> "telegram"). */
export function channelOfKey(key: string): string | null {
  if (sessionKind(key) !== 'channel') return null
  return key.split(':')[0] || null
}

export function channelBindingOf(entry: SessionEntry | null | undefined): ChannelBinding | null {
  if (!entry?.channelBinding) return null
  try {
    const parsed: unknown = JSON.parse(entry.channelBinding)
    return parsed && typeof parsed === 'object' ? (parsed as ChannelBinding) : null
  } catch {
    return null
  }
}

export const canUnbindChannel = (entry: SessionEntry | null | undefined) => !!channelBindingOf(entry)
export const canRename = (key: string) => !key.startsWith('cron:')
export const canArchive = (entry: SessionEntry) => sessionKind(entry.key) !== 'main'
export const canDelete = (entry: SessionEntry) => sessionKind(entry.key) !== 'main'

/** Human title: explicit label, else the first user line from the preview, else a kind-ish fallback. */
export function sessionTitle(entry: SessionEntry): string {
  const label = entry.label?.trim()
  if (label) return label
  const preview = messageProse(entry.preview || '').replace(/\s+/g, ' ').trim()
  if (preview) return preview.length > 48 ? `${preview.slice(0, 47)}…` : preview
  const kind = sessionKind(entry.key)
  if (kind === 'main') return 'New chat'
  const ch = channelOfKey(entry.key)
  if (ch) return `${ch[0]?.toUpperCase() ?? ''}${ch.slice(1)} chat`
  return 'Chat'
}

export function groupByDate(items: SessionItem[], now = Date.now()): { label: string; items: SessionItem[] }[] {
  const day = 86_400_000
  const buckets: { label: string; test: (t: number) => boolean }[] = [
    { label: 'Today', test: (t) => now - t < day },
    { label: 'Yesterday', test: (t) => now - t < 2 * day },
    { label: 'Previous 7 days', test: (t) => now - t < 7 * day },
    { label: 'Previous 30 days', test: (t) => now - t < 30 * day },
  ]
  const out: { label: string; items: SessionItem[] }[] = []
  const seen = new Set<string>()
  for (const b of buckets) {
    const list = items.filter((s) => !seen.has(s.key) && b.test(s.updatedAt || s.createdAt))
    if (list.length) {
      for (const s of list) seen.add(s.key)
      out.push({ label: b.label, items: list })
    }
  }
  const rest = items.filter((s) => !seen.has(s.key))
  if (rest.length) out.push({ label: 'Older', items: rest })
  return out
}

/** Depth-first fork tree: indent each session under its parent (orphans first). */
export function buildForkTree(items: SessionItem[]): { item: SessionItem; depth: number }[] {
  const byParent = new Map<string, SessionItem[]>()
  const keys = new Set(items.map((s) => s.key))
  for (const s of items) {
    const parent = s.parentSessionKey && keys.has(s.parentSessionKey) ? s.parentSessionKey : ''
    const list = byParent.get(parent) ?? []
    list.push(s)
    byParent.set(parent, list)
  }
  const out: { item: SessionItem; depth: number }[] = []
  const walk = (parent: string, depth: number) => {
    for (const item of byParent.get(parent) ?? []) {
      out.push({ item, depth })
      walk(item.key, depth + 1)
    }
  }
  walk('', 0)
  return out
}

// ── Shared composable ──────────────────────────────────────────────────────

interface SessionsState {
  entries: ShallowRef<SessionEntry[]>
  sessions: ComputedRef<SessionItem[]>
  loading: Ref<boolean>
  error: Ref<string | null>
  /** Cache is on screen and a background refresh has not landed yet. */
  stale: Ref<boolean>
  hasMore: Ref<boolean>
  total: Ref<number>
  refresh: (opts?: { includeArchived?: boolean; silent?: boolean }) => Promise<void>
  loadMore: () => Promise<void>
  get: (key: string) => SessionEntry | undefined
  search: (query: string, opts?: { includeArchived?: boolean; limit?: number }) => Promise<SearchHit[]>
  rename: (key: string, label: string) => Promise<void>
  organizeSession: (key: string, fields: OrganizeFields) => Promise<void>
  archive: (key: string, archived?: boolean) => Promise<void>
  patch: (key: string, fields: Record<string, unknown>) => Promise<void>
  generateTitle: (key: string) => Promise<string>
  remove: (key: string, opts?: { force?: boolean }) => Promise<void>
  reset: (key: string) => Promise<void>
  fork: (key: string, opts?: { forkPoint?: number; label?: string }) => Promise<string>
  branches: (key: string) => Promise<{ key: string; label?: string | null; forkPoint?: number | null; messageCount?: number; createdAt?: number }[]>
  share: (key: string, visibility?: 'public' | 'private') => Promise<SessionShare>
  listShares: (key: string) => Promise<SessionShare[]>
  revokeShare: (id: string) => Promise<void>
  clearAll: () => Promise<number>
  unbindChannel: (key: string) => Promise<void>
  purgeEmpty: (opts?: { include?: string }) => Promise<void>
  exportMarkdown: (key: string, title?: string) => Promise<string>
}

const SESSIONS_CACHE = 'sessions'

export const useSessions = createSharedComposable((): SessionsState => {
  const chat = useChatStore()
  const outbox = useOutbox()

  /**
   * Drop every browser copy of a deleted session. The server has already removed its history
   * and media directory; this removes what the client kept: IDB chat cache + key index, queued
   * outbox items with their file blobs, and service-worker media responses. Best-effort only —
   * a failure here must never make the delete itself fail.
   */
  async function purgeSessionLocals(key: string) {
    chat.dropCache(key)
    await outbox.purgeSession(key).catch(() => {})
    await evictMediaCache((url) => isSessionMediaUrl(url, key)).catch(() => {})
  }
  const { rpc, on, onReady } = useMoltis()
  const localPins = ref<string[]>(readLocalPins())
  const organizeCache: OrganizeCache = { unsupported: false }
  function setLocalPin(key: string, pinned: boolean) {
    const next = new Set(localPins.value)
    if (pinned) next.add(key)
    else next.delete(key)
    localPins.value = [...next]
    writeLocalPins(localPins.value)
    entries.value = entries.value.map((e) => (e.key === key ? { ...e, pinned } : e))
    persistEntries()
  }
  const cachedEntries = loadSync<SessionEntry[]>(SESSIONS_CACHE)
  const entries = shallowRef<SessionEntry[]>(filterTombstoned(cachedEntries ?? [], readTombstones()))
  if (cachedEntries && entries.value.length !== cachedEntries.length) saveSync(SESSIONS_CACHE, entries.value)
  const loading = ref(false)
  const error = ref<string | null>(null)
  const stale = ref(entries.value.length > 0)
  const hasMore = ref(false)
  const total = ref(entries.value.length)
  const cursor = ref<string | null>(null)
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastPurgeAt = 0
  let purging = false

  const sessions = computed<SessionItem[]>(() => {
    const items = applyLocalPins(entries.value, localPins.value).map((e): SessionItem => ({
      ...e,
      preview: e.preview ? messageProse(e.preview).replace(/\s+/g, ' ').trim() : e.preview,
      replying: chat.statusOf(e.key)?.replying ?? e.replying ?? false,
      unread: (chat.statusOf(e.key)?.unread === true) || e.unread === true,
      routine: chat.statusOf(e.key)?.routine === true || (e.unread === true && sessionKind(e.key) === 'cron'),
      title: sessionTitle(e),
      kind: sessionKind(e.key),
    }))
    // v1 server order is overridden here; v2 already sends pinned first, then main, then recent.
    return sortSessions(items)
  })

  function persistEntries() {
    const tombstones = readTombstones()
    const live = filterTombstoned(entries.value, tombstones)
    if (live.length !== entries.value.length) entries.value = live
    saveSync(SESSIONS_CACHE, live)
  }

  function bumpLocal(key: string) {
    const tombstones = readTombstones()
    if (isTombstoned(key, tombstones)) return
    const next = bumpSessionActivity(entries.value, key, Date.now(), tombstones)
    if (next === entries.value) return
    entries.value = next
    persistEntries()
  }

  async function refresh(opts: { includeArchived?: boolean; silent?: boolean; purge?: boolean } = {}) {
    if (!opts.silent) loading.value = true
    try {
      // Always include archived: the cached merge needs the server's archived flags to hide rows correctly.
      const page = await api<SessionsPage>('/api/sessions?limit=200&includeArchived=true')
      const tombstones = readTombstones()
      const keep = new Set<string>([
        chat.activeKey,
        ...outbox.items.map((i) => i.sessionKey),
      ])
      const authoritative = page.hasMore !== true
      const prev = entries.value
      const merged = mergeSessionEntries({
        cached: prev,
        server: asArray<SessionEntry>(page, 'sessions'),
        tombstones,
        keep,
        authoritative,
      })
      if (authoritative) {
        const present = new Set(merged.map((e) => e.key))
        const dropped = prev
          .filter((e) => e.key !== 'main' && !tombstones[e.key] && !keep.has(e.key) && !present.has(e.key))
          .map((e) => e.key)
        if (dropped.length) {
          tombstoneKeys(dropped)
          for (const key of dropped) void purgeSessionLocals(key)
        }
      }
      entries.value = merged
      hasMore.value = page.hasMore ?? false
      cursor.value = page.nextCursor ?? null
      total.value = entries.value.length
      error.value = null
      stale.value = false
      persistEntries()
      void chat.prefetch(entries.value.map((e) => e.key))
      if (opts.purge !== false) void purgeEmpty()
    } catch (e) {
      // Keep the cached list on screen: a stale list is better than an error page.
      if (entries.value.length) {
        stale.value = true
        error.value = null
      } else {
        error.value = errMsg(e, "Couldn't load chats")
      }
    } finally {
      loading.value = false
    }
  }

  async function loadMore() {
    if (!hasMore.value || !cursor.value) return
    try {
      const page = await api<SessionsPage>(`/api/sessions?limit=200&cursor=${encodeURIComponent(cursor.value)}`)
      entries.value = mergeSessionEntries({
        cached: entries.value,
        server: asArray<SessionEntry>(page, 'sessions'),
        tombstones: readTombstones(),
        authoritative: false,
      })
      hasMore.value = page.hasMore ?? false
      cursor.value = page.nextCursor ?? null
      persistEntries()
    } catch (e) {
      if (!entries.value.length) error.value = errMsg(e, "Couldn't load more chats")
    }
  }

  const get = (key: string) => entries.value.find((e) => e.key === key)

  /**
   * Empty non-default sessions are disposable: delete them after they are abandoned.
   * Throttled to one pass a minute, at most 10 deletes, and never the chat on screen or `main`.
   */
  async function purgeEmpty(opts: { include?: string } = {}) {
    if (purging || Date.now() - lastPurgeAt < 60_000) return
    lastPurgeAt = Date.now()
    const victims = entries.value
      .filter((e) =>
        e.key !== 'main' &&
        !e.archived &&
        (e.messageCount ?? 0) === 0 &&
        !e.replying &&
        !chat.statusOf(e.key)?.replying &&
        !e.channelBinding &&
        (e.key !== chat.activeKey || e.key === opts.include),
      )
      .slice(0, 10)
    if (!victims.length) return
    purging = true
    const removed: string[] = []
    try {
      for (const e of victims) {
        try {
          await rpc('sessions.delete', { key: e.key, force: false })
          removed.push(e.key)
        } catch (err) {
          // A 404 means it is already gone; anything else keeps it in the list.
          if (/404|not found|no such session/i.test(errMsg(err))) removed.push(e.key)
        }
      }
    } finally { purging = false }
    if (!removed.length) return
    tombstoneKeys(removed)
    entries.value = entries.value.filter((e) => !removed.includes(e.key))
    persistEntries()
    for (const key of removed) await purgeSessionLocals(key)
    await refresh({ silent: true, purge: false })
  }

  async function patch(key: string, fields: Record<string, unknown>) {
    await rpc('sessions.patch', { key, ...fields })
    await refresh({ silent: true })
  }

  /**
   * Pin/unpin or move a chat. Uses v2 `sessions.organize`, falls back to `sessions.patch`
   * once when the server lacks it, and keeps pins locally when the v1 server rejects them.
   */
  async function organizeSession(key: string, fields: OrganizeFields) {
    let via: 'organize' | 'patch'
    try {
      via = await callOrganize(rpc, key, fields, organizeCache)
    } catch (e) {
      if (fields.pinned !== undefined && fields.projectId === undefined) {
        setLocalPin(key, fields.pinned)
        return
      }
      throw e
    }
    if (fields.pinned !== undefined) {
      // v2 owns the pin after organize; after the v1 patch fallback mirror it locally.
      setLocalPin(key, via === 'patch' ? fields.pinned : false)
    }
    await refresh({ silent: true })
  }

  async function rename(key: string, label: string) {
    await patch(key, { label: label.trim() || null })
  }
  async function archive(key: string, archived = true) {
    await patch(key, { archived })
  }
  async function unbindChannel(key: string) {
    await patch(key, { channelBinding: null })
  }

  async function generateTitle(key: string): Promise<string> {
    const res = await rpc<{ label?: string; title?: string }>('sessions.generate_title', { key })
    const label = res?.label ?? res?.title ?? ''
    if (label) await refresh({ silent: true })
    return label
  }

  async function search(query: string, opts: { includeArchived?: boolean; limit?: number } = {}): Promise<SearchHit[]> {
    const q = query.trim()
    if (!q) return []
    const res = await rpc<unknown>('sessions.search', { query: q, limit: opts.limit ?? 20, includeArchived: opts.includeArchived ?? false })
    return asArray<SearchHit>(res, 'hits').concat(asArray<SearchHit>(res, 'results'))
  }

  async function remove(key: string, opts: { force?: boolean } = {}) {
    await rpc('sessions.delete', { key, force: opts.force ?? false })
    tombstoneKeys([key])
    entries.value = entries.value.filter((e) => e.key !== key)
    persistEntries()
    await purgeSessionLocals(key)
  }

  async function reset(key: string) {
    await rpc('sessions.reset', { key })
    chat.dropCache(key)
    await refresh({ silent: true })
  }

  async function fork(key: string, opts: { forkPoint?: number; label?: string } = {}): Promise<string> {
    const res = await rpc<{ sessionKey?: string; key?: string }>('sessions.fork', { key, forkPoint: opts.forkPoint, label: opts.label })
    const newKey = res?.sessionKey ?? res?.key ?? ''
    if (!newKey) throw new Error('no session key returned')
    await refresh({ silent: true })
    return newKey
  }

  async function branches(key: string) {
    const res = await rpc<unknown>('sessions.branches', { key })
    return asArray<{ key: string; label?: string | null; forkPoint?: number | null; messageCount?: number; createdAt?: number }>(res, 'branches')
  }

  async function share(key: string, visibility: 'public' | 'private' = 'public'): Promise<SessionShare> {
    const res = await rpc<SessionShare>('sessions.share.create', { key, visibility })
    const accessKey = res.accessKey ?? res.access_key
    const url = res.url || `${location.origin}/share/${res.id}${accessKey ? `?k=${accessKey}` : ''}`
    return { ...res, url, visibility }
  }

  async function listShares(key: string): Promise<SessionShare[]> {
    const res = await rpc<unknown>('sessions.share.list', { key })
    return asArray<SessionShare>(res, 'shares')
  }

  async function revokeShare(id: string) {
    await rpc('sessions.share.revoke', { id })
  }

  async function clearAll(): Promise<number> {
    const res = await rpc<{ deleted?: number } | number>('sessions.clear_all')
    const cleared = entries.value
      .filter((e) => e.key !== 'main' && !e.channelBinding && !e.key.startsWith('cron:'))
      .map((e) => e.key)
    if (cleared.length) tombstoneKeys(cleared)
    for (const key of chat.chatCacheKeys()) chat.dropCache(key)
    await outbox.purgeAll().catch(() => {})
    await evictMediaCache().catch(() => {})
    await refresh({ silent: true })
    return typeof res === 'number' ? res : (res?.deleted ?? 0)
  }

  /** Whole conversation as Markdown, paged back through the history REST route. */
  async function exportMarkdown(key: string, title?: string): Promise<string> {
    interface ExportMessage { role?: string; content?: unknown; historyIndex?: number; messageIndex?: number }
    const entries: ExportMessage[] = []
    let cursor: number | null = null
    for (let page = 0; page < 100; page++) {
      const params = new URLSearchParams({ limit: '500' })
      if (cursor !== null) params.set('cursor', String(cursor))
      const res = await api<{ history?: ExportMessage[]; hasMore?: boolean; nextCursor?: number | null }>(
        `/api/sessions/${encodeURIComponent(key)}/history?${params}`,
      )
      entries.push(...asArray<ExportMessage>(res, 'history'))
      if (!res?.hasMore || !Number.isInteger(res.nextCursor) || res.nextCursor === cursor) break
      cursor = res.nextCursor as number
    }
    entries.sort((a, b) => (a.historyIndex ?? a.messageIndex ?? 0) - (b.historyIndex ?? b.messageIndex ?? 0))

    const heading = (title || get(key)?.label || 'Chat').replace(/[\r\n]+/g, ' ').trim()
    const chunks: string[] = [`# ${heading}\n`]
    for (const m of entries) {
      const role = m.role === 'user' ? 'You' : m.role === 'assistant' ? 'Assistant' : m.role === 'notice' ? 'System' : ''
      if (!role) continue
      const rawBody = typeof m.content === 'string'
        ? m.content
        : asArray<{ type?: string; text?: string }>(m.content).filter((p) => p.type === 'text').map((p) => p.text ?? '').join('\n\n')
      const body = m.role === 'assistant' ? messageProse(rawBody) : rawBody
      if (!body.trim()) continue
      chunks.push(`\n**${role}**\n\n${body.trim()}\n`)
    }
    return chunks.join('\n')
  }

  // Live updates: created/patched/deleted, plus a debounced refresh after chat turns settle.
  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { refresh({ silent: true }) }, 600)
  }
  on<{ kind?: string; sessionKey?: string; entry?: SessionEntry }>('session', (p) => {
    const tombstones = readTombstones()
    if (p.kind === 'deleted' && p.sessionKey) {
      tombstoneKeys([p.sessionKey])
      entries.value = entries.value.filter((e) => e.key !== p.sessionKey)
      persistEntries()
      void purgeSessionLocals(p.sessionKey)
    } else if (p.sessionKey && p.entry && !isTombstoned(p.sessionKey, tombstones)) {
      entries.value = mergeSessionEntries({
        cached: entries.value,
        server: [{ ...p.entry, key: p.entry.key || p.sessionKey }],
        tombstones,
        authoritative: false,
      })
      persistEntries()
    }
    schedule()
  })
  on<{ state?: string; sessionKey?: string }>('chat', (p) => {
    if (p.sessionKey && (p.state === 'final' || p.state === 'user_message' || p.state === 'error' || p.state === 'channel_user')) bumpLocal(p.sessionKey)
    if (p.state === 'final' || p.state === 'error' || p.state === 'aborted' || p.state === 'session_cleared' || p.state === 'channel_user') schedule()
  })
  on('projects.changed', () => schedule())
  onReady(() => { refresh({ silent: !!entries.value.length }) })

  return {
    entries, sessions, loading, error, stale, hasMore, total,
    refresh, loadMore, get, search, rename, archive, patch, organizeSession, generateTitle, remove, reset, fork, branches,
    share, listShares, revokeShare, clearAll, unbindChannel, purgeEmpty, exportMarkdown,
  }
})

/** New session key for a web chat (server accepts any `session:<uuid>` key). */
export const newSessionKey = () => `session:${uuid()}`
