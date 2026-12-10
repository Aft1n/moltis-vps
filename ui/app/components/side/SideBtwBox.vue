<script setup lang="ts">
// Side questions ("by the way") answered without touching the real conversation.
// Several disposable threads live only on this device; each request is ephemeral, tool-less
// and nothing is saved to the session or its history.
import { errMsg } from '~/api/shared'

const props = defineProps<{ sessionKey: string; initialQuestion?: string }>()
const { rpc } = useMoltis()
const toast = useToast()
const { confirm } = useConfirm()

interface BtwMsg { role: 'user' | 'assistant'; text: string; at: number }
interface BtwThread { id: string; title: string; createdAt: number; updatedAt: number; messages: BtwMsg[] }

const KEY = 'moltis:btw-threads'
const ACTIVE = 'moltis:btw-active'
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
        messages: (t.messages as BtwMsg[]).filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.text === 'string'),
      }))
  } catch {
    return []
  }
}

const threads = ref<BtwThread[]>(load())
const activeId = ref<string>(localStorage.getItem(ACTIVE) || threads.value[0]?.id || '')
let seq = 0
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(threads.value.slice(-MAX)))
    localStorage.setItem(ACTIVE, activeId.value)
  } catch { /* private mode / quota */ }
}
watch(threads, save, { deep: true })
watch(activeId, save)

const active = computed(() => threads.value.find((t) => t.id === activeId.value) || null)
const messages = computed(() => active.value?.messages ?? [])
// One in-flight question per thread; only that thread shows the typing row.
const pending = reactive(new Map<string, number>())
const asking = computed(() => pending.has(activeId.value))
const text = ref(props.initialQuestion ?? '')

function newThread(): BtwThread {
  const now = Date.now()
  const t: BtwThread = { id: `t${now}${Math.random().toString(36).slice(2, 6)}`, title: '', createdAt: now, updatedAt: now, messages: [] }
  threads.value.push(t)
  while (threads.value.length > MAX) {
    const oldest = threads.value.reduce((a, b) => (a.updatedAt <= b.updatedAt ? a : b))
    threads.value = threads.value.filter((x) => x.id !== oldest.id)
  }
  activeId.value = t.id
  return t
}
function ensureActive(): BtwThread {
  return active.value ?? newThread()
}
function select(id: string) {
  activeId.value = id
}
function startNew() {
  const last = threads.value.at(-1)
  if (last && !last.messages.length) { activeId.value = last.id; return }
  newThread()
}

function titleOf(t: BtwThread) {
  return t.title || (t.messages[0]?.text.slice(0, 30) ?? '') || 'New thread'
}

function promptFor(prior: BtwMsg[], q: string): string {
  if (!prior.length) return q
  const lines = prior.map((m) => `${m.role === 'user' ? 'Q' : 'A'}: ${m.text}`)
  return `Side thread so far:\n${lines.join('\n')}\nNow: ${q}`
}

async function ask() {
  const q = text.value.trim()
  if (!q) return
  const thread = ensureActive()
  if (pending.has(thread.id)) return
  const prior = thread.messages.slice()
  const now = Date.now()
  thread.messages.push({ role: 'user', text: q, at: now })
  if (!thread.title) thread.title = q.slice(0, 30)
  thread.updatedAt = now
  text.value = ''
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
    const target = threads.value.find((t) => t.id === thread.id)
    if (!target) return
    const answer = (typeof res === 'string' ? res : res?.text) || '(no response)'
    target.messages.push({ role: 'assistant', text: answer, at: Date.now() })
    target.updatedAt = Date.now()
  } catch (e) {
    if (pending.get(thread.id) === token) toast.error("Couldn't ask", errMsg(e))
  } finally {
    if (pending.get(thread.id) === token) pending.delete(thread.id)
  }
}

// `/btw question` arrives as a prop: seed the input and send it straight away (once, on open).
watch(() => props.initialQuestion, (v) => {
  if (!v) return
  text.value = v
  void ask()
}, { immediate: true })

async function remove(t: BtwThread) {
  const ok = await confirm({
    title: 'Delete this side thread?',
    text: 'Its questions and answers are removed from this device. The chat itself is untouched.',
    confirmLabel: 'Delete',
    danger: true,
  })
  if (!ok) return
  pending.delete(t.id) // drop a late answer
  threads.value = threads.value.filter((x) => x.id !== t.id)
  if (activeId.value === t.id) activeId.value = threads.value.at(-1)?.id ?? ''
}
async function clearAll() {
  if (!threads.value.length) return
  const ok = await confirm({
    title: 'Clear all side threads?',
    text: 'Every side question on this device is deleted. The chat itself is untouched.',
    confirmLabel: 'Clear all',
    danger: true,
  })
  if (!ok) return
  pending.clear()
  threads.value = []
  activeId.value = ''
}

const renaming = reactive({ open: false, value: '' })
const renameId = ref('')
function startRename(t: BtwThread) {
  renameId.value = t.id
  renaming.value = t.title
  renaming.open = true
}
function saveRename() {
  const t = threads.value.find((x) => x.id === renameId.value)
  if (t) {
    t.title = renaming.value.trim().slice(0, 40)
    t.updatedAt = Date.now()
  }
  renaming.open = false
}
const threadMenu = computed(() => [
  { label: 'Rename thread', icon: 'lucide:pencil', onSelect: () => active.value && startRename(active.value) },
  { label: 'Delete thread', icon: 'lucide:trash-2', danger: true, onSelect: () => active.value && remove(active.value) },
  'divider' as const,
  { label: 'Clear all threads', icon: 'lucide:eraser', danger: true, onSelect: clearAll },
])
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col gap-2">
    <div class="flex items-center gap-1.5">
      <div class="no-scrollbar -mx-1 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1 py-0.5">
        <div
          v-for="t in threads"
          :key="t.id"
          :class="[
            'flex shrink-0 items-center rounded-pill border transition-colors',
            t.id === activeId ? 'border-accent/40 bg-accent-soft/50 text-fg' : 'border-line bg-surface-2/50 text-muted',
          ]"
        >
          <button
            type="button"
            class="press min-w-0 max-w-[9.5rem] truncate py-1 pl-2.5 pr-1 text-[11.5px] font-medium"
            :aria-pressed="t.id === activeId"
            @click="select(t.id)"
          >
            {{ titleOf(t) }}
          </button>
          <button
            type="button"
            class="press mr-1 grid size-5 shrink-0 place-items-center rounded-pill text-faint hover:bg-danger-soft hover:text-danger"
            :aria-label="`Delete ${titleOf(t)}`"
            @click="remove(t)"
          >
            <Icon name="lucide:x" class="size-3" aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          class="press flex shrink-0 items-center gap-1 rounded-pill border border-dashed border-line-strong px-2.5 py-1 text-[11.5px] font-medium text-muted hover:text-fg"
          @click="startNew"
        >
          <Icon name="lucide:plus" class="size-3.5" aria-hidden="true" />New
        </button>
      </div>
      <UiMenu :items="threadMenu" label="Side thread options">
        <template #trigger>
          <UiIconButton icon="lucide:ellipsis" label="Side thread options" size="sm" />
        </template>
      </UiMenu>
    </div>

    <div class="scroll-y min-h-0 flex-1 flex flex-col gap-2">
      <template v-if="messages.length || asking">
        <div
          v-for="(m, i) in messages"
          :key="i"
          :class="[
            'max-w-[95%] rounded-2xl px-3 py-2 text-[13.5px] leading-relaxed whitespace-pre-wrap',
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
        text="Quick questions that never touch this conversation. Start a thread, then keep asking follow-ups inside it."
      />
    </div>

    <form class="flex shrink-0 items-center gap-2 pt-1" @submit.prevent="ask">
      <UiInput
        v-model="text"
        :placeholder="asking ? 'Waiting for an answer…' : 'Ask on the side…'"
        icon="lucide:message-circle-question"
        :disabled="asking"
        class="min-w-0 flex-1"
      />
      <UiButton type="submit" size="sm" variant="solid" icon="lucide:send" :loading="asking" :disabled="!text.trim()">
        Ask
      </UiButton>
    </form>

    <div class="flex shrink-0 items-center justify-between gap-2 px-1">
      <span class="min-w-0 truncate text-[11px] text-faint">Not saved · ephemeral</span>
      <UiBadge icon="lucide:eye-off">not in history</UiBadge>
    </div>

    <UiDialog v-model:open="renaming.open" title="Rename thread" description="Only the chip title changes.">
      <form id="btw-rename" @submit.prevent="saveRename">
        <UiField label="Title">
          <UiInput v-model="renaming.value" placeholder="e.g. Pricing question" autofocus />
        </UiField>
      </form>
      <template #footer>
        <UiButton variant="ghost" @click="renaming.open = false">Cancel</UiButton>
        <UiButton variant="solid" type="submit" form="btw-rename">Save</UiButton>
      </template>
    </UiDialog>
  </div>
</template>
