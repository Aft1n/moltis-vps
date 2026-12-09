<script setup lang="ts">
// Compact scrollback terminal: same WebSocket protocol as the native xterm page, no xterm dependency.
interface TerminalWindow { id: string; index: number; name: string; active: boolean }
interface TerminalMessage {
  type?: string
  data?: string
  encoding?: string
  text?: string
  level?: string
  error?: string
  windowId?: string
  windows?: unknown[]
  activeWindowId?: string
  available?: boolean
  persistenceEnabled?: boolean
  persistenceAvailable?: boolean
  tmuxInstallCommand?: string
  user?: string
}

const toast = useToast()
const output = ref('')
const status = ref('Connecting…')
const statusLevel = ref<'ok' | 'error' | ''>('')
const available = ref(false)
const persistence = ref(false)
const user = ref('')
const tmuxCommand = ref('')
const activeWindow = ref<string | null>(null)
const windows = ref<TerminalWindow[]>([])
const containers = ref<string[]>([])
const container = ref('')
const draft = ref('')
const size = ref('—×—')
const stick = ref(true)

const outEl = useTemplateRef<HTMLElement>('out')
const inputEl = useTemplateRef<{ focus: () => void }>('input')

let ws: WebSocket | null = null
let reconnectTimer: number | undefined
let pollTimer: number | undefined
let resizeTimer: number | undefined
let disposed = false
let lastCols = 0
let lastRows = 0

const MAX_CHARS = 60_000
const STRIP_ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b\([0-9A-Za-z]|\x1b[@-_]/g

function append(text: string) {
  if (!text) return
  output.value += text
  if (output.value.length > MAX_CHARS) output.value = output.value.slice(output.value.length - MAX_CHARS)
}

function writeChunk(m: TerminalMessage) {
  let text = ''
  if (m.encoding === 'base64' && m.data) {
    try {
      const bytes = Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0))
      text = new TextDecoder().decode(bytes)
    } catch { return }
  } else text = m.data ?? ''
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(STRIP_ANSI, '')
  append(text)
  if (stick.value) nextTick(() => { if (outEl.value) outEl.value.scrollTop = outEl.value.scrollHeight })
}

function send(payload: Record<string, unknown>): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false
  ws.send(JSON.stringify(payload))
  return true
}

function wsUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const params = new URLSearchParams()
  if (persistence.value && activeWindow.value) params.set('window', activeWindow.value)
  if (container.value) params.set('container', container.value)
  const query = params.toString()
  return `${proto}//${location.host}/api/terminal/ws${query ? `?${query}` : ''}`
}

function connect() {
  clearTimeout(reconnectTimer)
  closeSocket()
  if (disposed) return
  available.value = false
  status.value = 'Connecting…'
  statusLevel.value = ''
  const socket = new WebSocket(wsUrl())
  ws = socket
  socket.onopen = () => setStatus('Terminal connected.', 'ok')
  socket.onmessage = (ev) => {
    let m: TerminalMessage
    try { m = JSON.parse(ev.data as string) } catch { return }
    handle(m)
  }
  socket.onclose = () => {
    if (ws === socket) ws = null
    available.value = false
    if (disposed) return
    setStatus('Disconnected — reconnecting…', 'error')
    clearInterval(pollTimer)
    pollTimer = undefined
    reconnectTimer = window.setTimeout(connect, 800)
  }
}

function closeSocket() {
  if (!ws) return
  const old = ws
  ws = null
  old.onopen = null
  old.onmessage = null
  old.onerror = null
  old.onclose = null
  old.close()
}

function setStatus(text: string, level: 'ok' | 'error' | '' = '') {
  status.value = text
  statusLevel.value = level
}

function handle(m: TerminalMessage) {
  switch (m.type) {
    case 'ready': {
      const ready = m
      available.value = ready.available === true
      persistence.value = ready.persistenceEnabled === true
      user.value = ready.user ?? ''
      tmuxCommand.value = ready.tmuxInstallCommand ?? ''
      if (ready.activeWindowId) activeWindow.value = ready.activeWindowId
      setStatus(available.value ? (persistence.value ? 'Connected to a persistent shell.' : 'Connected to a host shell.') : 'Host shell unavailable.', available.value ? 'ok' : 'error')
      if (persistence.value) startWindowsPoll()
      else { clearInterval(pollTimer); pollTimer = undefined }
      sendSize(true)
      break
    }
    case 'output':
      writeChunk(m)
      break
    case 'active_window':
      if (m.windowId) { activeWindow.value = m.windowId; refreshWindows() }
      break
    case 'status':
      setStatus(m.text ?? '', m.level === 'error' ? 'error' : 'ok')
      break
    case 'error':
      setStatus(m.error ?? 'Terminal error', 'error')
      break
  }
}

function sendSize(force = false) {
  const el = outEl.value
  if (!el) return
  const cols = Math.max(20, Math.floor(el.clientWidth / 7.2))
  const rows = Math.max(6, Math.floor(el.clientHeight / 17))
  size.value = `${cols}×${rows}`
  if (!force && cols === lastCols && rows === lastRows) return
  lastCols = cols
  lastRows = rows
  send({ type: 'resize', cols, rows })
}

function measure() {
  clearTimeout(resizeTimer)
  resizeTimer = window.setTimeout(() => sendSize(), 120)
}

function sendInput(data: string) {
  if (!available.value) { toast.error('Terminal not available'); return }
  if (!send({ type: 'input', data })) { toast.error("Connection lost", 'Reconnecting…') }
}

function submitCommand() {
  if (!draft.value.trim()) return
  sendInput(`${draft.value}\r`)
  draft.value = ''
  stick.value = true
  nextTick(() => inputEl.value?.focus())
}

function control(action: 'ctrl_c' | 'clear' | 'restart') {
  if (action === 'clear') output.value = ''
  send({ type: 'control', action })
}

async function fetchWindows() {
  const r = await fetch('/api/terminal/windows', { headers: { Accept: 'application/json' } })
  if (!r.ok) return
  const p = await r.json() as { windows?: unknown[]; activeWindowId?: string; available?: boolean }
  windows.value = (Array.isArray(p.windows) ? p.windows : [])
    .map((raw) => {
      const w = raw as Record<string, unknown>
      const id = typeof w.id === 'string' ? w.id : ''
      const index = typeof w.index === 'number' ? w.index : -1
      return id && index >= 0 ? { id, index, name: typeof w.name === 'string' ? w.name : '', active: w.active === true } : null
    })
    .filter((w): w is TerminalWindow => w !== null)
    .sort((a, b) => a.index - b.index)
  if (p.activeWindowId) activeWindow.value = p.activeWindowId
  persistence.value = p.available === true
  if (!persistence.value) { clearInterval(pollTimer); pollTimer = undefined }
}

async function refreshWindows() {
  if (!persistence.value) return
  try { await fetchWindows() } catch { /* transient */ }
}

function startWindowsPoll() {
  clearInterval(pollTimer)
  pollTimer = window.setInterval(refreshWindows, 2000)
  refreshWindows()
}

function switchWindow(id: string) {
  if (id === activeWindow.value) return
  activeWindow.value = id
  persistence.value = true
  if (!send({ type: 'switch_window', window: id })) connect()
}

async function newTab() {
  try {
    const r = await fetch('/api/terminal/windows', { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: '{}' })
    const p = await r.json() as { window?: { id?: string }; windowId?: string }
    const id = p.window?.id ?? p.windowId ?? null
    if (id) activeWindow.value = id
    await refreshWindows()
    connect()
  } catch { toast.error("Couldn't create a tab") }
}

async function fetchContainers() {
  try {
    const r = await fetch('/api/sandbox/containers')
    if (!r.ok) return
    const data = await r.json() as { containers?: unknown[] }
    containers.value = (data.containers ?? []).flatMap((c) => {
      if (!c || typeof c !== 'object') return []
      const name = 'name' in c && typeof c.name === 'string' ? c.name : ''
      const state = 'state' in c && typeof c.state === 'string' ? c.state : ''
      return name && state === 'running' ? [name] : []
    })
  } catch { /* optional */ }
}

watch(container, () => connect())

async function copyTmux() {
  try { await navigator.clipboard.writeText(tmuxCommand.value); toast.success('Command copied') } catch { toast.error('Clipboard unavailable') }
}

function onScroll() {
  const el = outEl.value
  if (!el) return
  stick.value = el.scrollHeight - el.scrollTop - el.clientHeight < 40
}

const windowLabel = (w: TerminalWindow) => `${w.index}: ${w.name.trim() || 'shell'}`

onMounted(() => {
  connect()
  fetchContainers()
  useResizeObserver(outEl, measure)
  measure()
})
onBeforeUnmount(() => {
  disposed = true
  clearTimeout(reconnectTimer)
  clearInterval(pollTimer)
  clearTimeout(resizeTimer)
  closeSocket()
})
</script>

<template>
  <UiPage title="Terminal" subtitle="A real shell on the host, streamed to your browser." icon="lucide:square-terminal" back="/advanced" wide>
    <template #actions>
      <UiButton :icon="available ? 'lucide:unplug' : 'lucide:plug'" @click="connect">{{ available ? 'Reconnect' : 'Connect' }}</UiButton>
      <UiIconButton icon="lucide:trash-2" label="Clear view" variant="soft" @click="output = ''" />
    </template>

    <div class="flex flex-wrap items-center gap-2">
      <UiBadge :tone="available ? 'success' : 'danger'" dot>{{ available ? 'Connected' : 'Offline' }}</UiBadge>
      <span :class="['text-xs', statusLevel === 'error' ? 'text-danger' : 'text-muted']">{{ status }}</span>
      <span class="text-xs text-faint tabular-nums">{{ size }}</span>
      <span v-if="user" class="text-xs text-faint">as {{ user }}</span>
      <div class="ml-auto flex flex-wrap items-center gap-1.5">
        <UiButton size="sm" variant="ghost" :disabled="!available" @click="control('ctrl_c')">Ctrl+C</UiButton>
        <UiButton size="sm" variant="ghost" @click="control('clear')">Clear</UiButton>
        <UiButton size="sm" variant="ghost" :disabled="!available" @click="control('restart')">Restart</UiButton>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <UiSelect v-model="container" class="w-48" :options="[{ value: '', label: 'Host shell' }, ...containers.map((c) => ({ value: c, label: `📦 ${c}` }))]" />
      <div v-if="persistence" class="no-scrollbar flex items-center gap-1 overflow-x-auto">
        <button v-for="w in windows" :key="w.id" type="button" :class="['press h-8 shrink-0 rounded-pill border px-2.5 text-xs', w.id === activeWindow ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:text-fg']" @click="switchWindow(w.id)">
          {{ windowLabel(w) }}
        </button>
        <UiIconButton icon="lucide:plus" label="New tab" size="sm" variant="ghost" @click="newTab" />
      </div>
      <span v-else-if="available" class="text-xs text-faint">Ephemeral shell — install tmux for persistent tabs.</span>
    </div>

    <div v-if="tmuxCommand && !persistence" class="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-2/60 px-3 py-2 text-xs">
      <span class="text-muted">Persistent sessions:</span>
      <code class="min-w-0 flex-1 truncate font-mono text-fg">{{ tmuxCommand }}</code>
      <UiButton size="sm" variant="ghost" @click="sendInput(`${tmuxCommand}\n`)">Run</UiButton>
      <UiButton size="sm" variant="ghost" icon="lucide:copy" @click="copyTmux">Copy</UiButton>
    </div>

    <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-surface">
      <pre ref="out" class="scroll-y min-h-64 flex-1 overflow-x-hidden bg-bg p-3.5 font-mono text-[12px] leading-[1.45] whitespace-pre-wrap break-all text-fg" aria-live="polite" @scroll="onScroll">{{ output || 'Waiting for terminal output…' }}</pre>
      <form class="flex items-center gap-2 border-t border-line bg-surface-2/60 p-2" @submit.prevent="submitCommand">
        <Icon name="lucide:chevron-right" class="ml-1 size-4 shrink-0 text-accent" aria-hidden="true" />
        <UiInput ref="input" v-model="draft" placeholder="Type a command and press Enter…" class="flex-1" :disabled="!available" autocomplete="off" autocapitalize="off" spellcheck="false" @keydown.enter.prevent="submitCommand" />
        <UiButton variant="solid" size="sm" type="submit" icon="lucide:corner-down-left" :disabled="!available" aria-label="Send">Run</UiButton>
      </form>
    </div>
    <p class="text-xs text-faint">Single-line scrollback. Use Ctrl+C, Clear and Restart above; tmux tabs appear when persistence is available.</p>
  </UiPage>
</template>
