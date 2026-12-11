<script setup lang="ts">
// Canvas: this chat's artifacts, sources and device-local sidechats as one contextual panel.
// No feed, no timestamps — artifacts, one folded sources row, then sidechats.
import type { ChatMessage } from '~/api/chat'
import { fetchHistory } from '~/api/chat'
import { errMsg } from '~/api/shared'
import { sidechatSyncEnabled, SIDECHAT_PREFIX, BTW_SYNC_KEY } from '~/utils/ephemeral'
import { deriveActivity, deriveArtifacts, type SideArtifact } from '~/utils/activity'
import { parseModelId } from '~/api/models'
import { useSessions } from '~/api/sessions'
import { useProjects } from '~/api/projects'
import { useAgents } from '~/api/agents'
import { useBrowserHandoff } from '~/composables/useBrowserHandoff'
import { chatMedia } from '~/utils/media'

const props = defineProps<{
  messages: ChatMessage[]
  sessionKey: string
  status: { replying: boolean; thinking: boolean }
  initialQuestion?: string
  /** A live page handed over by a `browser` block. */
  browser?: { url: string; title?: string; reason?: string } | null
}>()
const emit = defineEmits<{
  action: [text: string]
  image: [url: string, all: { url: string; name?: string }[]]
  close: []
}>()

const { rpc } = useMoltis()
const toast = useToast()
const { confirm } = useConfirm()
const sessions = useSessions()
const { projects, refresh: refreshProjects } = useProjects()
const { agents, setSession: setSessionAgent } = useAgents()

const session = computed(() => sessions.sessions.value.find((s) => s.key === props.sessionKey) || null)
type Tab = 'chat' | 'crew' | 'tasks' | 'projects' | 'canvas'
const TABS = [
  { value: 'chat', label: 'Chat', icon: 'lucide:message-circle' },
  { value: 'crew', label: 'Crew', icon: 'lucide:users-round' },
  { value: 'tasks', label: 'Tasks', icon: 'lucide:alarm-clock' },
  { value: 'projects', label: 'Projects', icon: 'lucide:folder-kanban' },
  { value: 'canvas', label: 'Canvas', icon: 'lucide:layout-grid' },
] as const
const tab = ref<Tab>((localStorage.getItem('moltis:canvas-tab') as Tab) || 'chat')
watch(tab, (v) => { try { localStorage.setItem('moltis:canvas-tab', v) } catch { /* private mode */ } })
const tabBar = useTemplateRef<HTMLElement>('tabBar')
function onTabKey(e: KeyboardEvent) {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  e.preventDefault()
  const i = TABS.findIndex((t) => t.value === tab.value)
  const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length]!
  tab.value = next.value
  nextTick(() => tabBar.value?.querySelector<HTMLElement>(`[data-tab="${next.value}"]`)?.focus())
}
async function pickCrew(id: string) {
  try {
    await setSessionAgent(props.sessionKey, id)
    await sessions.refresh({ silent: true })
    toast.success('Crew switched', 'This chat is now answered by ' + (agents.value.find((a) => a.id === id)?.name || id))
  } catch (e) {
    toast.error("Couldn't switch crew member", errMsg(e))
  }
}
const chatTitle = computed(() => session.value?.title || 'Canvas')
const project = computed(() => projects.value.find((p) => p.id === (session.value?.projectId ?? '')) || null)
const modelChip = computed(() => {
  const id = session.value?.model || ''
  if (!id) return ''
  const parsed = parseModelId(id)
  return parsed.name || id
})
onMounted(() => {
  void sessions.refresh({ silent: true }).catch(() => {})
  void refreshProjects()
})

// ── device-local sidechats ──
interface BtwMsg { role: 'user' | 'assistant'; text: string; at: number; streaming?: boolean }
interface BtwThread { id: string; title: string; createdAt: number; updatedAt: number; readAt: number; messages: BtwMsg[]; serverKey?: string; context?: { selection: string; excerpt?: string } }

const KEY = 'moltis:btw-threads'
const MAX = 6

function load(): BtwThread[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) || '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .map((t) => t as Partial<BtwThread>)
      .filter((t) => typeof t.id === 'string' && Array.isArray(t.messages))
      .slice(-MAX)
      .map((t) => ({
        id: t.id as string,
        title: typeof t.title === 'string' ? t.title : '',
        createdAt: Number(t.createdAt) || Date.now(),
        updatedAt: Number(t.updatedAt) || Date.now(),
        readAt: Number(t.readAt) || 0,
        ...(typeof t.serverKey === 'string' ? { serverKey: t.serverKey } : {}),
        messages: (t.messages as BtwMsg[]).filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.text === 'string'),
        ...(t.context && typeof t.context.selection === 'string' ? { context: { selection: t.context.selection, excerpt: typeof t.context.excerpt === 'string' ? t.context.excerpt : undefined } } : {}),
      }))
  } catch {
    return []
  }
}

const threads = ref<BtwThread[]>(load())
const syncOn = ref(sidechatSyncEnabled())
const selectedId = ref('')
const selected = computed(() => threads.value.find((t) => t.id === selectedId.value) || null)
const orderedThreads = computed(() => [...threads.value].sort((a, b) => b.updatedAt - a.updatedAt))
const browserPane = ref(false)
const artifactDetail = ref<MediaItem | null>(null)
const handoff = useBrowserHandoff()
// Watch the request object, not its url: reopening the same bot-wall page must
// switch back to the pane even though the address string did not change.
watch(() => props.browser, (request) => {
  if (!request?.url) return
  browserPane.value = true
  artifactDetail.value = null
  selectedId.value = ''
}, { immediate: true })
let seq = 0
const pending = reactive(new Map<string, number>())
const asking = computed(() => selected.value ? pending.has(selected.value.id) : false)

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(threads.value.slice(-MAX))) }
  catch { /* private mode / quota */ }
}
watch(threads, save, { deep: true })

// ── opt-in cross-device sidechats (archived sessions with a ↳ label) ──
async function mergeServerThreads() {
  if (!syncOn.value) {
    threads.value = threads.value.filter((t) => !t.serverKey)
    save()
    return
  }
  try { await sessions.refresh({ includeArchived: true, silent: true }) } catch { return }
  const entries = sessions.sessions.value.filter((s) => s.archived && (s.label || '').startsWith(SIDECHAT_PREFIX))
  const liveKeys = new Set(entries.map((e) => e.key))
  // A deleted server sidechat disappears everywhere; local-only threads are untouched.
  threads.value = threads.value.filter((t) => !t.serverKey || liveKeys.has(t.serverKey))
  if (!entries.length) { save(); return }
  const byKey = new Map(threads.value.filter((t) => t.serverKey).map((t) => [t.serverKey!, t]))
  for (const e of entries) {
    const existing = byKey.get(e.key)
    const title = (e.label || '').slice(SIDECHAT_PREFIX.length) || 'Sidechat'
    if (existing) {
      existing.title = title
      existing.updatedAt = Math.max(existing.updatedAt, e.updatedAt || 0)
      continue
    }
    threads.value.push({
      id: `srv:${e.key}`,
      title,
      serverKey: e.key,
      createdAt: e.createdAt || Date.now(),
      updatedAt: e.updatedAt || Date.now(),
      readAt: 0,
      messages: [],
    })
  }
  save()
}
async function hydrateServerThread(t: BtwThread) {
  if (!t.serverKey || t.messages.length) return
  try {
    const page = await fetchHistory(t.serverKey, { limit: 120 })
    t.messages = page.history
      .filter((h) => h.role === 'user' || h.role === 'assistant')
      .map((h) => {
        const content = h.content
        const text = typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? content.map((c) => (typeof c === 'string' ? c : (c as { text?: string }).text || '')).join('')
            : ''
        return { role: h.role as 'user' | 'assistant', text, at: h.created_at || Date.now() }
      })
      .filter((m) => m.text.trim())
  } catch { /* offline: keep local cache */ }
}
function onSyncChanged(e: Event) {
  syncOn.value = (e as CustomEvent<{ enabled?: boolean }>).detail?.enabled ?? sidechatSyncEnabled()
  if (syncOn.value) void mergeServerThreads()
  else { threads.value = threads.value.filter((t) => !t.serverKey); save() }
}
onMounted(() => { window.addEventListener('moltis:btw-sync-changed', onSyncChanged); if (syncOn.value) void mergeServerThreads() })
onUnmounted(() => window.removeEventListener('moltis:btw-sync-changed', onSyncChanged))
function reloadSaved() {
  threads.value = load()
  if (selectedId.value && !threads.value.some((t) => t.id === selectedId.value)) selectedId.value = ''
}
function onSidechatSaved(e: Event) {
  reloadSaved()
  const id = (e as CustomEvent<{ id?: string }>).detail?.id
  if (id && threads.value.some((t) => t.id === id)) {
    selectedId.value = id
    const t = threads.value.find((x) => x.id === id)
    if (t) markRead(t)
  }
}
onMounted(() => window.addEventListener('moltis:sidechat-saved', onSidechatSaved))
onUnmounted(() => window.removeEventListener('moltis:sidechat-saved', onSidechatSaved))

function titleOf(t: BtwThread) {
  return t.title || (t.messages[0]?.text.slice(0, 30) ?? '') || 'New sidechat'
}
function snippetOf(t: BtwThread) {
  const m = t.messages.at(-1)
  if (!m) return 'No messages yet'
  const plain = m.text.replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim()
  return plain.slice(0, 90) || 'Visual content'
}
function unread(t: BtwThread) {
  const last = t.messages.at(-1)
  return !!last && last.role === 'assistant' && last.at > t.readAt
}
function markRead(t: BtwThread) {
  if (t.readAt < t.updatedAt) t.readAt = Date.now()
}
function when(at?: number) {
  if (!at) return ''
  const d = new Date(at)
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

function newThread(): BtwThread {
  const now = Date.now()
  const id = `t${now}${Math.random().toString(36).slice(2, 6)}`
  const serverKey = syncOn.value ? `session:btw-${now}-${Math.random().toString(36).slice(2, 8)}` : undefined
  const t: BtwThread = { id, title: '', createdAt: now, updatedAt: now, readAt: 0, messages: [], ...(serverKey ? { serverKey } : {}) }
  threads.value.push(t)
  if (serverKey) void sessions.patch(serverKey, { label: `${SIDECHAT_PREFIX}Sidechat`, archived: true }).catch(() => {})
  while (threads.value.length > MAX) {
    const oldest = threads.value.reduce((a, b) => (a.readAt <= b.readAt ? a : b))
    threads.value = threads.value.filter((x) => x.id !== oldest.id)
  }
  return t
}

function promptFor(prior: BtwMsg[], q: string): string {
  if (!prior.length) return q
  const lines = prior.map((m) => `${m.role === 'user' ? 'Q' : 'A'}: ${m.text}`)
  return `Side thread so far:\n${lines.join('\n')}\nNow: ${q}`
}

async function send(thread: BtwThread, q: string) {
  if (!q.trim() || pending.has(thread.id)) return
  const prior = thread.messages.slice()
  const now = Date.now()
  thread.messages.push({ role: 'user', text: q, at: now })
  if (!thread.title) thread.title = q.slice(0, 30)
  thread.updatedAt = now
  const token = ++seq
  pending.set(thread.id, token)
  try {
    const backend = thread.serverKey || props.sessionKey
    const res = await rpc<{ text?: string } | string>('chat.send_sync', {
      text: promptFor(prior, q),
      ...(thread.serverKey ? {} : { _ephemeral: true }),
      _tool_policy: { deny: ['*'] },
      _session_key: backend,
    }, 300_000)
    if (pending.get(thread.id) !== token) return
    const answer = (typeof res === 'string' ? res : res?.text) || '(no response)'
    const target: BtwMsg = { role: 'assistant', text: '', at: Date.now(), streaming: true }
    thread.messages.push(target)
    thread.updatedAt = Date.now()
    // Same renderer rules as chat: partial ```ui fences stay hidden while this reveal runs.
    for (let i = 0; i < answer.length; i += 28) {
      if (pending.get(thread.id) !== token) return
      target.text = answer.slice(0, i + 28)
      await new Promise((r) => setTimeout(r, 16))
    }
    if (pending.get(thread.id) !== token) return
    target.streaming = false
    if (thread.serverKey) {
      void sessions.patch(thread.serverKey, { label: `${SIDECHAT_PREFIX}${titleOf(thread)}`, archived: true }).catch(() => {})
    }
    if (selectedId.value === thread.id) thread.readAt = Date.now()
  } catch (e) {
    if (pending.get(thread.id) === token) toast.error("Couldn't ask", errMsg(e))
  } finally {
    if (pending.get(thread.id) === token) pending.delete(thread.id)
  }
}

function openThread(t: BtwThread) {
  if (t.serverKey) void hydrateServerThread(t)
  browserPane.value = false
  artifactDetail.value = null
  selectedId.value = t.id
  markRead(t)
  nextTick(() => threadInput.value?.focus())
}
function newSidechat(q = '') {
  const t = newThread()
  browserPane.value = false
  artifactDetail.value = null
  selectedId.value = t.id
  if (q.trim()) void send(t, q)
  else nextTick(() => threadInput.value?.focus())
}
function backToCanvas() {
  selectedId.value = ''
  browserPane.value = false
  artifactDetail.value = null
}
const newText = ref('')
const threadText = ref('')
function startNewFromInput() {
  const q = newText.value.trim()
  newText.value = ''
  newSidechat(q)
}
async function sendFromComposer() {
  const t = selected.value
  const q = threadText.value.trim()
  if (!t || !q) return
  threadText.value = ''
  await send(t, q)
}

// `/btw question` arrives as a prop: open a fresh sidechat with it, straight away.
watch(() => props.initialQuestion, (v) => {
  if (!v) return
  newSidechat(v)
}, { immediate: true })

const renaming = reactive({ open: false, value: '' })
const renameId = ref('')
function startRename(t: BtwThread) {
  renameId.value = t.id
  renaming.value = t.title || titleOf(t)
  renaming.open = true
}
function saveRename() {
  const t = threads.value.find((x) => x.id === renameId.value)
  if (t) {
    t.title = renaming.value.trim().slice(0, 40)
    t.updatedAt = Date.now()
    if (t.serverKey) void sessions.patch(t.serverKey, { label: `${SIDECHAT_PREFIX}${t.title || 'Sidechat'}`, archived: true }).catch(() => {})
  }
  renaming.open = false
}
async function removeThread(t: BtwThread) {
  const ok = await confirm({
    title: 'Delete this sidechat?',
    text: 'Its questions and answers are removed from this device. The chat itself is untouched.',
    confirmLabel: 'Delete',
    danger: true,
  })
  if (!ok) return
  pending.delete(t.id)
  if (t.serverKey) void sessions.remove(t.serverKey, { force: true }).catch(() => {})
  threads.value = threads.value.filter((x) => x.id !== t.id)
  if (selectedId.value === t.id) selectedId.value = ''
}
async function clearAll() {
  if (!threads.value.length) return
  const ok = await confirm({
    title: 'Clear all sidechats?',
    text: 'Every sidechat on this device is deleted. The chat itself is untouched.',
    confirmLabel: 'Clear all',
    danger: true,
  })
  if (!ok) return
  pending.clear()
  for (const t of threads.value) if (t.serverKey) void sessions.remove(t.serverKey, { force: true }).catch(() => {})
  threads.value = []
  selectedId.value = ''
}
const threadMenu = computed(() => [
  { label: 'Rename sidechat', icon: 'lucide:pencil', onSelect: () => selected.value && startRename(selected.value) },
  { label: 'Delete sidechat', icon: 'lucide:trash-2', danger: true, onSelect: () => selected.value && removeThread(selected.value) },
  'divider' as const,
  { label: 'Clear all sidechats', icon: 'lucide:eraser', danger: true, onSelect: clearAll },
])
function cardMenu(t: BtwThread) {
  const menu: { label: string; icon: string; danger?: boolean; onSelect: () => void }[] = [
    { label: 'Rename sidechat', icon: 'lucide:pencil', onSelect: () => startRename(t) },
    { label: 'Delete sidechat', icon: 'lucide:trash-2', danger: true, onSelect: () => removeThread(t) },
  ]
  if (syncOn.value && !t.serverKey) {
    menu.unshift({ label: 'Sync to server', icon: 'lucide:cloud-upload', onSelect: () => toast.info('Server import not available', 'This server cannot import an existing transcript, so this sidechat stays local-only.') })
  }
  return menu
}

// ── artifacts, sources from the chat timeline ──
const activity = computed(() => deriveActivity(props.messages))
const artifacts = computed(() => deriveArtifacts(props.messages))
const screenshots = computed(() => activity.value.screenshots)
const sources = computed(() => activity.value.sources)
const lastPrompt = computed(() => {
  const m = props.messages.findLast((x) => x.role === 'user' && x.text.trim())
  return m?.text.trim() || ''
})
const siteCount = computed(() => {
  const sites = new Set<string>()
  for (const s of sources.value) {
    try { sites.add(new URL(s.url).hostname.replace(/^www\./, '')) } catch { sites.add(s.url) }
  }
  return sites.size
})

type MediaItem =
  | { kind: 'shot'; key: string; url: string; title?: string; at?: number }
  | { kind: 'artifact'; key: string; artifact: SideArtifact; at: number }

const mediaItems = computed<MediaItem[]>(() => {
  const rows: MediaItem[] = []
  for (const s of screenshots.value) rows.push({ kind: 'shot', key: `s:${s.url}`, url: s.url, title: s.title, at: s.at })
  for (const a of artifacts.value) rows.push({ kind: 'artifact', key: `a:${a.id}`, artifact: a, at: a.at })
  return rows.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
})
const mediaCount = computed(() => mediaItems.value.length)
const mediaOpen = ref(false)
const visibleMedia = computed(() => (mediaOpen.value ? mediaItems.value : mediaItems.value.slice(0, 4)))
const genVariant = ref<'native' | 'a2ui'>('native')
onMounted(() => {
  try { genVariant.value = localStorage.getItem('moltis-genui') === 'a2ui' ? 'a2ui' : 'native' }
  catch { /* private mode */ }
})
function artifactLabel(a: SideArtifact) {
  const b = a.blocks[0]
  const type = b?.type || 'artifact'
  const title = b?.title || b?.label || ''
  return title ? `${type} · ${title}` : `${type}${a.blocks.length > 1 ? ` +${a.blocks.length - 1}` : ''}`
}
// Screenshots, tool artifacts and gallery items from the whole chat, deduped: a swipe can
// reach every image in the conversation, not just the four the Canvas stream keeps.
const allShots = computed(() => {
  const full = chatMedia(props.messages)
  return full.length ? full : screenshots.value.map((s) => ({ url: s.url, name: s.title }))
})
function openImage(url: string) {
  emit('image', url, allShots.value)
}
function onBubbleImage(url: string, all?: { url: string; name?: string }[]) {
  emit('image', url, all?.length ? all : allShots.value)
}
function openMedia(item: MediaItem) {
  artifactDetail.value = item
}
const detailTitle = computed(() => {
  const d = artifactDetail.value
  if (!d) return 'Artifact'
  return d.kind === 'artifact' ? artifactLabel(d.artifact) : (d.title || 'Screenshot')
})
const { copy } = useClipboard({ copiedDuring: 1600, legacy: true })
async function copyJson(raw: string) {
  try {
    await copy(raw)
    toast.success('Artifact copied', 'The JSON is on your clipboard.')
  } catch {
    toast.error("Couldn't copy the artifact")
  }
}
function downloadArtifact(a: SideArtifact) {
  const url = URL.createObjectURL(new Blob([a.raw], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${artifactLabel(a).replace(/[^\w.-]+/g, '-').toLowerCase()}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ── folded sources / status ──
const sourcesOpen = ref(false)
const unreadCount = computed(() => threads.value.filter((t) => unread(t)).length)
const busy = computed(() => props.status.thinking || props.status.replying)
const busyLabel = computed(() => (props.status.thinking ? 'Thinking…' : 'Working…'))

const threadInput = useTemplateRef<{ focus: () => void }>('threadInput')
const threadScroll = useTemplateRef<HTMLElement>('threadScroll')
watch(() => selected.value?.messages.length, () => {
  nextTick(() => { if (threadScroll.value) threadScroll.value.scrollTop = threadScroll.value.scrollHeight })
})

</script>

<template>
  <div class="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-surface/40">
    <!-- Sticky context header + section tabs -->
    <header v-if="!selected && !browserPane && !artifactDetail" class="shrink-0 border-b border-line">
      <div class="flex items-center gap-2 px-3 py-2.5">
        <h2 class="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight text-fg">{{ chatTitle }}</h2>
        <UiIconButton icon="lucide:x" label="Close side panel" size="sm" @click="emit('close')" />
      </div>
      <div ref="tabBar" role="tablist" aria-label="Side panel sections" class="flex w-full min-w-0 gap-1 px-2 pb-2" @keydown="onTabKey">
        <button
          v-for="t in TABS"
          :key="t.value"
          :data-tab="t.value"
          type="button"
          role="tab"
          :aria-selected="tab === t.value"
          :aria-controls="`panel-${t.value}`"
          :tabindex="tab === t.value ? 0 : -1"
          :aria-label="t.value === 'canvas' && mediaCount ? `${t.label} (${mediaCount})` : t.label"
          :title="t.label"
          :class="[
            'press flex min-h-11 min-w-0 flex-1 basis-0 items-center justify-center gap-1.5 rounded-pill px-1.5 py-1 text-[11.5px] font-medium transition-colors min-[430px]:flex-none min-[430px]:basis-auto min-[430px]:justify-start min-[430px]:px-2.5',
            tab === t.value ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-surface-2 hover:text-fg',
          ]"
          @click="tab = t.value"
        >
          <Icon :name="t.icon" class="size-4 shrink-0" aria-hidden="true" />
          <span class="hidden truncate min-[430px]:inline">{{ t.label }}</span>
          <span v-if="t.value === 'canvas' && mediaCount" class="shrink-0 rounded-md bg-surface-3 px-1 text-[10px] tabular-nums text-faint">{{ mediaCount }}</span>
          <span v-else-if="t.value === 'canvas' && unreadCount" class="size-1.5 shrink-0 rounded-pill bg-accent"><span class="sr-only">Unread sidechats</span></span>
        </button>
      </div>
    </header>

    <!-- Artifact detail header -->
    <header v-else-if="artifactDetail" class="flex items-center gap-1.5 border-b border-line px-2 py-2.5">
      <button type="button" class="press -ml-0.5 flex shrink-0 items-center gap-1 rounded-pill px-2 py-1 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg" aria-label="Back to Canvas" @click="backToCanvas">
        <Icon name="lucide:chevron-left" class="size-4" aria-hidden="true" />
        Canvas
      </button>
      <span class="shrink-0 text-faint" aria-hidden="true">/</span>
      <h2 class="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">Artifact</h2>
      <UiIconButton icon="lucide:x" label="Close Canvas" size="sm" @click="emit('close')" />
    </header>

    <!-- Browser header: ‹ Canvas / page -->
    <header v-else-if="browserPane" class="flex items-center gap-1.5 border-b border-line px-2 py-2.5">
      <button type="button" class="press -ml-0.5 flex shrink-0 items-center gap-1 rounded-pill px-2 py-1 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg" aria-label="Back to Canvas" @click="backToCanvas">
        <Icon name="lucide:chevron-left" class="size-4" aria-hidden="true" />
        Canvas
      </button>
      <span class="shrink-0 text-faint" aria-hidden="true">/</span>
      <h2 class="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">{{ browser?.title || 'Browser' }}</h2>
      <UiIconButton icon="lucide:x" label="Close Canvas" size="sm" @click="emit('close')" />
    </header>

    <!-- Sidechat header: ‹ Canvas / title -->
    <header v-else class="flex items-center gap-1.5 border-b border-line px-2 py-2.5">
      <button type="button" class="press -ml-0.5 flex shrink-0 items-center gap-1 rounded-pill px-2 py-1 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg" aria-label="Back to Canvas" @click="backToCanvas">
        <Icon name="lucide:chevron-left" class="size-4" aria-hidden="true" />
        Canvas
      </button>
      <span class="shrink-0 text-faint" aria-hidden="true">/</span>
      <h2 class="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">{{ selected ? titleOf(selected) : '' }}</h2>
      <UiMenu :items="threadMenu" label="Sidechat options">
        <template #trigger>
          <UiIconButton icon="lucide:ellipsis" label="Sidechat options" size="sm" />
        </template>
      </UiMenu>
      <UiIconButton icon="lucide:x" label="Close Canvas" size="sm" @click="emit('close')" />
    </header>

    <!-- Artifact detail -->
    <div v-if="artifactDetail" class="flex min-h-0 flex-1 flex-col">
      <div class="scroll-y min-h-0 flex-1 p-3">
        <p class="mb-2 truncate text-[12px] text-faint">{{ detailTitle }}</p>
        <div v-if="artifactDetail.kind === 'shot'" class="overflow-hidden rounded-2xl border border-line bg-surface-2">
          <img :src="artifactDetail.url" :alt="artifactDetail.title || 'Screenshot'" class="block w-full bg-surface-3 object-contain" loading="lazy" decoding="async">
        </div>
        <div v-else class="rounded-2xl border border-line bg-surface p-2">
          <ChatGenUi :blocks="artifactDetail.artifact.blocks" :variant="genVariant" @image="(u) => openImage(u)" @action="(t) => emit('action', t)" />
        </div>
      </div>
      <div class="flex shrink-0 flex-wrap items-center gap-2 border-t border-line px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <UiButton v-if="artifactDetail.kind === 'shot'" variant="soft" size="sm" icon="lucide:maximize-2" @click="openImage(artifactDetail.url)">Open image</UiButton>
        <UiButton v-if="artifactDetail.kind === 'artifact'" variant="soft" size="sm" icon="lucide:copy" @click="copyJson(artifactDetail.artifact.raw)">Copy JSON</UiButton>
        <a
          v-if="artifactDetail.kind === 'shot'"
          :href="artifactDetail.url"
          download
          class="press inline-flex h-9 items-center gap-1.5 rounded-pill border border-line bg-surface-2 px-3 text-[13px] text-muted hover:text-fg"
        >
          <Icon name="lucide:download" class="size-4" aria-hidden="true" /> Download
        </a>
        <UiButton v-else variant="soft" size="sm" icon="lucide:download" @click="downloadArtifact(artifactDetail.artifact)">Download JSON</UiButton>
      </div>
    </div>

    <!-- Browser pane -->
    <div v-if="browserPane" class="scroll-y min-h-0 flex-1 px-3 py-3">
      <BrowserControl
        v-if="browser"
        :session-key="sessionKey"
        :session-id="handoff.state.sessionId || undefined"
        :url="browser.url"
        @session="(id: string) => { handoff.state.sessionId = id }"
        @continue="(e) => emit('action', e.message)"
        @done="(digest) => { emit('action', digest); backToCanvas() }"
      />
    </div>

    <!-- Chat: context, sources, counts -->
    <div v-show="!selected && !browserPane && !artifactDetail && tab === 'chat'" id="panel-chat" role="tabpanel" class="scroll-y min-h-0 flex-1 px-3 py-3">
      <div class="flex flex-col gap-2.5">
        <div v-if="busy" class="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft/30 px-2.5 py-2">
          <UiSpinner :size="14" />
          <span class="text-[12px] font-medium text-fg">{{ busyLabel }}</span>
        </div>
        <div class="flex min-w-0 flex-wrap items-center gap-1.5 px-1">
          <UiBadge v-if="project" tone="accent" icon="lucide:folder-kanban">{{ project.label }}</UiBadge>
          <UiBadge v-if="modelChip" tone="neutral" icon="lucide:cpu" class="max-w-[11rem]">{{ modelChip }}</UiBadge>
        </div>
        <!-- One folded sources row -->
        <section class="overflow-hidden rounded-xl border border-line bg-surface-2/40">
          <button
            type="button"
            class="press flex w-full min-w-0 items-center gap-2 px-2.5 py-2 text-left"
            :aria-expanded="sourcesOpen"
            aria-controls="canvas-sources"
            @click="sourcesOpen = !sourcesOpen"
          >
            <Icon name="lucide:globe" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-[12.5px] font-medium text-fg">
              Sources <span class="font-normal text-faint">· {{ sources.length }} · {{ siteCount }} site{{ siteCount === 1 ? '' : 's' }}</span>
            </span>
            <Icon :name="sourcesOpen ? 'lucide:chevron-up' : 'lucide:chevron-down'" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
          </button>
          <div v-if="sourcesOpen" id="canvas-sources" class="scroll-y max-h-64 border-t border-line p-2">
            <SideSourceGroups :sources="sources" />
          </div>
        </section>

        <div class="grid grid-cols-2 gap-1.5">
          <button type="button" class="press flex min-w-0 flex-col gap-0.5 rounded-xl border border-line bg-surface-2/40 px-2.5 py-2 text-left hover:border-line-strong" @click="tab = 'canvas'">
            <span class="text-[10px] font-semibold tracking-wider text-faint uppercase">Artifacts</span>
            <span class="truncate text-[13px] text-fg">{{ mediaCount }} item{{ mediaCount === 1 ? '' : 's' }}</span>
          </button>
          <button type="button" class="press flex min-w-0 flex-col gap-0.5 rounded-xl border border-line bg-surface-2/40 px-2.5 py-2 text-left hover:border-line-strong" @click="tab = 'canvas'">
            <span class="text-[10px] font-semibold tracking-wider text-faint uppercase">Sidechats</span>
            <span class="truncate text-[13px] text-fg">{{ threads.length }} thread{{ threads.length === 1 ? '' : 's' }}{{ unreadCount ? ` · ${unreadCount} unread` : '' }}</span>
          </button>
        </div>
        <p class="px-1 text-[10.5px] text-faint">Sources, artifacts and sidechats update as the agent works.</p>
      </div>
    </div>

    <!-- Crew -->
    <div v-show="!selected && !browserPane && !artifactDetail && tab === 'crew'" id="panel-crew" role="tabpanel" class="scroll-y min-h-0 flex-1 px-3 py-3">
      <div class="flex flex-col gap-2">
        <p class="px-1 text-[10.5px] font-semibold tracking-wider text-faint uppercase">Who answers this chat</p>
        <div class="flex flex-col gap-1.5">
          <button
            v-for="a in agents"
            :key="a.id"
            type="button"
            class="press flex min-w-0 items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors"
            :class="a.id === (session?.agentId || 'main') ? 'border-accent/40 bg-accent-soft/40' : 'border-line bg-surface-2/40 hover:border-line-strong'"
            :aria-pressed="a.id === (session?.agentId || 'main')"
            @click="pickCrew(a.id)"
          >
            <UiAvatar :emoji="a.emoji || '🤖'" :size="30" />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13px] font-medium text-fg">{{ a.name }}</span>
              <span v-if="a.description" class="block truncate text-[10.5px] text-faint">{{ a.description }}</span>
            </span>
            <Icon v-if="a.id === (session?.agentId || 'main')" name="lucide:check" class="size-4 shrink-0 text-accent" aria-hidden="true" />
          </button>
        </div>
        <UiButton to="/agents" variant="soft" icon="lucide:users-round" block>Manage crew</UiButton>
      </div>
    </div>

    <!-- Tasks -->
    <div v-show="!selected && !browserPane && !artifactDetail && tab === 'tasks'" id="panel-tasks" role="tabpanel" class="min-h-0 flex-1">
      <SideChatInfo :session-key="sessionKey" :last-prompt="lastPrompt" section="tasks" />
    </div>

    <!-- Projects -->
    <div v-show="!selected && !browserPane && !artifactDetail && tab === 'projects'" id="panel-projects" role="tabpanel" class="min-h-0 flex-1">
      <SideChatInfo :session-key="sessionKey" section="project" />
    </div>

    <!-- Canvas: artifacts and sidechats -->
    <div v-show="!selected && !browserPane && !artifactDetail && tab === 'canvas'" id="panel-canvas" role="tabpanel" class="flex min-h-0 flex-1 flex-col">
      <div class="scroll-y min-h-0 flex-1 px-3 py-3">
        <div class="flex flex-col gap-2.5">
          <div v-if="busy" class="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft/30 px-2.5 py-2">
            <UiSpinner :size="14" />
            <span class="text-[12px] font-medium text-fg">{{ busyLabel }}</span>
          </div>

          <!-- Artifacts hero -->
          <section class="flex flex-col gap-1.5">
            <div class="flex items-center gap-2 px-1">
              <h3 class="min-w-0 flex-1 truncate text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                Artifacts <span class="tabular-nums text-faint">· {{ mediaCount }}</span>
              </h3>
              <button
                v-if="mediaCount > 4"
                type="button"
                class="press rounded-pill px-1.5 py-0.5 text-[10.5px] font-semibold text-accent hover:bg-surface-3"
                @click="mediaOpen = !mediaOpen"
              >
                {{ mediaOpen ? 'Show latest' : `Show all (${mediaCount})` }}
              </button>
            </div>
            <div v-if="mediaCount" class="grid grid-cols-2 gap-2 md:grid-cols-3" :class="mediaOpen && mediaCount > 8 ? 'max-h-72 scroll-y overflow-y-auto pr-1' : ''">
              <button
                v-for="item in visibleMedia"
                :key="item.key"
                type="button"
                class="press relative aspect-[16/10] min-w-0 overflow-hidden rounded-xl border border-line bg-surface-3 text-left"
                :aria-label="item.kind === 'shot' ? `Open screenshot ${item.title || ''}` : `Open artifact ${artifactLabel(item.artifact)}`"
                @click="openMedia(item)"
              >
                <img v-if="item.kind === 'shot'" :src="item.url" :alt="item.title || 'Screenshot'" class="absolute inset-0 size-full object-cover" loading="lazy" decoding="async">
                <span v-else class="flex size-full flex-col justify-between bg-surface-2 p-2">
                  <Icon name="lucide:square-dashed-mouse-pointer" class="size-4 text-accent" aria-hidden="true" />
                  <span class="line-clamp-2 text-[10.5px] leading-snug text-fg">{{ artifactLabel(item.artifact) }}</span>
                </span>
              </button>
            </div>
            <p v-else class="rounded-xl border border-dashed border-line px-2.5 py-2 text-center text-[11px] text-faint">
              No artifacts yet — screenshots and cards appear here.
            </p>
          </section>

          <!-- Sidechats: primary interactive area -->
          <section class="flex flex-col gap-1.5">
            <div class="flex items-center gap-2 px-1">
              <h3 class="min-w-0 flex-1 truncate text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                Sidechats <span class="tabular-nums text-faint">· {{ threads.length }}</span>
              </h3>
              <UiMenu v-if="threads.length" :items="[{ label: 'Clear all sidechats', icon: 'lucide:eraser', danger: true, onSelect: clearAll }]" label="Sidechat list options">
                <template #trigger>
                  <UiIconButton icon="lucide:ellipsis" label="Sidechat list options" size="sm" />
                </template>
              </UiMenu>
            </div>

            <div v-if="orderedThreads.length" class="flex flex-col gap-1.5">
              <div v-for="t in orderedThreads" :key="t.id" class="relative">
                <button
                  type="button"
                  class="press flex w-full min-w-0 flex-col gap-0.5 rounded-xl border border-line bg-surface-2/50 py-2 pl-2.5 pr-9 text-left transition-colors hover:border-line-strong hover:bg-surface-3"
                  :aria-label="`Open sidechat ${titleOf(t)}`"
                  @click="openThread(t)"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <span class="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{{ titleOf(t) }}</span>
                    <span class="flex shrink-0 items-center gap-1 rounded-md bg-surface-3 px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wide text-faint uppercase">
                      <Icon :name="t.serverKey ? 'lucide:cloud' : 'lucide:hard-drive'" class="size-2.5" aria-hidden="true" />
                      {{ t.serverKey ? 'Synced' : 'Local' }}
                    </span>
                    <span v-if="unread(t)" class="size-1.5 shrink-0 rounded-pill bg-accent"><span class="sr-only">Unread</span></span>
                    <span class="shrink-0 text-[10.5px] tabular-nums text-faint">{{ when(t.updatedAt) }}</span>
                  </span>
                  <span class="min-w-0 truncate text-[11.5px] text-faint">{{ snippetOf(t) }}</span>
                </button>
                <UiMenu :items="cardMenu(t)" :label="`Options for ${titleOf(t)}`">
                  <template #trigger>
                    <button
                      type="button"
                      class="press absolute top-1 right-1 grid size-7 place-items-center rounded-pill text-faint hover:bg-surface-3 hover:text-fg"
                      :aria-label="`Options for ${titleOf(t)}`"
                    >
                      <Icon name="lucide:ellipsis-vertical" class="size-3.5" aria-hidden="true" />
                    </button>
                  </template>
                </UiMenu>
              </div>
            </div>
            <p v-else class="rounded-xl border border-dashed border-line px-2.5 py-2 text-center text-[11px] text-faint">
              No sidechats yet — start one below.
            </p>
          </section>
        </div>
      </div>

      <div class="shrink-0 border-t border-line px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <form class="flex items-center gap-2" @submit.prevent="startNewFromInput">
          <UiInput
            v-model="newText"
            placeholder="Start a sidechat…"
            icon="lucide:message-circle-question"
            class="min-w-0 flex-1"
          />
          <UiButton type="submit" size="sm" variant="soft" icon="lucide:plus">
            New sidechat
          </UiButton>
        </form>
        <p class="mt-1.5 px-1 text-[10.5px] text-faint">{{ syncOn ? 'New sidechats are saved to your account' : 'Saved on this device only' }} · ephemeral replies</p>
      </div>
    </div>

    <!-- Sidechat inside the dock -->
    <div v-if="selected" class="flex min-h-0 flex-1 flex-col">
      <div ref="threadScroll" class="scroll-y min-h-0 flex-1">
        <div class="flex flex-col gap-2 px-3 py-3">
          <details v-if="selected.context" class="rounded-xl border border-line bg-surface-2/40 px-3 py-2">
            <summary class="flex cursor-pointer list-none items-center gap-2 text-[12px] font-medium text-muted">
              <Icon name="lucide:quote" class="size-3.5 text-accent" aria-hidden="true" />
              Context · selected text
              <Icon name="lucide:chevron-down" class="ml-auto size-3.5 text-faint" aria-hidden="true" />
            </summary>
            <div class="mt-2 flex flex-col gap-1.5 border-t border-line pt-2">
              <p class="text-[12.5px] leading-relaxed whitespace-pre-wrap text-fg">{{ selected.context.selection }}</p>
              <p v-if="selected.context.excerpt" class="line-clamp-6 text-[11.5px] leading-relaxed text-faint">{{ selected.context.excerpt }}</p>
            </div>
          </details>
          <template v-if="selected.messages.length">
            <ChatSideThreadBubble v-for="(m, i) in selected.messages" :key="i" :role="m.role" :text="m.text" @image="onBubbleImage" />
            <div v-if="asking" class="flex items-center gap-2 self-start rounded-2xl border border-line bg-surface-2/60 px-3 py-2 text-[13px] text-muted">
              <UiSpinner :size="14" />
              Thinking about it…
            </div>
          </template>
          <UiEmpty
            v-else
            compact
            icon="lucide:message-circle-question"
            title="Ask on the side"
            text="This sidechat never touches the conversation. Ask a follow-up — the thread remembers what came before."
          />
        </div>
      </div>

      <div class="shrink-0 border-t border-line px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <form class="flex items-center gap-2" @submit.prevent="sendFromComposer">
          <UiInput
            ref="threadInput"
            v-model="threadText"
            :placeholder="asking ? 'Waiting for an answer…' : 'Ask on the side…'"
            icon="lucide:message-circle-question"
            :disabled="asking"
            class="min-w-0 flex-1"
          />
          <UiButton type="submit" size="sm" variant="solid" icon="lucide:send" :loading="asking" :disabled="!threadText.trim()">
            Ask
          </UiButton>
        </form>
        <div class="mt-1.5 flex items-center justify-between gap-2 px-1">
          <span class="min-w-0 truncate text-[10.5px] text-faint">Not saved · ephemeral</span>
          <UiBadge icon="lucide:eye-off">not in history</UiBadge>
        </div>
      </div>
    </div>

    <UiDialog v-model:open="renaming.open" title="Rename sidechat" description="Only the card title changes.">
      <form id="canvas-rename" @submit.prevent="saveRename">
        <UiField label="Title">
          <UiInput v-model="renaming.value" placeholder="e.g. Pricing question" autofocus />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="renaming.open = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="canvas-rename">Save</UiButton>
      </template>
    </UiDialog>
  </div>
</template>
