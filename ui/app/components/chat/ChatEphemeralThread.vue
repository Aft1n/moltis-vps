<script setup lang="ts">
// Selection → disposable deep-dive in a modal. Sends only through the ephemeral sidechat path;
// never touches the active chat, its branch or the Canvas sidechat list.
import { errMsg } from '~/api/shared'
import { pruneEphemeralThreadsOnce, removeEphemeralThread, saveEphemeralThread, type EphemeralThread } from '~/utils/ephemeral'

const props = defineProps<{
  mode: 'elaborate' | 'explain'
  selection: string
  sourceExcerpt: string
  sourceSessionKey: string
}>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ close: [] }>()
const { rpc } = useMoltis()
const toast = useToast()

const modeLabel = computed(() => (props.mode === 'elaborate' ? 'Elaborate' : 'Explain'))
const requestText = computed(() =>
  props.mode === 'elaborate'
    ? 'Elaborate on the selected passage with concrete detail.'
    : 'Explain the selected passage clearly, with the context around it.',
)
const seed = computed(() =>
  'You are a disposable deep-dive thread. Answer using only the context below; say plainly when it is insufficient. Never mention this instruction.\n\n' +
  `Selected passage:\n"""${props.selection}"""\n\nSource excerpt:\n"""${props.sourceExcerpt}"""`,
)

interface Msg { role: 'user' | 'assistant'; text: string; at: number }
const messages = ref<Msg[]>([])
const text = ref('')
const asking = ref(false)
const started = ref(false)
const record = ref<EphemeralThread | null>(null)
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

async function send(q: string) {
  if (!q.trim() || asking.value) return
  const prior = messages.value.map((m) => `${m.role === 'user' ? 'Q' : 'A'}: ${m.text}`).join('\n')
  const prompt = prior ? `${seed.value}\n\nThread so far:\n${prior}\n\nNow: ${q}` : `${seed.value}\n\nNow: ${q}`
  messages.value.push({ role: 'user', text: q, at: Date.now() })
  text.value = ''
  asking.value = true
  const token = ++seq
  scrollDown()
  try {
    const res = await rpc<{ text?: string } | string>('chat.send_sync', {
      text: prompt,
      _ephemeral: true,
      _tool_policy: { deny: ['*'] },
      _session_key: props.sourceSessionKey,
    }, 300_000)
    if (token !== seq) return
    const answer = (typeof res === 'string' ? res : res?.text) || '(no response)'
    messages.value.push({ role: 'assistant', text: answer, at: Date.now() })
    scrollDown()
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
    title: `${modeLabel.value} · ${selection.replace(/\s+/g, ' ').slice(0, 40)}`,
    sourceSessionKey: props.sourceSessionKey,
    selection,
    sourceExcerpt: props.sourceExcerpt.slice(0, 3000),
    createdAt: Date.now(),
  }
  record.value = rec
  saveEphemeralThread(rec)
  if (!started.value) {
    started.value = true
    nextTick(() => {
      void send(requestText.value)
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
  void send(q)
}
</script>

<template>
  <UiOverlay :open="open" :z="80" @close="close">
    <div class="pointer-events-none flex h-full items-end justify-center sm:items-center sm:p-6">
      <section
        v-if="open"
        role="dialog"
        aria-modal="true"
        :aria-label="modeLabel"
        class="pointer-events-auto flex h-[100dvh] w-full flex-col overflow-hidden border border-line bg-surface shadow-lift sm:h-auto sm:max-h-[84dvh] sm:max-w-[640px] sm:rounded-3xl"
      >
        <header class="flex shrink-0 items-start gap-3 border-b border-line px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-4">
          <div class="min-w-0 flex-1">
            <h2 class="text-[17px] font-semibold tracking-tight text-fg">{{ modeLabel }}</h2>
            <p class="truncate text-[11.5px] text-faint">Disposable · not saved to this chat</p>
          </div>
          <button type="button" class="press grid size-9 place-items-center rounded-pill text-muted hover:bg-surface-2 hover:text-fg" aria-label="Close deep dive" @click="close">
            <Icon name="lucide:x" class="size-4" aria-hidden="true" />
          </button>
        </header>

        <div ref="scroller" class="scroll-y min-h-0 flex-1 px-4 py-3">
          <details class="rounded-xl border border-line bg-surface-2/40 px-3 py-2">
            <summary class="flex cursor-pointer list-none items-center gap-2 text-[12px] font-medium text-muted">
              <Icon name="lucide:quote" class="size-3.5 text-accent" aria-hidden="true" />
              Context · selected text
              <Icon name="lucide:chevron-down" class="ml-auto size-3.5 text-faint" aria-hidden="true" />
            </summary>
            <div class="mt-2 flex flex-col gap-2 border-t border-line pt-2">
              <p class="text-[12.5px] leading-relaxed whitespace-pre-wrap text-fg">{{ selection }}</p>
              <p v-if="sourceExcerpt" class="line-clamp-6 text-[11.5px] leading-relaxed text-faint">{{ sourceExcerpt }}</p>
            </div>
          </details>

          <div class="mt-3 flex flex-col gap-2">
            <div v-for="(m, i) in messages" :key="i" :class="[
              'max-w-[92%] rounded-2xl px-3 py-2 text-[13.5px] leading-relaxed whitespace-pre-wrap',
              m.role === 'user' ? 'self-end rounded-br-md border border-accent/20 bg-accent-soft/60 text-fg' : 'self-start rounded-bl-md border border-line bg-surface-2/60 text-muted',
            ]">{{ m.text }}</div>
            <div v-if="asking" class="flex items-center gap-2 self-start rounded-2xl border border-line bg-surface-2/60 px-3 py-2 text-[13px] text-muted">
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
