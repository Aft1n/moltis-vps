<script setup lang="ts">
// Canvas: one chronological stream of what the agent saw and made, plus device-local
// sidechats you can step into without leaving. Nothing here talks to the main session.
import type { ChatMessage } from '~/api/chat'
import { errMsg } from '~/api/shared'
import { deriveActivity, deriveArtifacts, type ActivityScreenshot, type ActivitySource, type ActivityStatus, type SideArtifact } from '~/utils/activity'
import { useBrowserHandoff } from '~/composables/useBrowserHandoff'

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

// ── device-local sidechats ──
interface BtwMsg { role: 'user' | 'assistant'; text: string; at: number }
interface BtwThread { id: string; title: string; createdAt: number; updatedAt: number; readAt: number; messages: BtwMsg[] }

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
        messages: (t.messages as BtwMsg[]).filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.text === 'string'),
      }))
  } catch {
    return []
  }
}

const threads = ref<BtwThread[]>(load())
const selectedId = ref('')
const selected = computed(() => threads.value.find((t) => t.id === selectedId.value) || null)
const browserPane = ref(false)
const infoPane = ref(false)
const handoff = useBrowserHandoff()
// Watch the request object, not its url: reopening the same bot-wall page must
// switch back to the pane even though the address string did not change.
watch(() => props.browser, (request) => {
  if (!request?.url) return
  browserPane.value = true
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

function titleOf(t: BtwThread) {
  return t.title || (t.messages[0]?.text.slice(0, 30) ?? '') || 'New sidechat'
}
function snippetOf(t: BtwThread) {
  const m = t.messages.at(-1)
  return m ? m.text.replace(/\s+/g, ' ').slice(0, 90) : 'No messages yet'
}
function unread(t: BtwThread) {
  const last = t.messages.at(-1)
  return !!last && last.role === 'assistant' && last.at > t.readAt
}
function markRead(t: BtwThread) {
  if (t.readAt < t.updatedAt) t.readAt = Date.now()
}

function newThread(): BtwThread {
  const now = Date.now()
  const t: BtwThread = { id: `t${now}${Math.random().toString(36).slice(2, 6)}`, title: '', createdAt: now, updatedAt: now, readAt: 0, messages: [] }
  threads.value.push(t)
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
    const res = await rpc<{ text?: string } | string>('chat.send_sync', {
      text: promptFor(prior, q),
      _ephemeral: true,
      _tool_policy: { deny: ['*'] },
      _session_key: props.sessionKey,
    }, 300_000)
    if (pending.get(thread.id) !== token) return
    const answer = (typeof res === 'string' ? res : res?.text) || '(no response)'
    thread.messages.push({ role: 'assistant', text: answer, at: Date.now() })
    thread.updatedAt = Date.now()
    if (selectedId.value === thread.id) thread.readAt = Date.now()
  } catch (e) {
    if (pending.get(thread.id) === token) toast.error("Couldn't ask", errMsg(e))
  } finally {
    if (pending.get(thread.id) === token) pending.delete(thread.id)
  }
}

function openThread(t: BtwThread) {
  browserPane.value = false
  infoPane.value = false
  selectedId.value = t.id
  markRead(t)
  nextTick(() => threadInput.value?.focus())
}
function newSidechat(q = '') {
  const t = newThread()
  browserPane.value = false
  infoPane.value = false
  selectedId.value = t.id
  if (q.trim()) void send(t, q)
  else nextTick(() => threadInput.value?.focus())
}
function backToCanvas() {
  selectedId.value = ''
  browserPane.value = false
  infoPane.value = false
}
const newText = ref('')
const threadText = ref('')
function startNewFromInput() {
  const q = newText.value.trim()
  newText.value = ''
  newSidechat(q)
}
function openInfo() {
  browserPane.value = false
  selectedId.value = ''
  infoPane.value = true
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
  if (t) { t.title = renaming.value.trim().slice(0, 40); t.updatedAt = Date.now() }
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
  threads.value = []
  selectedId.value = ''
}
const threadMenu = computed(() => [
  { label: 'Rename sidechat', icon: 'lucide:pencil', onSelect: () => selected.value && startRename(selected.value) },
  { label: 'Delete sidechat', icon: 'lucide:trash-2', danger: true, onSelect: () => selected.value && removeThread(selected.value) },
  'divider' as const,
  { label: 'Clear all sidechats', icon: 'lucide:eraser', danger: true, onSelect: clearAll },
])

// ── business from the chat timeline ──
const activity = computed(() => deriveActivity(props.messages))
const artifacts = computed(() => deriveArtifacts(props.messages))
const genVariant = ref<'native' | 'a2ui'>('native')
onMounted(() => {
  try { genVariant.value = localStorage.getItem('moltis-genui') === 'a2ui' ? 'a2ui' : 'native' }
  catch { /* private mode */ }
})

type Row =
  | { kind: 'artifact'; key: string; at: number; artifact: SideArtifact }
  | { kind: 'shot'; key: string; at: number; shot: ActivityScreenshot }
  | { kind: 'file'; key: string; at: number; name: string; url: string }
  | { kind: 'source'; key: string; at: number; source: ActivitySource }
  | { kind: 'sidechat'; key: string; at: number; thread: BtwThread }

const files = computed(() => {
  const out: { name: string; url: string; at: number }[] = []
  for (const m of props.messages) {
    for (const doc of m.documents ?? []) if (doc.url) out.push({ name: doc.name || doc.url, url: doc.url, at: m.createdAt })
  }
  return out
})

const stream = computed<Row[]>(() => {
  const rows: Row[] = []
  for (const a of artifacts.value) rows.push({ kind: 'artifact', key: `a:${a.id}`, at: a.at, artifact: a })
  for (const s of activity.value.screenshots) rows.push({ kind: 'shot', key: `s:${s.url}`, at: s.at ?? 0, shot: s })
  for (const f of files.value) rows.push({ kind: 'file', key: `f:${f.url}`, at: f.at, name: f.name, url: f.url })
  // The stream stays scannable; the Chat info panel holds the full, grouped list.
  for (const s of activity.value.sources.slice(0, 8)) rows.push({ kind: 'source', key: `u:${s.url}`, at: s.at ?? 0, source: s })
  for (const t of threads.value) rows.push({ kind: 'sidechat', key: `t:${t.id}`, at: t.updatedAt, thread: t })
  return rows.sort((a, b) => b.at - a.at)
})
const empty = computed(() => !stream.value.length)
const lastPrompt = computed(() => {
  const m = props.messages.findLast((x) => x.role === 'user' && x.text.trim())
  return m?.text.trim() || ''
})

const live = computed(() => !!activity.value.current || props.status.thinking || props.status.replying)
const orbState = computed(() => (props.status.thinking ? 'thinking' : props.status.replying ? 'speaking' : 'idle'))
const statusLabel = computed(() => (props.status.thinking ? 'Thinking' : props.status.replying ? 'Working' : 'Idle'))
const liveLabel = computed(() => {
  const name = activity.value.current?.name || ''
  if (/^browser/.test(name)) return 'Browsing…'
  if (/web_search|search_web/.test(name)) return 'Searching…'
  if (/web_fetch|fetch_url|read_url/.test(name)) return 'Reading…'
  if (/^exec|^bash|^shell|^process/.test(name)) return 'Running a command…'
  if (/write_file|edit|patch/.test(name)) return 'Editing files…'
  if (/image|draw/.test(name)) return 'Making an image…'
  if (activity.value.current) return `${activity.value.current.label}…`
  return props.status.thinking ? 'Thinking…' : 'Working…'
})

function iconFor(status: ActivityStatus): string {
  return { running: 'lucide:loader-circle', ok: 'lucide:check', error: 'lucide:circle-x', rejected: 'lucide:ban' }[status]
}
function toneFor(status: ActivityStatus): string {
  return { running: 'text-accent', ok: 'text-success', error: 'text-danger', rejected: 'text-warning' }[status]
}
function badgeClass(kind: Row['kind']) {
  if (kind === 'source') return 'bg-info-soft text-info'
  if (kind === 'sidechat') return 'bg-surface-3 text-fg'
  return 'bg-accent-soft text-accent'
}
function badgeLabel(kind: Row['kind']) {
  return kind === 'source' ? 'Source' : kind === 'sidechat' ? 'Sidechat' : 'Artifact'
}
function artifactLabel(a: SideArtifact) {
  const b = a.blocks[0]
  const type = b?.type || 'artifact'
  const title = b?.title || b?.label || ''
  return title ? `${type} · ${title}` : `${type}${a.blocks.length > 1 ? ` +${a.blocks.length - 1}` : ''}`
}
function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url }
}
function pathOf(url: string): string {
  try {
    const u = new URL(url)
    return u.pathname === '/' && !u.search ? '' : u.pathname + u.search
  } catch { return '' }
}
function when(at?: number): string {
  if (!at) return ''
  const d = new Date(at)
  if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

const allShots = computed(() => activity.value.screenshots.map((s) => ({ url: s.url, name: s.title })))
function openImage(url: string) {
  emit('image', url, allShots.value)
}
const { copy } = useClipboard({ copiedDuring: 1600, legacy: true })
async function copyJson(raw: string) {
  try {
    await copy(raw)
    toast.success('Artifact copied', 'The JSON is on your clipboard.')
  } catch {
    toast.error("Couldn't copy the artifact")
  }
}
function focusNewInput() {
  newInput.value?.focus()
}

const newInput = useTemplateRef<{ focus: () => void }>('newInput')
const threadInput = useTemplateRef<{ focus: () => void }>('threadInput')
const threadScroll = useTemplateRef<HTMLElement>('threadScroll')
watch(() => selected.value?.messages.length, () => {
  nextTick(() => { if (threadScroll.value) threadScroll.value.scrollTop = threadScroll.value.scrollHeight })
})
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-surface/40">
    <!-- Timeline header -->
    <header v-if="!selected && !browserPane && !infoPane" class="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
      <UiOrb :state="orbState" :size="30" />
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-2">
          <h2 class="text-[15px] font-semibold tracking-tight text-fg">Canvas</h2>
          <UiBadge :tone="status.thinking || status.replying ? 'accent' : 'neutral'" dot>{{ statusLabel }}</UiBadge>
        </div>
        <p class="truncate text-xs text-faint">{{ activity.current?.label || 'What it saw, made and asked' }}</p>
      </div>
      <UiIconButton icon="lucide:info" label="Chat info" size="sm" @click="openInfo" />
      <UiMenu :items="[{ label: 'Clear all sidechats', icon: 'lucide:eraser', danger: true, onSelect: clearAll }]" label="Canvas options">
        <template #trigger>
          <UiIconButton icon="lucide:ellipsis" label="Canvas options" size="sm" />
        </template>
      </UiMenu>
      <UiIconButton icon="lucide:x" label="Close Canvas" size="sm" @click="emit('close')" />
    </header>

    <!-- Chat info header: ‹ Canvas / Chat info -->
    <header v-else-if="infoPane" class="flex items-center gap-1.5 border-b border-line px-2 py-2.5">
      <button
        type="button"
        class="press -ml-0.5 flex shrink-0 items-center gap-1 rounded-pill px-2 py-1 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg"
        aria-label="Back to Canvas"
        @click="backToCanvas"
      >
        <Icon name="lucide:chevron-left" class="size-4" aria-hidden="true" />
        Canvas
      </button>
      <span class="shrink-0 text-faint" aria-hidden="true">/</span>
      <h2 class="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">Chat info</h2>
      <UiIconButton icon="lucide:x" label="Close Canvas" size="sm" @click="emit('close')" />
    </header>

    <!-- Browser header: ‹ Canvas / page -->
    <header v-else-if="browserPane" class="flex items-center gap-1.5 border-b border-line px-2 py-2.5">
      <button
        type="button"
        class="press -ml-0.5 flex shrink-0 items-center gap-1 rounded-pill px-2 py-1 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg"
        aria-label="Back to Canvas"
        @click="backToCanvas"
      >
        <Icon name="lucide:chevron-left" class="size-4" aria-hidden="true" />
        Canvas
      </button>
      <span class="shrink-0 text-faint" aria-hidden="true">/</span>
      <h2 class="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">{{ browser?.title || hostOf(browser?.url || '') }}</h2>
      <UiIconButton icon="lucide:x" label="Close Canvas" size="sm" @click="emit('close')" />
    </header>

    <!-- Sidechat header: ‹ Canvas / title -->
    <header v-else class="flex items-center gap-1.5 border-b border-line px-2 py-2.5">
      <button
        type="button"
        class="press -ml-0.5 flex shrink-0 items-center gap-1 rounded-pill px-2 py-1 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg"
        aria-label="Back to Canvas"
        @click="backToCanvas"
      >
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

    <!-- Chat info -->
    <div v-if="infoPane" class="min-h-0 flex-1">
      <SideChatInfo
        :session-key="sessionKey"
        :sources="activity.sources"
        :screenshots="activity.screenshots"
        :artifacts="artifacts"
        :last-prompt="lastPrompt"
        @image="(url, all) => emit('image', url, all)"
        @close="emit('close')"
      />
    </div>

    <!-- Browser pane -->
    <div v-else-if="browserPane" class="scroll-y min-h-0 flex-1 px-3 py-3">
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

    <!-- Timeline -->
    <div v-else-if="!selected" class="flex min-h-0 flex-1 flex-col">
      <div class="scroll-y min-h-0 flex-1 px-3 py-3">
        <div class="flex flex-col gap-2">
          <button
            type="button"
            class="press flex min-w-0 items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-2.5 py-2 text-left transition-colors hover:border-line-strong hover:bg-surface-3"
            aria-label="Open Chat info"
            @click="openInfo"
          >
            <Icon name="lucide:info" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
            <span class="min-w-0 flex-1 truncate text-[12.5px] font-medium text-fg">Chat info</span>
            <span class="shrink-0 text-[10.5px] tabular-nums text-faint">{{ activity.sources.length }} sources · {{ activity.screenshots.length + artifacts.length }} media</span>
            <Icon name="lucide:chevron-right" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
          </button>

          <div v-if="live" class="flex items-center gap-2 rounded-2xl border border-accent/30 bg-accent-soft/30 px-3 py-2">
            <UiSpinner :size="14" />
            <span class="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{{ liveLabel }}</span>
            <span class="shrink-0 text-[11px] tabular-nums text-faint">{{ activity.steps.length }} steps</span>
          </div>

          <template v-for="row in stream" :key="row.key">
            <!-- artifact: generative UI -->
            <UiCard v-if="row.kind === 'artifact'" :padded="false" class="overflow-hidden">
              <div class="flex items-center gap-2 border-b border-line bg-surface-2/50 px-2.5 py-1.5">
                <span :class="['shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase', badgeClass(row.kind)]">{{ badgeLabel(row.kind) }}</span>
                <span class="min-w-0 flex-1 truncate text-[12px] text-fg">{{ artifactLabel(row.artifact) }}</span>
                <span class="shrink-0 text-[10.5px] text-faint">{{ when(row.at) }}</span>
                <button type="button" class="press shrink-0 rounded-pill px-2 py-1 text-[10.5px] font-semibold text-accent hover:bg-surface-3" @click="copyJson(row.artifact.raw)">Copy JSON</button>
              </div>
              <div class="scroll-y max-h-[20rem] px-1.5 py-1.5">
                <ChatGenUi :blocks="row.artifact.blocks" :variant="genVariant" @image="(u) => openImage(u)" @action="(t) => emit('action', t)" />
              </div>
            </UiCard>

            <!-- artifact: screenshot -->
            <div v-else-if="row.kind === 'shot'" class="overflow-hidden rounded-2xl border border-line bg-surface-2/50">
              <div class="flex items-center gap-2 border-b border-line px-2.5 py-1.5">
                <span :class="['shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase', badgeClass(row.kind)]">{{ badgeLabel(row.kind) }}</span>
                <span class="min-w-0 flex-1 truncate text-[12px] text-fg">{{ row.shot.title || 'Screenshot' }}</span>
                <span class="shrink-0 text-[10.5px] text-faint">{{ when(row.at) }}</span>
                <button type="button" class="press shrink-0 rounded-pill px-2 py-1 text-[10.5px] font-semibold text-accent hover:bg-surface-3" @click="openImage(row.shot.url)">Open</button>
              </div>
              <button type="button" class="block w-full" :aria-label="`Open screenshot ${row.shot.title || ''}`" @click="openImage(row.shot.url)">
                <img :src="row.shot.url" :alt="row.shot.title || 'Screenshot'" class="block max-h-72 w-full bg-surface-3 object-contain" loading="lazy" decoding="async">
              </button>
            </div>

            <!-- artifact: file -->
            <a
              v-else-if="row.kind === 'file'"
              :href="row.url"
              target="_blank"
              rel="noopener noreferrer"
              class="press group flex min-w-0 items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-2.5 py-2 transition-colors hover:border-line-strong hover:bg-surface-3"
            >
              <span :class="['shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase', badgeClass(row.kind)]">{{ badgeLabel(row.kind) }}</span>
              <Icon name="lucide:file" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate text-[12.5px] text-fg">{{ row.name }}</span>
              <span class="shrink-0 text-[10.5px] text-faint">{{ when(row.at) }}</span>
              <span class="shrink-0 text-[11px] font-semibold text-accent">Open</span>
            </a>

            <!-- source: page the agent visited -->
            <a
              v-else-if="row.kind === 'source'"
              :href="row.source.url"
              target="_blank"
              rel="noopener noreferrer"
              class="press group flex min-w-0 items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-2.5 py-2 transition-colors hover:border-line-strong hover:bg-surface-3"
            >
              <span :class="['shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase', badgeClass(row.kind)]">{{ badgeLabel(row.kind) }}</span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-[12.5px] text-fg">{{ row.source.title || hostOf(row.source.url) }}</span>
                <span class="block truncate text-[10.5px] text-faint">{{ hostOf(row.source.url) }}{{ pathOf(row.source.url) }}</span>
              </span>
              <span class="shrink-0 text-[10.5px] text-faint">{{ when(row.at) }}</span>
              <span class="shrink-0 text-[11px] font-semibold text-accent">Open</span>
            </a>

            <!-- sidechat card -->
            <button
              v-else
              type="button"
              class="press flex min-w-0 flex-col gap-1 rounded-xl border border-line bg-surface-2/50 px-2.5 py-2 text-left transition-colors hover:border-line-strong hover:bg-surface-3"
              :aria-label="`Open sidechat ${titleOf(row.thread)}`"
              @click="openThread(row.thread)"
            >
              <span class="flex min-w-0 items-center gap-2">
                <span :class="['shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase', badgeClass(row.kind)]">{{ badgeLabel(row.kind) }}</span>
                <span class="min-w-0 flex-1 truncate text-[13px] font-medium text-fg">{{ titleOf(row.thread) }}</span>
                <span v-if="unread(row.thread)" class="size-1.5 shrink-0 rounded-pill bg-accent"><span class="sr-only">Unread</span></span>
                <span class="shrink-0 text-[10.5px] text-faint">{{ when(row.at) }}</span>
                <Icon name="lucide:chevron-right" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
              </span>
              <span class="min-w-0 truncate pl-0.5 text-[11.5px] text-faint">{{ snippetOf(row.thread) }}</span>
            </button>
          </template>

          <UiEmpty
            v-if="empty"
            compact
            icon="lucide:layers"
            title="Nothing on the canvas yet"
            text="Artifacts and sidechats from this chat will appear here as the agent works and as you ask."
          >
            <template #action>
              <UiButton size="sm" variant="soft" icon="lucide:plus" @click="focusNewInput()">New sidechat</UiButton>
            </template>
          </UiEmpty>

          <details v-if="activity.steps.length" class="rounded-2xl border border-line bg-surface-2/40">
            <summary class="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[12px] text-muted">
              <Icon name="lucide:chevron-right" class="chev size-4 shrink-0 text-faint" aria-hidden="true" />
              <span class="min-w-0 flex-1">Show activity ({{ activity.steps.length }} step{{ activity.steps.length === 1 ? '' : 's' }})</span>
            </summary>
            <div class="divide-y divide-line border-t border-line">
              <div v-for="s in activity.steps" :key="s.id" class="flex min-h-11 items-center gap-2.5 px-3 py-2">
                <span class="grid size-6 shrink-0 place-items-center">
                  <UiSpinner v-if="s.status === 'running'" :size="13" />
                  <Icon v-else :name="iconFor(s.status)" :class="['size-4', toneFor(s.status)]" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1 truncate text-[13px] text-fg">{{ s.label }}</span>
                <span class="max-w-24 shrink-0 truncate font-mono text-[11px] text-faint">{{ s.toolName }}</span>
              </div>
            </div>
          </details>
        </div>
      </div>

      <div class="shrink-0 border-t border-line px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        <form class="flex items-center gap-2" @submit.prevent="startNewFromInput">
          <UiInput
            ref="newInput"
            v-model="newText"
            placeholder="Start a sidechat…"
            icon="lucide:message-circle-question"
            class="min-w-0 flex-1"
          />
          <UiButton type="submit" size="sm" variant="soft" icon="lucide:plus">
            New sidechat
          </UiButton>
        </form>
        <p class="mt-1.5 px-1 text-[10.5px] text-faint">Sidechats stay on this device · ephemeral</p>
      </div>
    </div>

    <!-- Sidechat inside the dock -->
    <div v-else class="flex min-h-0 flex-1 flex-col">
      <div ref="threadScroll" class="scroll-y min-h-0 flex-1">
        <div class="flex flex-col gap-2 px-3 py-3">
          <template v-if="selected.messages.length">
            <div
              v-for="(m, i) in selected.messages"
              :key="i"
              :class="[
                'max-w-[92%] rounded-2xl px-3 py-2 text-[13.5px] leading-relaxed whitespace-pre-wrap',
                m.role === 'user'
                  ? 'self-end rounded-br-md border border-accent/20 bg-accent-soft/60 text-fg'
                  : 'self-start rounded-bl-md border border-line bg-surface-2/60 text-muted',
              ]"
            >
              {{ m.text }}
            </div>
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

<style scoped>
details[open] .chev { transform: rotate(90deg); }
.chev { transition: transform 0.2s var(--ease-out); }
@media (prefers-reduced-motion: reduce) { .chev { transition: none; } }
</style>
