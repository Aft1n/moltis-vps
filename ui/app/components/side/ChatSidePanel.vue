<script setup lang="ts">
// The chat's side panel: three text tabs — Overview, Artifacts, Questions — with Crew and Plans
// reachable as views from Overview. Detail views replace the tabs with a back header.
import type { ChatMessage } from '~/api/chat'
import { messageProse } from '~/utils/genui'
import { fetchHistory } from '~/api/chat'
import { errMsg } from '~/api/shared'
import { sidechatSyncEnabled, SIDECHAT_PREFIX, BTW_SYNC_KEY } from '~/utils/ephemeral'
import { deriveActivity, deriveArtifacts, type SideArtifact } from '~/utils/activity'
import { parseModelId } from '~/api/models'
import { useSessions } from '~/api/sessions'
import { useProjects } from '~/api/projects'
import { formatWhen, type CronJob } from '~/api/routines'
import { useBrowserHandoff } from '~/composables/useBrowserHandoff'
import { chatMedia } from '~/utils/media'
import { deriveOverview } from '~/utils/overview'
import { useChatStore } from '~/stores/chat'
import { useGenResolved } from '~/composables/useGenResolved'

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
  jump: [msgId: string]
}>()

const { rpc } = useMoltis()
const toast = useToast()
const { confirm } = useConfirm()
const sessions = useSessions()
const { projects, refresh: refreshProjects } = useProjects()
const crew = useCrew()

const session = computed(() => sessions.sessions.value.find((s) => s.key === props.sessionKey) || null)

// Mode: a per-chat prompt overlay on whoever answers (server `modes.set_session`; applies from the next message).
const modeOptions = computed(() => [
  { value: '', label: 'None', hint: 'Plain agent behaviour' },
  ...crew.modes.value.map((m) => ({ value: m.id, label: m.name, hint: m.description })),
])
const modeId = computed(() => session.value?.modeId ?? session.value?.mode_id ?? '')
const modeInfo = computed(() => crew.modes.value.find((m) => m.id === modeId.value))
const settingMode = ref(false)
async function setMode(id: string | number | null | undefined) {
  const next = id ? String(id) : null
  if (settingMode.value || (next ?? '') === modeId.value) return
  settingMode.value = true
  try {
    await rpc('modes.set_session', { session_key: props.sessionKey, mode_id: next })
    await sessions.refresh({ silent: true })
    toast.success(next ? `${crew.modes.value.find((m) => m.id === next)?.name || next} mode on` : 'Mode cleared', 'Applies from your next message.')
  } catch (e) {
    toast.error("Couldn't change the mode", errMsg(e))
  } finally {
    settingMode.value = false
  }
}
type Tab = 'overview' | 'artifacts' | 'threads'
const TABS = [
  { value: 'overview', label: 'Overview' },
  { value: 'artifacts', label: 'Artifacts' },
  { value: 'threads', label: 'Questions' },
] as const
const TAB_KEY = 'moltis:canvas-tab'
// Values stored by the earlier layouts map onto the three tabs; Crew and Plans are views inside Overview.
const LEGACY_TAB: Record<string, Tab> = { chat: 'overview', canvas: 'artifacts', crew: 'overview', plans: 'overview', tasks: 'overview', projects: 'overview' }
const overviewPane = ref<'summary' | 'crew' | 'plans'>('summary')
function onOverviewTab(t: 'crew' | 'artifacts' | 'threads' | 'plans') {
  if (t === 'crew' || t === 'plans') overviewPane.value = t
  else { overviewPane.value = 'summary'; tab.value = t }
}
function storedTab(): Tab {
  let v = ''
  try { v = localStorage.getItem(TAB_KEY) || '' } catch { /* private mode */ }
  return LEGACY_TAB[v] ?? (TABS.some((t) => t.value === v) ? (v as Tab) : 'overview')
}
const tab = ref<Tab>(storedTab())
watch(tab, (v) => {
  if (v !== 'overview') overviewPane.value = 'summary'
  try { localStorage.setItem(TAB_KEY, v) } catch { /* private mode */ }
}, { immediate: true })
const tabBar = useTemplateRef<HTMLElement>('tabBar')
function onTabKey(e: KeyboardEvent) {
  const i = TABS.findIndex((t) => t.value === tab.value)
  const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : null
  if (to === null) return
  e.preventDefault()
  const next = TABS[(to + TABS.length) % TABS.length]!
  tab.value = next.value
  overviewPane.value = 'summary'
  nextTick(() => tabBar.value?.querySelector<HTMLElement>(`[data-tab="${next.value}"]`)?.focus())
}
const agent = computed(() => crew.sessionAgent(props.sessionKey) ?? null)
const crewLoading = crew.loading
const project = computed(() => projects.value.find((p) => p.id === (session.value?.projectId ?? '')) || null)
const modelChip = computed(() => {
  const id = session.value?.model || agent.value?.preset.model || ''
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
/** Phone-sized panes get a real full-screen mode; landscape is then just a wider window. */
const browserFull = ref(false)
watch(browserPane, (v) => { if (!v) browserFull.value = false })
useBackClose(browserFull)
const artifactDetail = ref<MediaItem | null>(null)
const handoff = useBrowserHandoff()
// Watch the request object, not its url: reopening the same bot-wall page must
// switch back to the pane even though the address string did not change.
watch(() => props.browser, (request) => {
  if (!request?.url) return
  tab.value = 'artifacts'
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
    const title = (e.label || '').slice(SIDECHAT_PREFIX.length) || 'Side question'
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
  return t.title || messageProse(t.messages[0]?.text || '').trim().slice(0, 30) || 'New question'
}
function snippetOf(t: BtwThread) {
  const m = t.messages.at(-1)
  if (!m) return 'No messages yet'
  const plain = messageProse(m.text).replace(/\s+/g, ' ').trim()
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
  if (serverKey) void sessions.patch(serverKey, { label: `${SIDECHAT_PREFIX}Side question`, archived: true }).catch(() => {})
  while (threads.value.length > MAX) {
    const oldest = threads.value.reduce((a, b) => (a.readAt <= b.readAt ? a : b))
    threads.value = threads.value.filter((x) => x.id !== oldest.id)
  }
  return t
}

function promptFor(prior: BtwMsg[], q: string): string {
  if (!prior.length) return q
  const lines = prior.map((m) => `${m.role === 'user' ? 'Q' : 'A'}: ${m.role === 'assistant' ? messageProse(m.text) : m.text}`)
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
    thread.messages.push({ role: 'assistant', text: '', at: Date.now(), streaming: true })
    // Mutate the reactive proxy, not the raw object, so each reveal step renders through ChatMarkdown.
    const live = thread.messages[thread.messages.length - 1]!
    thread.updatedAt = Date.now()
    // Same renderer rules as chat: partial ```ui fences stay hidden while this reveal runs.
    for (let i = 0; i < answer.length; i += 28) {
      if (pending.get(thread.id) !== token) return
      live.text = answer.slice(0, i + 28)
      await new Promise((r) => setTimeout(r, 16))
    }
    if (pending.get(thread.id) !== token) return
    live.streaming = false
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
  tab.value = 'threads'
  browserPane.value = false
  artifactDetail.value = null
  selectedId.value = t.id
  markRead(t)
  nextTick(() => threadInput.value?.focus())
}
function newSidechat(q = '') {
  const t = newThread()
  tab.value = 'threads'
  browserPane.value = false
  artifactDetail.value = null
  selectedId.value = t.id
  if (q.trim()) void send(t, q)
  else nextTick(() => threadInput.value?.focus())
}
function back() {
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
    if (t.serverKey) void sessions.patch(t.serverKey, { label: `${SIDECHAT_PREFIX}${t.title || 'Side question'}`, archived: true }).catch(() => {})
  }
  renaming.open = false
}
async function removeThread(t: BtwThread) {
  const ok = await confirm({
    title: 'Delete this question?',
    text: 'Its questions and answers are removed from this device. The chat itself is untouched.',
    confirmLabel: 'Delete',
    danger: true,
  })
  if (!ok) return
  pending.delete(t.id)
  if (t.serverKey) {
    try { await sessions.remove(t.serverKey, { force: true }) }
    catch (e) { toast.error("Couldn't delete side question", errMsg(e)) }
  }
  threads.value = threads.value.filter((x) => x.id !== t.id)
  if (selectedId.value === t.id) selectedId.value = ''
}
async function clearAll() {
  if (!threads.value.length) return
  const ok = await confirm({
    title: 'Clear all questions?',
    text: 'Every side question on this device is deleted. The chat itself is untouched.',
    confirmLabel: 'Clear all',
    danger: true,
  })
  if (!ok) return
  pending.clear()
  let failed = 0
  for (const t of threads.value) {
    if (!t.serverKey) continue
    try { await sessions.remove(t.serverKey, { force: true }) }
    catch { failed++ }
  }
  threads.value = []
  if (failed) toast.error("Some side questions couldn't be deleted", `${failed} server cop${failed === 1 ? 'y' : 'ies'} may still exist.`)
  selectedId.value = ''
}
const threadMenu = computed(() => [
  { label: 'Rename question', icon: 'lucide:pencil', onSelect: () => selected.value && startRename(selected.value) },
  { label: 'Delete question', icon: 'lucide:trash-2', danger: true, onSelect: () => selected.value && removeThread(selected.value) },
  'divider' as const,
  { label: 'Clear all questions', icon: 'lucide:eraser', danger: true, onSelect: clearAll },
])
function cardMenu(t: BtwThread) {
  const menu: { label: string; icon: string; danger?: boolean; onSelect: () => void }[] = [
    { label: 'Rename question', icon: 'lucide:pencil', onSelect: () => startRename(t) },
    { label: 'Delete question', icon: 'lucide:trash-2', danger: true, onSelect: () => removeThread(t) },
  ]
  if (syncOn.value && !t.serverKey) {
    menu.unshift({ label: 'Sync to server', icon: 'lucide:cloud-upload', onSelect: () => toast.info('Server import not available', 'This server cannot import an existing transcript, so this question stays local-only.') })
  }
  return menu
}

// ── artifacts, sources from the chat timeline ──
const activity = computed(() => deriveActivity(props.messages))
const artifacts = computed(() => deriveArtifacts(props.messages))
const screenshots = computed(() => activity.value.screenshots)
const sources = computed(() => activity.value.sources)
const lastPrompt = computed(() => {
  const m = props.messages.findLast((x) => x.role === 'user' && x.text.trim() && !x.routinePrompt)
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
// reach every image in the conversation, not just the screenshots the activity stream keeps.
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
  tab.value = 'artifacts'
  artifactDetail.value = item
}
function openBrowser() {
  tab.value = 'artifacts'
  selectedId.value = ''
  artifactDetail.value = null
  browserPane.value = true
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
const chat = useChatStore()
const genResolved = useGenResolved()
const model = computed(() => deriveOverview({
  sessionKey: props.sessionKey,
  messages: props.messages,
  status: props.status,
  approvals: chat.activeApprovals,
  queued: chat.queue.length,
  agentAt: (t) => crew.attribute(props.sessionKey, t),
  isResolved: (id) => !!genResolved.get(id),
  projectId: session.value ? (session.value.projectId ?? null) : undefined,
  contextPercent: chat.activeKey === props.sessionKey ? (chat.contextUsage?.percent ?? null) : null,
  modeId: modeId.value || null,
  hasModes: crew.modes.value.length > 0,
  routinesCount: jobs.value.length,
  agent: agent.value
    ? { name: agent.value.name, noTools: agent.value.loaded && agent.value.preset.mcpMode === 'allow' && !agent.value.preset.mcpServers.length }
    : null,
}))
const needCount = computed(() => model.value.needs.length)

// ── plans (reported by SideChatInfo, which owns the routines) ──
const jobs = shallowRef<CronJob[]>([])
const nextJob = computed(() => jobs.value
  .filter((j) => j.enabled && (j.state?.nextRunAtMs ?? 0) > 0)
  .sort((a, b) => a.state!.nextRunAtMs! - b.state!.nextRunAtMs!)[0] ?? null)
const plansValue = computed(() => {
  const j = nextJob.value
  if (j) return `${j.name} · ${formatWhen(j.state!.nextRunAtMs)}`
  return jobs.value.length ? `${jobs.value.length} scheduled` : 'Nothing scheduled'
})
const tabCount = (t: Tab) => (t === 'artifacts' ? mediaCount.value : t === 'threads' ? threads.value.length : needCount.value)
const detailBack = computed(() => (selected.value && !browserPane.value && !artifactDetail.value ? 'Questions' : 'Artifacts'))

const threadInput = useTemplateRef<{ focus: () => void }>('threadInput')
const threadScroll = useTemplateRef<HTMLElement>('threadScroll')
watch(() => selected.value?.messages.length, () => {
  nextTick(() => { if (threadScroll.value) threadScroll.value.scrollTop = threadScroll.value.scrollHeight })
})

</script>

<template>
  <div class="flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-bg">
    <!-- Title + text-only tab strip -->
    <header v-if="!selected && !browserPane && !artifactDetail" class="shrink-0 border-b border-line">
      <div class="flex h-12 items-center gap-2 pr-2 pl-4">
        <h2 class="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight text-fg">Side panel</h2>
        <UiIconButton icon="lucide:x" label="Close side panel" size="sm" @click="emit('close')" />
      </div>
      <div ref="tabBar" role="tablist" aria-label="Side panel sections" class="flex w-full min-w-0 px-1" @keydown="onTabKey">
        <button
          v-for="t in TABS"
          :id="`tab-${t.value}`"
          :key="t.value"
          :data-tab="t.value"
          type="button"
          role="tab"
          :aria-selected="tab === t.value && (t.value !== 'overview' || overviewPane === 'summary')"
          :aria-controls="`panel-${t.value}`"
          :tabindex="tab === t.value ? 0 : -1"
          :aria-label="`${t.label}${tabCount(t.value) ? ` (${tabCount(t.value)})` : ''}${t.value === 'threads' && unreadCount ? ', unread replies' : ''}${t.value === 'overview' && needCount ? `, ${needCount} waiting for you` : ''}`"
          :class="[
            'relative flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 px-1 text-[13px] font-medium transition-colors focus-visible:bg-surface-2 focus-visible:outline-none',
            tab === t.value ? 'text-fg' : 'text-muted hover:text-fg',
          ]"
          @click="tab = t.value; overviewPane = 'summary'"
        >
          <span class="truncate">{{ t.label }}</span>
          <span v-if="tabCount(t.value)" class="shrink-0 text-[12px] tabular-nums text-faint">{{ tabCount(t.value) }}</span>
          <span v-if="tab === t.value && (t.value !== 'overview' || overviewPane === 'summary')" class="absolute inset-x-2 bottom-0 h-0.5 bg-accent" aria-hidden="true" />
        </button>
      </div>
    </header>

    <!-- Detail header: ‹ Artifacts / Threads, then what is open -->
    <header v-else class="flex h-12 shrink-0 items-center gap-1.5 border-b border-line pr-2 pl-2">
      <button type="button" class="press flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg" :aria-label="`Back to ${detailBack}`" @click="back">
        <Icon name="lucide:chevron-left" class="size-4" aria-hidden="true" />
        {{ detailBack }}
      </button>
      <span class="shrink-0 text-faint" aria-hidden="true">/</span>
      <h2 class="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">
        {{ artifactDetail ? 'Artifact' : browserPane ? (browser?.title || 'Browser') : selected ? titleOf(selected) : '' }}
      </h2>
      <UiMenu v-if="selected && !artifactDetail && !browserPane" :items="threadMenu" label="Question options">
        <template #trigger>
          <UiIconButton icon="lucide:ellipsis" label="Question options" size="sm" />
        </template>
      </UiMenu>
      <UiIconButton icon="lucide:x" label="Close side panel" size="sm" @click="emit('close')" />
    </header>

    <!-- Artifact detail -->
    <div v-if="artifactDetail" class="flex min-h-0 flex-1 flex-col">
      <div class="scroll-y min-h-0 flex-1 px-4 py-3">
        <p class="mb-2 truncate text-[12px] text-faint">{{ detailTitle }}</p>
        <div v-if="artifactDetail.kind === 'shot'" class="overflow-hidden rounded-md border border-line bg-surface-2">
          <img :src="artifactDetail.url" :alt="artifactDetail.title || 'Screenshot'" class="block w-full bg-surface-3 object-contain" loading="lazy" decoding="async">
        </div>
        <div v-else class="rounded-md border border-line bg-surface p-2">
          <ChatGenUi :blocks="artifactDetail.artifact.blocks" :variant="genVariant" @image="(u) => openImage(u)" @action="(t) => emit('action', t)" />
        </div>
      </div>
      <div class="flex shrink-0 flex-wrap items-center gap-2 border-t border-line px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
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
    <div
      v-if="browserPane && !artifactDetail"
      :class="browserFull
        ? 'fixed inset-0 z-[var(--z-fullscreen)] flex flex-col gap-2 overflow-hidden bg-bg p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]'
        : 'scroll-y min-h-0 flex-1 px-4 py-3'"
    >
      <div class="flex shrink-0 items-center gap-2">
        <p class="min-w-0 flex-1 truncate text-[13px] text-muted">{{ browser?.title || 'Browser' }}</p>
        <UiButton v-if="!browserFull" size="sm" variant="soft" icon="lucide:maximize-2" class="sm:hidden" @click="browserFull = true">Expand</UiButton>
        <UiButton v-else size="sm" variant="soft" icon="lucide:minimize-2" @click="browserFull = false">Back to panel</UiButton>
      </div>
      <div :class="browserFull ? 'min-h-0 flex-1 overflow-y-auto' : ''">
        <BrowserControl
          v-if="browser"
          :session-key="sessionKey"
          :session-id="handoff.state.sessionId || undefined"
          :url="browser.url"
          :reason="browser.reason"
          @session="(id: string) => { handoff.state.sessionId = id }"
          @continue="(e) => emit('action', e.message)"
          @done="(digest) => { emit('action', digest); back() }"
        />
      </div>
    </div>

    <!-- Overview: the calm helper; Crew and Plans open as views inside it -->
    <div v-show="!selected && !browserPane && !artifactDetail && tab === 'overview'" id="panel-overview" role="tabpanel" aria-labelledby="tab-overview" :class="overviewPane === 'summary' ? 'scroll-y min-h-0 flex-1' : 'flex min-h-0 flex-1 flex-col'">
      <template v-if="overviewPane !== 'summary'">
        <div class="flex h-11 shrink-0 items-center gap-1 border-b border-line px-2">
          <button type="button" class="press flex min-h-11 items-center gap-0.5 rounded-lg px-1.5 text-[13px] font-medium text-muted hover:text-fg" @click="overviewPane = 'summary'">
            <Icon name="lucide:chevron-left" class="size-4" aria-hidden="true" />Overview
          </button>
          <span class="ml-auto pr-2 text-[13px] font-medium text-fg">{{ overviewPane === 'crew' ? 'Crew' : 'Plans' }}</span>
        </div>
        <div v-if="overviewPane === 'crew'" class="scroll-y min-h-0 flex-1"><SideCrew :session-key="sessionKey" :messages="messages" /></div>
        <div v-else class="min-h-0 flex-1"><SideChatInfo :session-key="sessionKey" :last-prompt="lastPrompt" @jobs="jobs = $event" /></div>
      </template>
      <SideOverview
        v-else
        :model="model"
        :session-key="sessionKey"
        @jump="(id: string) => emit('jump', id)"
        @tab="onOverviewTab"
        @action="(t: string) => emit('action', t)"
        @image="(u: string) => openImage(u)"
        @btw="newSidechat()"
        @sources="sourcesOpen = true"
      >
        <div class="flex min-w-0 items-center gap-3">
          <template v-if="agent">
            <UiAgentAvatar :id="agent.id" :name="agent.name" :size="32" accent />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13px] font-medium text-fg">{{ agent.name }}</p>
              <p v-if="agent.role" class="truncate text-[12px] text-faint">{{ agent.role }}</p>
            </div>
            <UiButton size="sm" variant="ghost" icon="lucide:arrow-left-right" @click="overviewPane = 'crew'">Switch</UiButton>
          </template>
          <UiSkeleton v-else-if="crewLoading" class="h-8 w-full" />
          <template v-else>
            <p class="min-w-0 flex-1 text-[12px] text-faint">No crew member on this chat yet.</p>
            <UiButton size="sm" variant="ghost" icon="lucide:users-round" @click="overviewPane = 'crew'">Pick one</UiButton>
          </template>
        </div>

        <dl class="mt-4 divide-y divide-line border-y border-line text-[13px]">
          <div v-if="crew.modes.value.length" class="flex min-w-0 items-center gap-3 py-1.5">
            <dt class="w-20 shrink-0 text-faint"><label for="overview-mode">Mode</label></dt>
            <dd class="relative min-w-0 flex-1">
              <select
                id="overview-mode"
                :value="modeId"
                :disabled="settingMode"
                class="w-full cursor-pointer appearance-none truncate rounded-md bg-transparent py-1 pr-6 pl-1 text-right text-fg [text-align-last:right] hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
                @change="setMode(($event.target as HTMLSelectElement).value)"
              >
                <option v-for="o in modeOptions" :key="o.value" :value="o.value" class="bg-surface text-fg">{{ o.label }}</option>
              </select>
              <Icon name="lucide:chevrons-up-down" class="pointer-events-none absolute top-1/2 right-1 size-3.5 -translate-y-1/2 text-faint" aria-hidden="true" />
            </dd>
          </div>
          <div v-if="modelChip" class="flex min-w-0 items-center gap-3 py-2">
            <dt class="w-20 shrink-0 text-faint">Model</dt>
            <dd class="min-w-0 flex-1 truncate text-right text-muted" :title="modelChip">{{ modelChip }}</dd>
          </div>
          <div class="flex min-w-0 items-center gap-3 py-1.5">
            <dt class="w-20 shrink-0 text-faint">Project</dt>
            <dd class="min-w-0 flex-1 text-right">
              <button type="button" class="press max-w-full truncate rounded-md px-1 py-1 text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent" @click="overviewPane = 'plans'">
                <template v-if="project">{{ project.label }}</template>
                <span v-else class="text-accent">Add to a project</span>
              </button>
            </dd>
          </div>
          <div class="flex min-w-0 items-center gap-3 py-1.5">
            <dt class="w-20 shrink-0 text-faint">Routines</dt>
            <dd class="min-w-0 flex-1 text-right">
              <button type="button" class="press max-w-full truncate rounded-md px-1 py-1 text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent" @click="overviewPane = 'plans'">
                {{ plansValue }}
              </button>
            </dd>
          </div>
        </dl>
        <p v-if="modeInfo?.description" class="mt-2 text-[12px] leading-snug text-faint">{{ modeInfo.description }}</p>

        <nav aria-label="More in this chat" class="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-[12.5px]">
          <button type="button" class="press inline-flex items-center gap-1.5 rounded-md text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent" @click="tab = 'artifacts'">
            <Icon name="lucide:layout-grid" class="size-3.5 text-faint" aria-hidden="true" />Artifacts
            <span v-if="mediaCount" class="tabular-nums text-faint">{{ mediaCount }}</span>
          </button>
          <button type="button" class="press inline-flex items-center gap-1.5 rounded-md text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent" @click="tab = 'threads'">
            <Icon name="lucide:messages-square" class="size-3.5 text-faint" aria-hidden="true" />Questions
            <span v-if="threads.length" class="tabular-nums text-faint">{{ threads.length }}</span>
            <span v-if="unreadCount" class="size-1.5 rounded-pill bg-accent"><span class="sr-only">{{ unreadCount }} unread</span></span>
          </button>
          <button type="button" class="press inline-flex items-center gap-1.5 rounded-md text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent" @click="overviewPane = 'crew'">
            <Icon name="lucide:users-round" class="size-3.5 text-faint" aria-hidden="true" />Crew
          </button>
          <button type="button" class="press inline-flex items-center gap-1.5 rounded-md text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent" @click="overviewPane = 'plans'">
            <Icon name="lucide:calendar-clock" class="size-3.5 text-faint" aria-hidden="true" />Plans
            <span v-if="jobs.length" class="tabular-nums text-faint">{{ jobs.length }}</span>
          </button>
          <button
            type="button"
            class="press inline-flex items-center gap-1.5 rounded-md text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
            :aria-expanded="sourcesOpen"
            aria-controls="canvas-sources"
            @click="sourcesOpen = !sourcesOpen"
          >
            <Icon name="lucide:globe" class="size-3.5 text-faint" aria-hidden="true" />Sources
            <span v-if="sources.length" class="tabular-nums text-faint">{{ sources.length }}<template v-if="siteCount > 1"> · {{ siteCount }} sites</template></span>
          </button>
        </nav>
        <div v-if="sourcesOpen" id="canvas-sources" class="-mx-4 mt-3 border-t border-line">
          <SideSourceGroups :sources="sources" />
        </div>
      </SideOverview>
    </div>

    <!-- Artifacts: live browser, screenshots and cards -->
    <div v-show="!selected && !browserPane && !artifactDetail && tab === 'artifacts'" id="panel-artifacts" role="tabpanel" aria-labelledby="tab-artifacts" class="scroll-y min-h-0 flex-1">
      <button
        v-if="browser?.url"
        type="button"
        class="press flex w-full min-w-0 items-center gap-3 border-b border-line px-4 py-2.5 text-left hover:bg-surface-2"
        @click="openBrowser"
      >
        <Icon name="lucide:app-window" class="size-4 shrink-0 text-accent" aria-hidden="true" />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[13px] text-fg">Live browser</span>
          <span class="block truncate text-[12px] text-faint">{{ browser.title || browser.url }}</span>
        </span>
        <Icon name="lucide:chevron-right" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
      </button>
      <div v-if="mediaCount" class="grid grid-cols-2 gap-2 p-4 min-[480px]:grid-cols-3">
        <button
          v-for="item in mediaItems"
          :key="item.key"
          type="button"
          class="press relative aspect-[16/10] min-w-0 overflow-hidden rounded-md border border-line bg-surface-3 text-left hover:border-line-strong"
          :aria-label="item.kind === 'shot' ? `Open screenshot ${item.title || ''}` : `Open artifact ${artifactLabel(item.artifact)}`"
          @click="openMedia(item)"
        >
          <img v-if="item.kind === 'shot'" :src="item.url" :alt="item.title || 'Screenshot'" class="absolute inset-0 size-full object-cover" loading="lazy" decoding="async">
          <span v-else class="flex size-full flex-col justify-between bg-surface-2 p-2">
            <Icon name="lucide:square-dashed-mouse-pointer" class="size-4 text-accent" aria-hidden="true" />
            <span class="line-clamp-2 text-[11.5px] leading-snug text-fg">{{ artifactLabel(item.artifact) }}</span>
          </span>
        </button>
      </div>
      <UiEmpty
        v-else-if="!browser?.url"
        compact
        icon="lucide:layout-grid"
        title="No artifacts yet"
        text="Screenshots, cards and tables the agent makes in this chat collect here."
      />
    </div>

    <!-- Threads: sidechats -->
    <div v-show="!selected && !browserPane && !artifactDetail && tab === 'threads'" id="panel-threads" role="tabpanel" aria-labelledby="tab-threads" class="flex min-h-0 flex-1 flex-col">
      <div class="scroll-y min-h-0 flex-1">
        <template v-if="orderedThreads.length">
          <div class="px-4 pt-3.5">
            <h3 class="text-[13px] font-medium text-fg">Questions about this chat <span class="tabular-nums text-faint">{{ orderedThreads.length }}</span></h3>
            <p class="mt-0.5 text-[12px] leading-snug text-faint">Side questions that use this chat as context. They never change the conversation.</p>
          </div>
          <div class="flex items-center gap-2 pt-2 pr-2 pb-1 pl-4">
            <p class="min-w-0 flex-1 truncate text-[12px] text-faint">{{ syncOn ? 'Synced to your account' : 'On this device only' }}</p>
            <UiMenu :items="[{ label: 'Clear all questions', icon: 'lucide:eraser', danger: true, onSelect: clearAll }]" label="Question list options">
              <template #trigger>
                <UiIconButton icon="lucide:ellipsis" label="Question list options" size="sm" />
              </template>
            </UiMenu>
          </div>
          <ul class="divide-y divide-line border-y border-line">
            <li v-for="t in orderedThreads" :key="t.id" class="relative">
              <button
                type="button"
                class="press flex w-full min-w-0 flex-col gap-0.5 py-2.5 pr-11 pl-4 text-left hover:bg-surface-2"
                :aria-label="`Open question ${titleOf(t)}${unread(t) ? ', unread reply' : ''}`"
                @click="openThread(t)"
              >
                <span class="flex min-w-0 items-center gap-2">
                  <span class="min-w-0 flex-1 truncate text-[13px] text-fg" :class="unread(t) ? 'font-semibold' : 'font-medium'">{{ titleOf(t) }}</span>
                  <span v-if="unread(t)" class="size-1.5 shrink-0 rounded-pill bg-accent" aria-hidden="true" />
                  <span class="shrink-0 text-[12px] tabular-nums text-faint">{{ when(t.updatedAt) }}</span>
                </span>
                <span class="flex min-w-0 items-center gap-1.5 text-[12px] text-faint">
                  <Icon :name="t.serverKey ? 'lucide:cloud' : 'lucide:hard-drive'" class="size-3 shrink-0" aria-hidden="true" />
                  <span class="sr-only">{{ t.serverKey ? 'Synced' : 'Local' }}</span>
                  <span class="min-w-0 truncate">{{ snippetOf(t) }}</span>
                </span>
              </button>
              <UiMenu :items="cardMenu(t)" :label="`Options for ${titleOf(t)}`">
                <template #trigger>
                  <button
                    type="button"
                    class="press absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-faint hover:bg-surface-3 hover:text-fg"
                    :aria-label="`Options for ${titleOf(t)}`"
                  >
                    <Icon name="lucide:ellipsis-vertical" class="size-4" aria-hidden="true" />
                  </button>
                </template>
              </UiMenu>
            </li>
          </ul>
        </template>
        <UiEmpty
          v-else
          compact
          icon="lucide:message-circle-question"
          title="No questions yet"
          text="Ask about anything in this chat. Side questions never change the conversation."
        />
      </div>

      <div class="shrink-0 border-t border-line px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <form class="flex items-center gap-2" @submit.prevent="startNewFromInput">
          <UiInput
            v-model="newText"
            placeholder="Ask a side question about this chat…"
            icon="lucide:message-circle-question"
            aria-label="Ask a side question about this chat"
            class="min-w-0 flex-1"
          />
          <UiButton type="submit" size="sm" variant="soft" icon="lucide:plus">New</UiButton>
        </form>
        <p class="mt-1.5 text-[12px] text-faint">{{ syncOn ? 'New questions are saved to your account' : 'Saved on this device only' }} · ephemeral replies</p>
      </div>
    </div>

    <!-- Sidechat thread -->
    <div v-if="selected && !browserPane && !artifactDetail" class="flex min-h-0 flex-1 flex-col">
      <div ref="threadScroll" class="scroll-y min-h-0 flex-1">
        <div class="flex flex-col gap-2 px-4 py-3">
          <details v-if="selected.context" class="rounded-md border border-line bg-surface-2/40 px-3 py-2">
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
            <ChatSideThreadBubble v-for="(m, i) in selected.messages" :key="i" :role="m.role" :text="m.text" :streaming="m.streaming" @image="onBubbleImage" />
            <div v-if="asking" class="flex items-center gap-2 self-start rounded-2xl border border-line bg-surface-2/60 px-3 py-2 text-[13px] text-muted">
              <UiSpinner :size="14" />
              Processing…
            </div>
          </template>
          <UiEmpty
            v-else
            compact
            icon="lucide:message-circle-question"
            title="Ask on the side"
            text="This side question never changes the conversation. Ask a follow-up — the thread remembers what came before."
          />
        </div>
      </div>

      <div class="shrink-0 border-t border-line px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <form class="flex items-center gap-2" @submit.prevent="sendFromComposer">
          <UiInput
            ref="threadInput"
            v-model="threadText"
            :placeholder="asking ? 'Waiting for an answer…' : 'Ask on the side…'"
            icon="lucide:message-circle-question"
            aria-label="Ask on the side"
            :disabled="asking"
            class="min-w-0 flex-1"
          />
          <UiButton type="submit" size="sm" variant="solid" icon="lucide:send" :loading="asking" :disabled="!threadText.trim()">
            Ask
          </UiButton>
        </form>
        <div class="mt-1.5 flex items-center justify-between gap-2">
          <span class="min-w-0 truncate text-[12px] text-faint">Not saved · ephemeral</span>
          <UiBadge icon="lucide:eye-off">not in history</UiBadge>
        </div>
      </div>
    </div>

    <UiDialog v-model:open="renaming.open" title="Rename question" description="Only the card title changes.">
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
