<script setup lang="ts">
import type { ChatMessage } from '~/api/chat'
import { isHiddenTool } from '~/utils/tool-filter'
import { buildRecap } from '~/utils/ephemeral'

interface Media { url: string; name?: string }
interface Status { replying: boolean; thinking: boolean; thinkingText: string; voicePending: boolean; retry: { at: number; inMs: number; rateLimited: boolean } | null }
const props = defineProps<{
  messages: ChatMessage[]
  queue?: ChatMessage[]
  sessionKey: string
  status: Status
  agentEmoji?: string
  hasMore?: boolean
  loadingOlder?: boolean
  feedback?: boolean
}>()
const emit = defineEmits<{
  loadOlder: []; retry: []; continue: []; share: []
  rewind: [msg: ChatMessage]; split: [msg: ChatMessage]; speak: [msg: ChatMessage, text?: string]; rate: [msg: ChatMessage, signal: 'positive' | 'negative']
  edit: [text: string]; dismiss: [id: string]; image: [url: string, all?: Media[]]; action: [text: string]; quote: [text: string, kind: 'reply' | 'ask' | 'memory']
  cancelQueued: [msg: ChatMessage]
}>()

// Browser automation steps never enter the transcript; the rendered list only sees the rest.
const visibleMessages = computed(() => props.messages.filter((m) => !(m.role === 'tool' && isHiddenTool(m.tool?.name))))
function recapFor(msg: ChatMessage): string[] {
  const index = visibleMessages.value.findIndex((m) => m.id === msg.id)
  return index > 0 ? buildRecap(visibleMessages.value, index).lines : []
}

const scroller = useTemplateRef<HTMLElement>('scroller')
const atBottom = ref(true)
const unseen = ref(0)
// ids present at first paint render without entrance animation (no history "rain")
const seen = new Set<string>()
let primed = false
watch(() => props.sessionKey, () => {
  seen.clear()
  primed = false
})
watch(() => props.messages.length, () => {
  if (!primed && props.messages.length) {
    props.messages.forEach((m) => seen.add(m.id))
    primed = true
  }
}, { immediate: true })

const lastRetryable = computed(() => {
  for (let i = props.messages.length - 1; i >= 0; i--) {
    const r = props.messages[i]!.role
    if (r === 'assistant' || r === 'error') return props.messages[i]!.id
    if (r === 'user') return null
  }
  return null
})
const showAvatarFor = computed(() => {
  const out = new Set<string>()
  let prev = ''
  for (const m of visibleMessages.value) {
    if (m.role === 'assistant' && prev !== 'assistant' && prev !== 'tool') out.add(m.id)
    prev = m.role
  }
  return out
})
// Fold runs of >=3 consecutive tool steps into one collapsible group; keep shorter runs inline.
type Block = { kind: 'one'; msg: ChatMessage } | { kind: 'tools'; id: string; msgs: ChatMessage[]; live: boolean }
const blocks = computed<Block[]>(() => {
  const groups: Block[] = []
  for (const m of visibleMessages.value) {
    const last = groups.at(-1)
    if (m.role === 'tool' && last?.kind === 'tools') last.msgs.push(m)
    else if (m.role === 'tool') groups.push({ kind: 'tools', id: m.id, msgs: [m], live: false })
    else groups.push({ kind: 'one', msg: m })
  }
  const out: Block[] = []
  for (const g of groups) {
    if (g.kind === 'tools' && g.msgs.length < 3) for (const msg of g.msgs) out.push({ kind: 'one', msg })
    else out.push(g)
  }
  // The final tool group while a turn is running streams open.
  const last = out.at(-1)
  if (last?.kind === 'tools') last.live = props.status.replying
  return out
})
const retryIn = ref(0)
useIntervalFn(() => {
  const r = props.status.retry
  retryIn.value = r ? Math.max(0, Math.ceil((r.at + r.inMs - Date.now()) / 1000)) : 0
}, 500)

function nearBottom() {
  const el = scroller.value
  return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 120
}
function toBottom(smooth = true) {
  const el = scroller.value
  if (!el) return
  el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'instant' })
  unseen.value = 0
}
function onScroll() {
  atBottom.value = nearBottom()
  if (atBottom.value) unseen.value = 0
  const el = scroller.value
  if (el && el.scrollTop < 200 && props.hasMore && !props.loadingOlder) emit('loadOlder')
}

// Keep pinned to the bottom while content streams in; keep position when older history is prepended.
let lastFirstId = ''
let lastHeight = 0
watch(() => [visibleMessages.value.length, visibleMessages.value.at(-1)?.text, props.status.thinking, props.status.thinkingText, props.queue?.length], () => {
  const el = scroller.value
  const firstId = props.messages[0]?.id ?? ''
  const prepended = !!lastFirstId && firstId !== lastFirstId && el
  const stick = atBottom.value
  const prevHeight = lastHeight
  nextTick(() => {
    if (!el) return
    if (prepended) el.scrollTop += el.scrollHeight - prevHeight
    else if (stick) el.scrollTop = el.scrollHeight
    else unseen.value++
    lastHeight = el.scrollHeight
  })
  lastFirstId = firstId
  lastHeight = el?.scrollHeight ?? 0
}, { flush: 'pre' })

watch(() => props.sessionKey, () => nextTick(() => {
  atBottom.value = true
  toBottom(false)
}))
onMounted(() => toBottom(false))
useResizeObserver(scroller, () => { if (atBottom.value) toBottom(false) })
defineExpose({ toBottom })
</script>

<template>
  <div class="relative min-h-0 flex-1">
    <div ref="scroller" class="scroll-y h-full" role="log" aria-live="polite" aria-relevant="additions" @scroll.passive="onScroll">
      <div class="mx-auto flex max-w-3xl flex-col gap-4 px-4 pt-6 pb-8 sm:px-6">
        <div v-if="hasMore || loadingOlder" class="flex justify-center py-2">
          <UiSpinner v-if="loadingOlder" class="text-faint" label="Loading earlier messages" />
          <UiButton v-else size="sm" variant="ghost" icon="lucide:history" @click="emit('loadOlder')">Earlier messages</UiButton>
        </div>
        <template v-for="b in blocks" :key="b.kind === 'tools' ? b.id : b.msg.id">
          <Motion
            :initial="seen.has(b.kind === 'tools' ? b.id : b.msg.id) ? false : { opacity: 0, y: 14, scale: 0.98 }"
            :animate="{ opacity: 1, y: 0, scale: 1 }"
            :transition="{ type: 'spring', stiffness: 420, damping: 34 }"
          >
            <ChatToolGroup
              v-if="b.kind === 'tools'"
              :msgs="b.msgs"
              :session-key="sessionKey"
              :agent-emoji="agentEmoji"
              :live="b.live"
              @image="(u, all) => emit('image', u, all)"
              @dismiss="(id) => emit('dismiss', id)"
            />
            <ChatMessage
              v-else
              :msg="b.msg"
              :session-key="sessionKey"
              :agent-emoji="agentEmoji"
              :show-avatar="showAvatarFor.has(b.msg.id)"
              :can-retry="b.msg.id === lastRetryable && !status.replying"
              :feedback="feedback"
              :busy="status.replying"
              :recap="recapFor(b.msg)"
              @retry="emit('retry')"
              @continue="emit('continue')"
              @share="emit('share')"
              @rewind="emit('rewind', b.msg)"
              @split="emit('split', b.msg)"
              @speak="(t) => emit('speak', b.msg, t)"
              @rate="(s) => emit('rate', b.msg, s)"
              @edit="(t) => emit('edit', t)"
              @dismiss="emit('dismiss', b.msg.id)"
              @image="(u, all) => emit('image', u, all)"
              @action="(t) => emit('action', t)"
              @quote="(t, k) => emit('quote', t, k)"
              @cancel-queued="emit('cancelQueued', b.msg)"
            />
          </Motion>
        </template>

        <Transition name="rise">
          <div v-if="status.thinking || status.voicePending || retryIn" class="flex items-start gap-3" role="status">
            <UiOrb :state="retryIn ? 'error' : 'thinking'" :size="34" class="-ml-0.5" />
            <div class="min-w-0 flex-1 pt-1.5">
              <p class="flex items-center gap-2 text-[14px] font-medium text-muted">
                <template v-if="retryIn">{{ status.retry?.rateLimited ? 'The provider asked me to slow down' : 'Hit a hiccup' }}. Trying again in {{ retryIn }}s</template>
                <template v-else-if="status.voicePending">Warming up my voice</template>
                <template v-else>Thinking</template>
                <UiDots v-if="!retryIn" class="text-accent" />
              </p>
              <p v-if="status.thinkingText && !retryIn" class="mt-1 line-clamp-3 text-[13px] leading-relaxed text-faint">{{ status.thinkingText.slice(-400) }}</p>
            </div>
          </div>
        </Transition>

        <template v-if="queue?.length">
          <ChatMessage v-for="m in queue" :key="m.id" :msg="m" :session-key="sessionKey" />
        </template>
      </div>
    </div>

    <Transition name="pop">
      <button
        v-if="!atBottom"
        type="button"
        class="glass press absolute bottom-3 left-1/2 flex h-10 -translate-x-1/2 items-center gap-1.5 rounded-pill px-4 text-sm font-medium text-fg shadow-lift"
        @click="toBottom()"
      >
        <Icon name="lucide:arrow-down" class="size-4" aria-hidden="true" />
        {{ unseen ? 'New messages' : 'Latest' }}
      </button>
    </Transition>
  </div>
</template>
