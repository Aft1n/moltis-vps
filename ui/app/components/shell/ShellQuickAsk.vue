<script setup lang="ts">
// Quick Ask: a small Spotlight-style overlay for a fast side question. Ephemeral (not saved to chat),
// read-only research (web_search / memory recall), with one-click promotion to a real chat.
import { transcribe } from '~/api/chat'
import { useMemory } from '~/api/memory'
import { modelLabel, useModels } from '~/api/models'
import { sessionTitle, useSessions } from '~/api/sessions'
import { errMsg } from '~/api/shared'
import { useMoltis } from '~/composables/useMoltis'
import { useQuickAsk } from '~/composables/useQuickAsk'
import { speak, useVoiceCapabilities } from '~/composables/useVoiceCapabilities'
import { sharedSpeechPlayer } from '~/composables/usePipelinedSpeech'
import { useChatStore } from '~/stores/chat'
import { buildQuickAskPrompt, QUICK_ASK_SESSION_KEY, QUICK_ASK_TOOL_DENY, QUICK_MODEL_STORAGE_KEY } from '~/utils/quick-ask'

const router = useRouter()
const route = useRoute()
const chat = useChatStore()
const sessions = useSessions()
const memory = useMemory()
const toast = useToast()
const { rpc } = useMoltis()
const { choices } = useModels()
const { sttMode } = useVoiceCapabilities()
const player = sharedSpeechPlayer()
const { open, seed, openQuickAsk, closeQuickAsk } = useQuickAsk()
const model = useLocalStorage<string>(QUICK_MODEL_STORAGE_KEY, '')

const question = ref('')
const turns = ref<{ q: string; a: string }[]>([])
const asking = ref(false)
const error = ref('')
const lastFailed = ref('')
const opening = ref(false)
const transcribing = ref(false)
const includeContext = ref(true)
const dictationBase = ref('')
const captured = ref({ pagePath: '', chatTitle: '', recent: [] as { role: string; text: string }[], selection: '' })
const area = useTemplateRef<{ focus: () => void }>('area')
let seq = 0
let readingHere = false

const modelOptions = computed(() => [
  { value: '', label: 'Chat default model' },
  ...choices.value.map((m) => ({ value: m.id, label: modelLabel(m), hint: m.provider })),
])
const contextSummary = computed(() => {
  if (captured.value.selection) return `${captured.value.selection.length} selected characters`
  if (captured.value.chatTitle) return captured.value.chatTitle
  if (captured.value.pagePath) return captured.value.pagePath
  return 'this screen'
})
const lastAnswer = computed(() => turns.value.at(-1)?.a || '')

function captureContext() {
  const selection = (() => { try { return (window.getSelection()?.toString() || '').trim() } catch { return '' } })()
  const onChat = route.path.startsWith('/c/')
  const key = onChat ? decodeURIComponent(String(route.params.key ?? 'main')) : ''
  const entry = key ? sessions.get(key) : null
  const recent = onChat
    ? chat.messages.filter((m) => m.role === 'user' || m.role === 'assistant').slice(-4).map((m) => ({ role: m.role, text: m.text || '' }))
    : []
  captured.value = {
    pagePath: route.fullPath,
    chatTitle: entry ? sessionTitle(entry) : key === 'main' ? 'Launchpad' : '',
    recent,
    selection,
  }
  includeContext.value = onChat || !!selection
}

watch(open, (isOpen) => {
  seq++
  asking.value = false
  error.value = ''
  lastFailed.value = ''
  turns.value = []
  question.value = ''
  if (readingHere) {
    readingHere = false
    player.stop()
  }
  if (!isOpen) return
  captureContext()
  question.value = seed.value
  seed.value = ''
  nextTick(() => area.value?.focus())
})

useEventListener(window, 'moltis:open-quick-ask', (e: Event) => {
  const detail = (e as CustomEvent).detail
  const text = typeof detail === 'string' ? detail : ''
  if (open.value && !text) {
    closeQuickAsk()
    return
  }
  openQuickAsk(text)
})

async function ask(text?: string) {
  const q = (text ?? question.value).trim()
  if (!q || asking.value) return
  if (text === undefined) question.value = ''
  error.value = ''
  lastFailed.value = ''
  asking.value = true
  const token = ++seq
  try {
    const prompt = buildQuickAskPrompt({
      question: q,
      pagePath: captured.value.pagePath,
      chatTitle: captured.value.chatTitle,
      recentMessages: captured.value.recent,
      selection: captured.value.selection,
      includeContext: includeContext.value,
      priorTurns: turns.value.slice(-3),
    })
    const res = await rpc<{ text?: string } | string>('chat.send_sync', {
      text: prompt,
      ...(model.value ? { model: model.value } : {}),
      _ephemeral: true,
      _tool_policy: { deny: [...QUICK_ASK_TOOL_DENY] },
      _session_key: QUICK_ASK_SESSION_KEY,
    }, 300_000)
    if (token !== seq) return
    const answer = (typeof res === 'string' ? res : res?.text) || '(no response)'
    turns.value.push({ q, a: answer })
  } catch (e) {
    if (token === seq) {
      error.value = errMsg(e)
      lastFailed.value = q
    }
  } finally {
    if (token === seq) asking.value = false
  }
}

function submit() {
  void ask()
}

function retry() {
  if (lastFailed.value) void ask(lastFailed.value)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
  e.preventDefault()
  submit()
}

function onDictationStart() {
  dictationBase.value = question.value
}

function onDictation(text: string) {
  const base = dictationBase.value
  question.value = base + (base && !base.endsWith(' ') ? ' ' : '') + text
}

async function onRecorded(blob: Blob) {
  if (transcribing.value) return
  transcribing.value = true
  try {
    const { text } = await transcribe(blob)
    const base = question.value
    question.value = base + (base && !base.endsWith(' ') ? ' ' : '') + text
    nextTick(() => area.value?.focus())
  } catch (e) {
    toast.error("Couldn't transcribe that", errMsg(e))
  } finally {
    transcribing.value = false
  }
}

async function openInChat() {
  const last = turns.value.at(-1)
  if (!last || opening.value) return
  opening.value = true
  try {
    const key = await chat.newSession()
    const text = turns.value.length === 1
      ? last.q
      : `${turns.value.map((t) => `Q: ${t.q}\nA: ${t.a}`).join('\n\n')}\n\nPlease continue from here.`
    const pending = chat.send({ text, sessionKey: key, ...(model.value ? { model: model.value } : {}) })
    closeQuickAsk()
    await router.push(`/c/${encodeURIComponent(key)}`)
    await pending
  } catch (e) {
    toast.error("Couldn't open in chat", errMsg(e))
  } finally {
    opening.value = false
  }
}

async function saveToMemory() {
  const fact = lastAnswer.value
  if (!fact) return
  try {
    const entry = await memory.addTimelineEntry({ text: fact, at: Date.now() })
    toast.push({
      title: 'Saved to memory',
      text: fact.length > 90 ? `${fact.slice(0, 89)}…` : fact,
      tone: 'success',
      duration: 8000,
      action: {
        label: 'Undo',
        onSelect: () => {
          void memory.removeTimelineEntry(entry.id)
            .then(() => toast.success('Removed from memory'))
            .catch((e) => toast.error("Couldn't undo that", errMsg(e)))
        },
      },
      link: { label: 'View memory', to: '/memory' },
    })
  } catch (e) {
    toast.error("Couldn't save to memory", errMsg(e))
  }
}

async function readAloud() {
  if (player.playing.value) {
    readingHere = false
    player.stop()
    return
  }
  const text = lastAnswer.value
  if (!text) return
  readingHere = true
  try {
    await speak(text)
  } catch (e) {
    toast.error("Couldn't read that aloud", errMsg(e))
  } finally {
    readingHere = false
  }
}
</script>

<template>
  <UiOverlay :open="open" :z="75" @close="closeQuickAsk">
    <div class="flex h-full items-stretch justify-center sm:items-start sm:px-4 sm:pt-[12vh]">
      <Transition name="dialog">
        <section
          v-if="open"
          role="dialog"
          aria-modal="true"
          aria-label="Quick ask"
          class="pointer-events-auto flex h-full w-full flex-col overflow-hidden bg-surface sm:h-auto sm:max-h-[76dvh] sm:max-w-xl sm:rounded-2xl sm:shadow-lift"
        >
          <div class="shrink-0 pt-safe sm:pt-0">
            <div class="flex h-14 items-center gap-2.5 px-4">
              <span class="grid size-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <Icon name="lucide:sparkles" class="size-4" aria-hidden="true" />
              </span>
              <span class="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">Quick ask</span>
              <UiSelect
                v-model="model"
                :options="modelOptions"
                aria-label="Model for quick ask"
                class="w-[11.5rem] shrink-0 max-sm:w-[9.5rem]"
              />
              <UiIconButton icon="lucide:x" label="Close quick ask" size="sm" @click="closeQuickAsk" />
            </div>
            <div class="flex flex-wrap items-center gap-2 px-4 pb-2">
              <button
                type="button"
                :aria-pressed="includeContext"
                :class="[
                  'press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-pill border px-2.5 text-[12px] font-medium transition-colors',
                  includeContext ? 'border-accent/40 bg-accent-soft text-accent' : 'border-line bg-surface-2 text-muted hover:text-fg',
                ]"
                @click="includeContext = !includeContext"
              >
                <Icon :name="includeContext ? 'lucide:eye' : 'lucide:eye-off'" class="size-3.5" aria-hidden="true" />
                Include this screen
              </button>
              <span v-if="includeContext" class="min-w-0 flex-1 truncate text-[12px] text-faint">{{ contextSummary }}</span>
              <span class="w-full text-[11px] text-faint">Can search &amp; recall memory; no file or shell changes.</span>
            </div>
          </div>

          <div class="flex shrink-0 items-end gap-1.5 px-4 pb-3">
            <UiTextarea
              ref="area"
              v-model="question"
              :rows="2"
              autoresize
              :max-height="150"
              placeholder="Ask a quick question…"
              aria-label="Quick question"
              autofocus
              class="min-w-0 flex-1"
              @keydown="onKeydown"
            />
            <ChatVoiceButton
              :mode="sttMode"
              :disabled="asking || transcribing"
              :busy="transcribing"
              @dictation-start="onDictationStart"
              @dictation="onDictation"
              @recorded="onRecorded"
            />
            <UiButton
              variant="solid"
              icon="lucide:arrow-up"
              :loading="asking"
              :disabled="!question.trim() || transcribing"
              aria-label="Ask"
              @click="submit"
            />
          </div>

          <div v-if="turns.length || asking || error" class="scroll-y min-h-0 flex-1 overflow-y-auto border-t border-line px-4 py-3">
            <div v-for="(turn, i) in turns" :key="i" class="mb-3 last:mb-0">
              <p class="mb-1.5 text-[13px] font-medium text-muted">{{ turn.q }}</p>
              <ChatMarkdown :text="turn.a" class="text-[15px] leading-relaxed text-fg" />
            </div>
            <div v-if="asking" class="flex items-center gap-2 py-1 text-[13px] text-muted" role="status">
              <UiSpinner :size="14" />
              Thinking…
            </div>
            <div v-if="error" class="flex flex-wrap items-center gap-2 rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
              <span class="min-w-0 flex-1">{{ error }}</span>
              <UiButton v-if="lastFailed" size="sm" variant="ghost" icon="lucide:rotate-ccw" @click="retry">Retry</UiButton>
            </div>
          </div>

          <footer v-if="lastAnswer" class="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-line bg-surface-2/40 px-4 py-2.5">
            <UiButton size="sm" icon="lucide:message-square-plus" :loading="opening" @click="openInChat">Open in chat</UiButton>
            <UiButton size="sm" icon="lucide:brain" @click="saveToMemory">Save to memory</UiButton>
            <UiButton
              size="sm"
              :icon="player.playing.value ? 'lucide:square' : 'lucide:volume-2'"
              @click="readAloud"
            >{{ player.playing.value ? 'Stop' : 'Read aloud' }}</UiButton>
          </footer>
        </section>
      </Transition>
    </div>
  </UiOverlay>
</template>

<style scoped>
.dialog-enter-active { transition: transform 0.3s var(--ease-out), opacity 0.18s var(--ease-out); }
.dialog-leave-active { transition: transform 0.16s var(--ease-out), opacity 0.12s var(--ease-out); }
.dialog-enter-from, .dialog-leave-to { opacity: 0; transform: translateY(12px) scale(0.98); }
</style>
