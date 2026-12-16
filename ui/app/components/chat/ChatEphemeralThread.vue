<script setup lang="ts">
// Selection → disposable deep-dive in a modal. Sends only through the ephemeral sidechat path;
// never touches the active chat, its branch or the Canvas sidechat list.
import { errMsg } from '~/api/shared'
import { messageProse } from '~/utils/genui'
import { useSessions } from '~/api/sessions'
import { useProjects } from '~/api/projects'
import {
  buildEphemeralPrompt,
  promoteEphemeralToSidechat,
  pruneEphemeralThreadsOnce,
  removeEphemeralThread,
  saveEphemeralThread,
  type EphemeralThread,
  sidechatSyncEnabled,
  SIDECHAT_PREFIX,
} from '~/utils/ephemeral'

const props = defineProps<{
  selection: string
  sourceExcerpt: string
  sourceSessionKey: string
  recap?: string[]
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ close: [] }>()
const { rpc } = useMoltis()
const toast = useToast()
const sessions = useSessions()
const { patch: patchSession, remove: removeSession } = sessions
const { projects } = useProjects()

const requestText = 'Elaborate on the selected passage with concrete detail.'
const session = computed(() => sessions.sessions.value.find((s) => s.key === props.sourceSessionKey) || null)
const project = computed(() => projects.value.find((p) => p.id === (session.value?.projectId ?? '')) || null)
const context = computed(() => buildEphemeralPrompt({
  title: session.value?.title,
  project: project.value?.label,
  recap: props.recap || [],
  sourceExcerpt: props.sourceExcerpt,
  selection: props.selection,
}))
const turns = computed(() => context.value.turns)

interface Msg { role: 'user' | 'assistant'; text: string; at: number; streaming?: boolean }
const messages = ref<Msg[]>([])
const text = ref('')
const asking = ref(false)
const started = ref(false)
const syncMode = ref(false)
const record = ref<EphemeralThread | null>(null)
// The deep-dive never uses the source (main) session key: it gets its own hidden key that is
// deleted on close, so a server that persists ephemeral turns cannot pollute the main chat.
const backingKey = ref('')
let seq = 0
const scroller = useTemplateRef<HTMLElement>('scroller')
const composer = useTemplateRef<{ focus: () => void }>('composer')

onMounted(() => pruneEphemeralThreadsOnce())

function makeId() {
  try { return crypto.randomUUID() } catch { return `e${Date.now()}${Math.random().toString(36).slice(2, 9)}` }
}
function scrollDown() {
  nextTick(() => { if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight })
}
function promptFor(q: string, first: boolean): string {
  if (first) return context.value.prompt
  const prior = messages.value.map((m) => `${m.role === 'user' ? 'Q' : 'A'}: ${m.role === 'assistant' ? messageProse(m.text) : m.text}`).join('\n')
  return prior ? `${context.value.prompt}\n\nThread so far:\n${prior}\n\nNow: ${q}` : `${context.value.prompt}\n\nNow: ${q}`
}
function reveal(target: Msg, answer: string, token: number) {
  return new Promise<void>((resolve) => {
    let i = 0
    const step = () => {
      if (token !== seq) return resolve()
      i = Math.min(answer.length, i + 28)
      target.text = answer.slice(0, i)
      scrollDown()
      if (i < answer.length) setTimeout(step, 16)
      else resolve()
    }
    step()
  })
}

async function send(q: string, first = false) {
  if (!q.trim() || asking.value) return
  if (!first) messages.value.push({ role: 'user', text: q, at: Date.now() })
  text.value = ''
  asking.value = true
  const token = ++seq
  scrollDown()
  try {
    const res = await rpc<{ text?: string } | string>('chat.send_sync', {
      text: promptFor(q, first),
      ...(syncMode.value ? {} : { _ephemeral: true }),
      _tool_policy: { deny: ['*'] },
      _session_key: backingKey.value || props.sourceSessionKey,
    }, 300_000)
    if (token !== seq) return
    const answer = (typeof res === 'string' ? res : res?.text) || '(no response)'
    messages.value.push({ role: 'assistant', text: '', at: Date.now(), streaming: true })
    const live = messages.value[messages.value.length - 1]!
    scrollDown()
    await reveal(live, answer, token)
    if (token !== seq) return
    live.streaming = false
  } catch (e) {
    if (token === seq) toast.error("Couldn't answer", errMsg(e))
  } finally {
    if (token === seq) asking.value = false
  }
}

// Opening seeds the record and sends the canned request exactly once.
watch(open, (v) => {
  if (!v) {
    seq++ // a close while streaming aborts the visible result
    asking.value = false
    if (record.value) removeEphemeralThread(record.value.id)
    if (backingKey.value) {
      const key = backingKey.value
      void removeSession(key, { force: true }).catch((e) => toast.error("Couldn't delete temporary chat", errMsg(e)))
      backingKey.value = ''
    }
    record.value = null
    started.value = false
    messages.value = []
    text.value = ''
    return
  }
  const selection = props.selection.slice(0, 1200)
  if (!selection) { open.value = false; return }
  const rec: EphemeralThread = {
    id: makeId(),
    title: `Elaborate · ${selection.replace(/\s+/g, ' ').slice(0, 40)}`,
    sourceSessionKey: props.sourceSessionKey,
    selection,
    sourceExcerpt: props.sourceExcerpt.slice(0, 3000),
    createdAt: Date.now(),
  }
  record.value = rec
  backingKey.value = `session:eph-${rec.id}`
  syncMode.value = sidechatSyncEnabled()
  saveEphemeralThread(rec)
  // Best-effort metadata so a server that requires a known key can answer; hidden from lists.
  const label = syncMode.value ? `${SIDECHAT_PREFIX}Elaborate · ${selection.slice(0, 30)}` : `↳ Elaborate · ${selection.slice(0, 36)}`
  void patchSession(backingKey.value, { label, archived: true }).catch(() => {})
  if (!started.value) {
    started.value = true
    nextTick(() => {
      void send(requestText, true)
      composer.value?.focus()
    })
  }
}, { immediate: false })

function close() {
  open.value = false
  emit('close')
}
function submit() {
  const q = text.value.trim()
  if (!q || asking.value) return
  void send(q, false)
}
function moveToSidechat() {
  if (!record.value) return
  const key = backingKey.value || undefined
  if (syncMode.value && key) {
    void patchSession(key, { label: `${SIDECHAT_PREFIX}${record.value.title.slice(0, 36)}`, archived: true }).catch(() => {})
    backingKey.value = ''
  } else if (key) {
    void removeSession(key, { force: true }).catch((e) => toast.error("Couldn't delete temporary chat", errMsg(e)))
    backingKey.value = ''
  }
  promoteEphemeralToSidechat(
    record.value,
    messages.value.map((m) => ({ role: m.role, text: m.text, at: m.at })),
    record.value.title,
    syncMode.value ? key : undefined,
  )
  removeEphemeralThread(record.value.id)
  toast.success('Moved to sidechat', 'Saved in the side panel as a sidechat.')
  open.value = false
  emit('close')
  try { window.dispatchEvent(new CustomEvent('moltis:btw', { detail: { question: '' } })) } catch { /* SSR */ }
}
</script>

<template>
  <UiOverlay :open="open" :z="80" @close="close">
    <div class="pointer-events-none flex h-full items-end justify-center sm:items-center sm:p-6">
      <section
        v-if="open"
        role="dialog"
        aria-modal="true"
        aria-label="Elaborate"
        class="pointer-events-auto flex h-[100dvh] w-full flex-col overflow-hidden border border-line bg-surface shadow-lift sm:h-auto sm:max-h-[84dvh] sm:max-w-[640px] sm:rounded-3xl"
      >
        <header class="flex shrink-0 items-start gap-2 border-b border-line px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-4">
          <div class="min-w-0 flex-1">
            <h2 class="text-[17px] font-semibold tracking-tight text-fg">Elaborate</h2>
            <p class="truncate text-[11.5px] text-faint">Disposable · not saved to this chat</p>
          </div>
          <button type="button" class="press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-pill border border-line px-2.5 text-[11.5px] font-medium text-muted hover:text-fg disabled:cursor-not-allowed disabled:opacity-50" :disabled="asking" @click="moveToSidechat">
            <Icon name="lucide:messages-square" class="size-3.5" aria-hidden="true" />
            Move to sidechat
          </button>
          <button type="button" class="press grid size-9 shrink-0 place-items-center rounded-pill text-muted hover:bg-surface-2 hover:text-fg" aria-label="Close deep dive" @click="close">
            <Icon name="lucide:x" class="size-4" aria-hidden="true" />
          </button>
        </header>

        <div ref="scroller" class="scroll-y min-h-0 flex-1 px-4 py-3">
          <details class="rounded-xl border border-line bg-surface-2/40 px-3 py-2">
            <summary class="flex cursor-pointer list-none items-center gap-2 text-[12px] font-medium text-muted">
              <Icon name="lucide:quote" class="size-3.5 text-accent" aria-hidden="true" />
              Context · selected text
              <span v-if="turns" class="rounded-md bg-surface-3 px-1.5 py-0.5 text-[10px] tabular-nums text-faint">{{ turns }} turn{{ turns === 1 ? '' : 's' }}</span>
              <Icon name="lucide:chevron-down" class="ml-auto size-3.5 text-faint" aria-hidden="true" />
            </summary>
            <div class="mt-2 flex flex-col gap-2 border-t border-line pt-2">
              <p v-if="turns" class="text-[11px] font-medium text-faint">Chat recap ({{ turns }} turn{{ turns === 1 ? '' : 's' }})</p>
              <p v-if="turns" class="line-clamp-4 text-[11.5px] leading-relaxed text-faint">{{ context.recapLines.join('\n') }}</p>
              <p class="text-[10.5px] font-medium tracking-wide text-faint uppercase">Selected text</p>
              <p class="text-[12.5px] leading-relaxed whitespace-pre-wrap text-fg">{{ selection }}</p>
              <p v-if="sourceExcerpt" class="text-[10.5px] font-medium tracking-wide text-faint uppercase">Source</p>
              <p v-if="sourceExcerpt" class="line-clamp-6 text-[11.5px] leading-relaxed text-faint">{{ sourceExcerpt }}</p>
            </div>
          </details>

          <div class="mt-3 flex flex-col gap-2">
            <ChatSideThreadBubble v-for="(m, i) in messages" :key="i" :role="m.role" :text="m.text" :streaming="m.streaming" />
            <div v-if="asking && !messages.at(-1)?.streaming" class="flex items-center gap-2 self-start rounded-2xl border border-line bg-surface-2/60 px-3 py-2 text-[13px] text-muted">
              <UiSpinner :size="14" />
              Working through it…
            </div>
          </div>
        </div>

        <form class="flex shrink-0 items-center gap-2 border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" @submit.prevent="submit">
          <UiInput ref="composer" v-model="text" :placeholder="asking ? 'Waiting for an answer…' : 'Ask a follow-up…'" :disabled="asking" class="min-w-0 flex-1" />
          <UiButton type="submit" size="sm" variant="solid" icon="lucide:send" :loading="asking" :disabled="!text.trim()">Ask</UiButton>
        </form>
      </section>
    </div>
  </UiOverlay>
</template>
