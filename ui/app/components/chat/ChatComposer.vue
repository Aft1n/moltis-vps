<script setup lang="ts">
import type { AgentPersona } from '~/api/agents'
import { useChatStore } from '~/stores/chat'
import { isAudioFile } from '~/utils/audio'

interface ModelInfo { id: string; displayName?: string; provider?: string; supportsVision?: boolean; supportsReasoning?: boolean }
interface ComposerAttachment { id: string; file: File; url: string; kind: 'image' | 'file' }
type CommandAction = 'new' | 'clear' | 'compact' | 'split' | 'abort' | 'model' | 'text'

const props = withDefaults(defineProps<{
  transcribing?: boolean
  models?: ModelInfo[]
  agents?: AgentPersona[]
  busy?: boolean
  disabled?: boolean
  placeholder?: string
  /** Shown instead of the placeholder while the composer is disabled (offline, connecting). */
  disabledHint?: string
  autofocus?: boolean
  /** The open chat; the agent switcher rebinds it directly. Absent on the new-chat entry. */
  sessionKey?: string
}>(), { models: () => [], placeholder: 'Ask anything', disabledHint: 'Waiting for connection…' })

const text = defineModel<string>({ default: '' })
const files = defineModel<ComposerAttachment[]>('files', { default: () => [] })
const model = defineModel<string | null>('model', { default: null })
const reasoning = defineModel<string>('reasoning', { default: '' })
const emit = defineEmits<{
  send: []
  steer: []
  abort: []
  command: [action: CommandAction]
  voice: [blob: Blob]
  voiceLevel: [level: number]
  voiceState: [state: 'idle' | 'recording' | 'transcribing']
}>()

const toast = useToast()
// A live recorder pill takes far more width than an icon, so the row sheds the model chip and
// Talk button on phones while it is up (both return on the next idle state).
const recording = ref(false)
function onVoiceState(state: 'idle' | 'recording' | 'transcribing') {
  recording.value = state === 'recording'
  emit('voiceState', state)
}
const router = useRouter()
const chat = useChatStore()
const { sttMode, pendingDictation } = useVoiceCapabilities()
const voice = useTemplateRef<{ dictate: () => void }>('voice')
const dictationBase = ref('')
const area = useTemplateRef<{ focus: () => void }>('area')
onMounted(() => window.addEventListener('moltis:focus-composer', () => area.value?.focus()))
const picker = useTemplateRef<HTMLInputElement>('picker')
const camera = useTemplateRef<HTMLInputElement>('camera')
const slash = useTemplateRef<{ move: (d: number) => void; choose: () => boolean; count: number }>('slash')
const modelOpen = ref(false)
const agent = defineModel<string>('agentId', { default: '' })
const mention = useTemplateRef<{ move: (d: number) => void; choose: () => boolean; count: number }>('mention')
const mentionQuery = ref<string | null>(null)
const coarse = useMediaQuery('(pointer: coarse)')
const dragging = ref(false)
const MAX_BYTES = 20 * 1024 * 1024

const selectedModel = computed(() => props.models.find((m) => m.id === model.value))
const modelLabel = computed(() => selectedModel.value?.displayName || 'Auto')
const slashQuery = computed(() => (/^\/\S*$/.test(text.value) ? text.value.slice(1) : null))
const canSend = computed(() => !props.disabled && (text.value.trim().length > 0 || files.value.length > 0))
const visionWarning = computed(() => files.value.some((f) => f.kind === 'image') && selectedModel.value && selectedModel.value.supportsVision === false)

// Browser dictation replaces the tail it started at; the user can still edit afterwards.
function onDictationStart() { dictationBase.value = text.value }
function onDictation(transcript: string) {
  const base = dictationBase.value
  text.value = base + (base && !base.endsWith(' ') ? ' ' : '') + transcript
}
watch(pendingDictation, (want) => {
  if (!want) return
  pendingDictation.value = false
  nextTick(() => voice.value?.dictate())
}, { immediate: true })

function addFiles(list: FileList | File[] | null | undefined) {
  for (const file of Array.from(list ?? [])) {
    if (isAudioFile(file)) {
      toast.error('Audio files aren’t kept', 'Voice is transcribed to text; recordings and audio files are not stored.')
      continue
    }
    if (file.size > MAX_BYTES) {
      toast.error(`${file.name} is too big`, 'Files up to 20 MB, please.')
      continue
    }
    const kind = file.type.startsWith('image/') ? 'image' : 'file'
    files.value = [...files.value, { id: crypto.randomUUID(), file, url: URL.createObjectURL(file), kind }]
  }
}
// Talking mode lives at /voice and reuses this chat's session; it never creates a new one.
function openTalkingMode() {
  router.push({ path: '/voice', query: { session: chat.activeKey || 'main' } })
}

function removeFile(id: string) {
  const f = files.value.find((x) => x.id === id)
  if (f) URL.revokeObjectURL(f.url)
  files.value = files.value.filter((x) => x.id !== id)
}

function onPaste(e: ClipboardEvent) {
  const pasted = e.clipboardData?.files
  if (pasted?.length) {
    e.preventDefault()
    addFiles(pasted)
  }
}
function refreshMention() {
  const el = document.activeElement as HTMLTextAreaElement | null
  if (!el || el.tagName !== 'TEXTAREA') { mentionQuery.value = null; return }
  const before = el.value.slice(0, el.selectionStart ?? 0)
  const m = before.match(/@([\w -]{0,24})$/)
  mentionQuery.value = m ? (m[1] ?? '') : null
}
const crew = useCrew()
const agentName = computed(() => crew.byId(agent.value)?.name || (props.agents ?? []).find((a) => a.id === agent.value)?.name || '')
// The chat was rebound (switcher or a sent mention): a pending one-shot mention is spent.
watch(() => props.sessionKey && crew.sessionAgentId(props.sessionKey), () => { agent.value = '' })
function pickAgent(a: { id: string; name: string }) {
  const el = document.activeElement as HTMLTextAreaElement | null
  const before = el ? el.value.slice(0, el.selectionStart ?? 0) : ''
  const after = el ? el.value.slice(el.selectionStart ?? 0) : ''
  if (el) text.value = before.replace(/@[\w -]*$/, '') + after
  agent.value = a.id
  mentionQuery.value = null
  nextTick(() => area.value?.focus())
}
function clearAgent() { agent.value = '' }
function onKeydown(e: KeyboardEvent) {
  if (e.isComposing) return
  if (mentionQuery.value !== null && mention.value?.count) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      mention.value.move(e.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault()
      mention.value.choose()
      return
    }
    if (e.key === 'Escape') { e.preventDefault(); mentionQuery.value = null; return }
  }
  if (slashQuery.value !== null && slash.value?.count) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      slash.value.move(e.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
      e.preventDefault()
      slash.value.choose()
      return
    }
    if (e.key === 'Escape') {
      text.value = ''
      return
    }
  }
  if (e.key === 'Enter' && !e.shiftKey && !coarse.value) {
    e.preventDefault()
    // Cmd/Ctrl+Enter steers: stop the reply in progress and send this instead.
    if ((e.metaKey || e.ctrlKey) && canSend.value) emit('steer')
    else submit()
  }
}
function submit() {
  const t = text.value.trim()
  const m = t.match(/^\/(new|clear|compact|split|stop|model)(?:\s+(.*))?$/)
  if (m) {
    const action = m[1] === 'stop' ? 'abort' : (m[1] as CommandAction)
    text.value = ''
    return runCommand(action)
  }
  mentionQuery.value = null
  if (canSend.value) emit('send')
}
function runCommand(action: CommandAction) {
  if (action === 'model') modelOpen.value = true
  else emit('command', action)
}
function onSlash(c: { name: string; action: CommandAction; arg?: string }) {
  if (c.action === 'text') {
    text.value = `/${c.name}${c.arg ? ' ' : ''}`
    area.value?.focus()
    return
  }
  text.value = ''
  runCommand(c.action)
}

// drag & drop anywhere on the page while the composer is mounted
let depth = 0
const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files')
useEventListener(document, 'dragenter', (e: DragEvent) => {
  if (!hasFiles(e)) return
  depth++
  dragging.value = true
})
useEventListener(document, 'dragleave', () => {
  depth = Math.max(0, depth - 1)
  if (!depth) dragging.value = false
})
useEventListener(document, 'dragover', (e: DragEvent) => { if (hasFiles(e)) e.preventDefault() })
useEventListener(document, 'drop', (e: DragEvent) => {
  if (!hasFiles(e)) return
  e.preventDefault()
  depth = 0
  dragging.value = false
  addFiles(e.dataTransfer?.files)
})

const attachItems = computed(() => [
  { label: 'Photos & files', icon: 'lucide:paperclip', onSelect: () => picker.value?.click() },
  ...(coarse.value ? [{ label: 'Take a photo', icon: 'lucide:camera', onSelect: () => camera.value?.click() }] : []),
])

onMounted(() => { if (props.autofocus && !coarse.value) area.value?.focus() })
defineExpose({ focus: () => area.value?.focus(), addFiles, dictate: () => voice.value?.dictate() })
</script>

<template>
  <div class="relative">
    <Transition name="pop">
      <div v-if="slashQuery !== null" class="absolute inset-x-0 bottom-full z-20 mb-2">
        <ChatSlashMenu ref="slash" :query="slashQuery" @select="onSlash" />
      </div>
    </Transition>
    <Transition name="pop">
      <div v-if="mentionQuery !== null" class="absolute inset-x-0 bottom-full z-20 mb-2">
        <ChatMentionMenu ref="mention" :query="mentionQuery" :agents="agents ?? []" @select="pickAgent" />
      </div>
    </Transition>

    <div
      :class="[
        'glass relative rounded-[28px] shadow-lift transition-[box-shadow,border-color] duration-300 focus-within:border-line-strong focus-within:shadow-[0_0_0_4px_var(--c-accent-soft),var(--shadow-lift)]',
        disabled && 'opacity-70',
      ]"
    >
      <TransitionGroup v-if="files.length" tag="div" name="rise" class="no-scrollbar flex gap-2 overflow-x-auto px-3 pt-3" aria-label="Attachments">
        <div v-for="f in files" :key="f.id" class="group relative shrink-0">
          <img v-if="f.kind === 'image'" :src="f.url" :alt="f.file.name" class="size-16 rounded-2xl border border-line object-cover">
          <div v-else class="flex h-16 w-40 items-center gap-2 rounded-2xl border border-line bg-surface-2 px-3">
            <Icon name="lucide:file" class="size-5 shrink-0 text-info" aria-hidden="true" />
            <span class="min-w-0 text-left">
              <span class="block truncate text-[13px] font-medium text-fg">{{ f.file.name }}</span>
              <span class="block text-[11px] text-faint">{{ (f.file.size / 1024).toFixed(0) }} KB</span>
            </span>
          </div>
          <button
            type="button"
            :aria-label="`Remove ${f.file.name}`"
            class="press absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-pill bg-fg text-bg shadow-soft"
            @click="removeFile(f.id)"
          >
            <Icon name="lucide:x" class="size-3.5" />
          </button>
        </div>
      </TransitionGroup>
      <div v-if="agentName" class="flex items-center px-3 pt-2">
        <span class="flex items-center gap-1.5 rounded-pill bg-accent-soft py-0.5 pr-1.5 pl-0.5 text-[12px] font-medium text-accent">
          <UiAgentAvatar :id="agent" :name="agentName" :size="20" accent />Asking {{ agentName }} this time
          <button type="button" class="press grid size-5 place-items-center rounded-full hover:bg-accent/20" :aria-label="`Stop asking ${agentName}`" @click="clearAgent"><Icon name="lucide:x" class="size-3" /></button>
        </span>
      </div>
      <p v-if="visionWarning" class="flex items-center gap-1.5 px-4 pt-2 text-[12px] text-warning">
        <Icon name="lucide:eye-off" class="size-3.5" aria-hidden="true" />This model can't see images. Pick one that can, or I'll only get the text.
      </p>

      <UiTextarea
        ref="area"
        v-model="text"
        autoresize
        :rows="1"
        :max-height="220"
        :disabled="disabled"
        :placeholder="disabled ? disabledHint : placeholder"
        aria-label="Message"
        enterkeyhint="send"
        class="!rounded-none !border-0 !bg-transparent !px-4 !pt-3.5 !pb-1 !text-[16px] !shadow-none"
        @keydown="onKeydown"
        @input="refreshMention"
        @keyup="refreshMention"
        @click="refreshMention"
        @blur="mentionQuery = null"
        @paste="onPaste"
      />

      <div class="flex min-w-0 items-center gap-1 px-2 pb-2">
        <UiMenu :items="attachItems" align="start" label="Attach">
          <template #trigger>
            <UiIconButton icon="lucide:plus" label="Attach photos or files" variant="soft" size="md" />
          </template>
        </UiMenu>
        <button
          type="button"
          :class="['press flex h-9 min-w-0 max-w-[42vw] items-center gap-1.5 rounded-pill px-3 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg sm:max-w-56', recording && 'max-sm:hidden']"
          :aria-label="`Model: ${modelLabel}. Change model`"
          @click="modelOpen = true"
        >
          <Icon name="lucide:cpu" class="size-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 truncate">{{ modelLabel }}</span>
          <Icon v-if="reasoning" name="lucide:brain" class="size-3.5 shrink-0 text-accent" aria-label="Reasoning on" />
          <Icon name="lucide:chevron-down" class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
        </button>
        <ChatAgentSwitcher
          :session-key="sessionKey"
          :model-value="sessionKey ? undefined : agent"
          :class="recording && 'max-sm:hidden'"
          @update:model-value="agent = $event"
        />
        <!-- while recording the pill owns the free space, so the spacer must not compete for it -->
        <div :class="[recording ? 'hidden' : 'min-w-0 flex-1']" />
        <UiTooltip text="Talk without watching the chat" side="top">
          <button
            type="button"
            :class="['press flex h-9 shrink-0 items-center gap-1.5 rounded-pill px-2.5 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg', recording && 'max-sm:hidden']"
            aria-label="Talk"
            @click="openTalkingMode"
          >
            <Icon name="lucide:audio-lines" class="size-4" aria-hidden="true" />
            <span class="max-sm:hidden">Talk</span>
          </button>
        </UiTooltip>
        <ChatVoiceButton
          ref="voice"
          :mode="sttMode"
          :disabled="disabled"
          :busy="transcribing"
          @recorded="emit('voice', $event)"
          @level="emit('voiceLevel', $event)"
          @state="onVoiceState"
          @dictation-start="onDictationStart"
          @dictation="onDictation"
        />
        <Transition name="pop" mode="out-in">
          <UiIconButton v-if="busy && !canSend" key="stop" icon="lucide:square" label="Stop working" variant="soft" class="!bg-fg !text-bg" @click="emit('abort')" />
          <UiIconButton v-else key="send" icon="lucide:arrow-up" :label="busy ? 'Queue message' : 'Send'" variant="solid" :disabled="!canSend" @click="submit" />
        </Transition>
      </div>
    </div>

    <input ref="picker" type="file" multiple class="hidden" accept="image/*,application/pdf,text/*,.md,.csv,.json,.docx,.xlsx,.pptx" @change="addFiles(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''">
    <input ref="camera" type="file" accept="image/*" capture="environment" class="hidden" @change="addFiles(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''">

    <ChatModelPicker v-model:open="modelOpen" v-model:model="model" v-model:reasoning="reasoning" :models="models" />

    <Teleport to="body">
      <Transition name="fade">
        <div v-if="dragging" class="pointer-events-none fixed inset-0 z-[90] grid place-items-center bg-scrim p-6 backdrop-blur-sm">
          <div class="dot-grid flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-accent bg-surface/90 px-12 py-10 text-center shadow-lift">
            <Icon name="lucide:image-plus" class="size-10 text-accent" aria-hidden="true" />
            <p class="text-lg font-semibold text-fg">Drop to share with me</p>
            <p class="text-sm text-muted">Images, PDFs, documents</p>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
