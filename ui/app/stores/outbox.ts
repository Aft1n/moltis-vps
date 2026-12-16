import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { useOnline } from '@vueuse/core'
import { del, get, set } from '~/core/persist'
import { moltis } from '~/core/rpc'
import { useChatStore } from '~/stores/chat'
import { useConnection } from '~/stores/connection'
import {
  dropSessionItems, flushOutbox, readOutbox, writeOutbox,
  type OutboxAttachment, type OutboxFile, type OutboxItem,
} from '~/utils/outbox'
import { isAudioFile } from '~/utils/audio'

const filesKey = (clientId: string) => `outbox-files:${clientId}`

/** Local file bytes; the queue itself only keeps their names/sizes. */
async function encodeFiles(files: File[]): Promise<OutboxFile[]> {
  return Promise.all(files.map(async (file) => {
    const { promise, resolve } = Promise.withResolvers<string>()
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => resolve('')
    reader.readAsDataURL(file)
    return { name: file.name, type: file.type, size: file.size, dataUrl: await promise }
  }))
}

/** The offline outbox: one queue for every chat, flushed in order once the assistant is ready. */
export const useOutbox = defineStore('outbox', () => {
  const conn = useConnection()
  const online = useOnline()
  const items = ref<OutboxItem[]>(readOutbox())
  /** True for a moment after the queue emptied so the composer can confirm the send. */
  const sent = ref(false)
  const flushing = ref(false)
  const fileCache = new Map<string, OutboxFile[]>()
  const createdSessions = new Set<string>()
  let sentTimer: ReturnType<typeof setTimeout> | null = null
  let retryTimer: ReturnType<typeof setTimeout> | null = null

  const save = () => writeOutbox(items.value)
  const countFor = (sessionKey: string) => items.value.filter((i) => i.sessionKey === sessionKey).length

  /** Connected, signed in and actually online: the only state in which sends leave the queue. */
  function ready(): boolean {
    const auth = conn.auth
    const signedIn = !!auth && (auth.authenticated || auth.auth_disabled)
    return moltis.state.status === 'connected' && signedIn && online.value
  }

  async function loadFiles(item: OutboxItem): Promise<OutboxFile[]> {
    const cached = fileCache.get(item.clientId)
    if (cached) return cached
    const env = await get<OutboxFile[]>(filesKey(item.clientId))
    const stored = env?.data ?? []
    const files = stored.filter((f) => !isAudioFile(f))
    if (files.length !== stored.length) await del(filesKey(item.clientId))
    if (files.length) fileCache.set(item.clientId, files)
    return files
  }

  async function enqueue(input: {
    sessionKey: string
    text: string
    model?: string
    agentId?: string
    seq?: number
    newSession?: boolean
    files?: File[]
  }): Promise<{ item: OutboxItem; files: OutboxFile[] }> {
    const safe = (input.files ?? []).filter((f) => !isAudioFile(f))
    const files = safe.length ? await encodeFiles(safe) : []
    const attachments: OutboxAttachment[] | undefined = files.length
      ? files.map(({ name, type, size }) => ({ name, type, size }))
      : undefined
    const item: OutboxItem = {
      clientId: globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`,
      sessionKey: input.sessionKey,
      text: input.text,
      createdAt: Date.now(),
      attempts: 0,
      ...(input.model ? { model: input.model } : {}),
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.seq !== undefined ? { seq: input.seq } : {}),
      ...(input.newSession ? { newSession: true } : {}),
      ...(attachments ? { attachments } : {}),
    }
    if (files.length) {
      fileCache.set(item.clientId, files)
      void set(filesKey(item.clientId), files)
    }
    items.value = [...items.value, item]
    sent.value = false
    if (sentTimer) { clearTimeout(sentTimer ?? undefined); sentTimer = null }
    save()
    return { item, files }
  }

  function cancel(clientId: string) {
    items.value = items.value.filter((i) => i.clientId !== clientId)
    fileCache.delete(clientId)
    createdSessions.delete(clientId)
    void del(filesKey(clientId))
    save()
    schedule()
  }

  /** Forget queued work for a deleted session, including its uploaded file bytes. */
  async function purgeSession(sessionKey: string): Promise<number> {
    const { kept, removed } = dropSessionItems(items.value, sessionKey)
    if (!removed.length) return 0
    items.value = kept
    for (const item of removed) {
      fileCache.delete(item.clientId)
      createdSessions.delete(item.clientId)
      await del(filesKey(item.clientId))
    }
    save()
    schedule()
    return removed.length
  }

  /** Same, for "delete all sessions": the queue and every stored file blob go away. */
  async function purgeAll(): Promise<number> {
    const removed = items.value
    if (!removed.length) return 0
    items.value = []
    for (const item of removed) {
      fileCache.delete(item.clientId)
      createdSessions.delete(item.clientId)
      await del(filesKey(item.clientId))
    }
    save()
    schedule()
    return removed.length
  }

  function flashSent() {
    sent.value = true
    clearTimeout(sentTimer ?? undefined)
    sentTimer = setTimeout(() => { sent.value = false; sentTimer = null }, 2500)
  }

  function schedule() {
    if (retryTimer) { clearTimeout(retryTimer ?? undefined); retryTimer = null }
    if (!items.value.length || !ready()) return
    const next = Math.min(...items.value.map((i) => i.nextAttemptAt ?? 0))
    const wait = Math.max(250, next - Date.now())
    retryTimer = setTimeout(() => { retryTimer = null; void flush() }, wait)
  }

  async function flush() {
    if (flushing.value || !ready()) return
    flushing.value = true
    const before = items.value.length
    try {
      await flushOutbox(items.value, {
        isReady: ready,
        ensureSession: async (item) => {
          if (createdSessions.has(item.clientId)) return
          await moltis.rpc('sessions.switch', { key: item.sessionKey, include_history: false })
          createdSessions.add(item.clientId)
        },
        send: (item) => useChatStore().deliverOutbox(item, () => loadFiles(item)),
        save,
      })
      if (before && !items.value.length) flashSent()
    } finally {
      flushing.value = false
    }
    schedule()
  }

  // One watcher for the whole app: a reconnect (or restored queue at boot) drains the outbox.
  watch(
    () => [moltis.state.status, !!conn.auth && (conn.auth.authenticated || conn.auth.auth_disabled), online.value] as const,
    () => { if (ready()) void flush() },
    { immediate: true },
  )

  return { items, sent, flushing, countFor, enqueue, cancel, purgeSession, purgeAll, flush, ready }
})
