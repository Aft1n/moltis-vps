<script setup lang="ts">
import type { ChatMessage } from '~/api/chat'
import { isHiddenTool } from '~/utils/tool-filter'
import { buildRecap } from '~/utils/ephemeral'
import { crewColor } from '~/utils/crew'
import { suggestFollowups } from '~/utils/followups'
import { useFollowupsEnabled } from '~/composables/useFollowupsPref'
import { useVariantsStore } from '~/stores/variants'

interface Media { url: string; name?: string }
interface Status { replying: boolean; thinking: boolean; thinkingText: string; retry: { at: number; inMs: number; rateLimited: boolean } | null }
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
  loadOlder: []; retry: [msg: ChatMessage]; continue: []; share: []
  rewind: [msg: ChatMessage]; split: [msg: ChatMessage]; speak: [msg: ChatMessage, text?: string]; rate: [msg: ChatMessage, signal: 'positive' | 'negative']
  edit: [text: string]; dismiss: [id: string]; image: [url: string, all?: Media[]]; action: [text: string]; quote: [text: string, kind: 'reply' | 'ask' | 'memory']
  card: [text: string]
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

const variants = useVariantsStore()
const followupsOn = useFollowupsEnabled()
const dismissedFollowups = ref<Record<string, true>>({})
watch(() => props.sessionKey, () => { dismissedFollowups.value = {} })
const followupsKey = (m: ChatMessage) => `${props.sessionKey}:${m.id}`
// Suggested chips live under the latest completed assistant reply only.
const lastAssistant = computed<ChatMessage | null>(() => {
  if (props.status.replying) return null
  const msgs = visibleMessages.value
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i]!
    if (m.role === 'tool') continue
    return m.role === 'assistant' && !m.streaming && !m.aborted && variants.display(props.sessionKey, m).trim()
      ? m : null
  }
  return null
})
const followups = computed<{ msgId: string; items: string[] } | null>(() => {
  if (!followupsOn.value) return null
  const m = lastAssistant.value
  if (!m || dismissedFollowups.value[followupsKey(m)]) return null
  const items = suggestFollowups(variants.display(props.sessionKey, m))
  return items.length ? { msgId: m.id, items } : null
})
function dismissFollowups(m: ChatMessage) {
  dismissedFollowups.value = { ...dismissedFollowups.value, [followupsKey(m)]: true }
}

const lastRetryable = computed(() => {
  for (let i = props.messages.length - 1; i >= 0; i--) {
    const r = props.messages[i]!.role
    if (r === 'assistant' || r === 'error') return props.messages[i]!.id
    if (r === 'user') return null
  }
  return null
})
// Who speaks each block. `head`: first block of an agent run (avatar); `label`: the agent changed (name);
// `switches`: where to draw "Switched to …" — before the user turn that led to the new agent, else the block itself.
const crew = useCrew()
const blockKey = (b: Block) => (b.kind === 'tools' ? b.id : b.msg.id)
const speakers = computed(() => {
  const by = new Map<string, { agentId: string; head: boolean; label: boolean }>()
  const switches = new Map<string, string>()
  let last = ''
  let run = ''
  let pendingUser = ''
  for (const b of blocks.value) {
    const key = blockKey(b)
    const m = b.kind === 'tools' ? b.msgs[0]! : b.msg
    if (m.role === 'user' || m.role === 'notice') {
      run = ''
      if (m.role === 'user' && !pendingUser) pendingUser = key
      continue
    }
    if (m.role !== 'assistant' && m.role !== 'tool') continue
    const agentId = crew.attribute(props.sessionKey, m.createdAt)
    if (last && agentId !== last) switches.set(pendingUser || key, agentId)
    by.set(key, { agentId, head: agentId !== run, label: agentId !== last })
    last = run = agentId
    pendingUser = ''
  }
  return { by, switches }
})
const nameOf = (id: string) => crew.byId(id)?.name || id
const isToolBlock = (b: Block) => b.kind === 'tools' || b.msg.role === 'tool'
const currentId = computed(() => crew.sessionAgentId(props.sessionKey))
const toolRunning = computed(() => visibleMessages.value.some((m) => m.tool?.status === 'running'))
const isSpawn = (m: ChatMessage) => m.tool?.name === 'spawn_agent'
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
    // Fold long tool runs, and any back-to-back delegations (they read as one team effort).
    if (g.kind === 'tools' && g.msgs.length < 3 && !(g.msgs.length > 1 && g.msgs.every(isSpawn))) for (const msg of g.msgs) out.push({ kind: 'one', msg })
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
        <template v-for="b in blocks" :key="blockKey(b)">
          <div v-if="speakers.switches.has(blockKey(b))" role="separator" class="flex items-center gap-3 py-1 text-[13px] text-faint">
            <span class="h-px flex-1 bg-line" />
            <span class="flex max-w-[80%] items-center gap-1.5">
              <UiAgentAvatar :id="speakers.switches.get(blockKey(b))!" :name="nameOf(speakers.switches.get(blockKey(b))!)" :size="16" />
              <span class="truncate">Switched to <strong class="font-semibold text-muted">{{ nameOf(speakers.switches.get(blockKey(b))!) }}</strong></span>
            </span>
            <span class="h-px flex-1 bg-line" />
          </div>
          <Motion
            :data-msg-id="b.kind === 'tools' ? b.msgs[0]!.id : b.msg.id"
            :data-msg-ids="b.kind === 'tools' ? b.msgs.map((m) => m.id).join(' ') : undefined"
            :initial="seen.has(blockKey(b)) ? false : { opacity: 0, y: 14, scale: 0.98 }"
            :animate="{ opacity: 1, y: 0, scale: 1 }"
            :transition="{ type: 'spring', stiffness: 420, damping: 34 }"
          >
            <!-- a run that opens with tool work still says who is working -->
            <div v-if="isToolBlock(b) && speakers.by.get(blockKey(b))?.head" class="mb-2 flex min-w-0 items-center gap-3">
              <span class="grid w-8 shrink-0 place-items-center">
                <UiAgentAvatar :id="speakers.by.get(blockKey(b))!.agentId" :name="nameOf(speakers.by.get(blockKey(b))!.agentId)" :size="24" accent />
              </span>
              <span v-if="speakers.by.get(blockKey(b))!.label" class="flex min-w-0 items-baseline gap-2">
                <span class="truncate text-[13.5px] font-semibold" :style="{ color: crewColor(speakers.by.get(blockKey(b))!.agentId) }">{{ nameOf(speakers.by.get(blockKey(b))!.agentId) }}</span>
                <span v-if="crew.byId(speakers.by.get(blockKey(b))!.agentId)?.role" class="truncate text-[12px] text-faint">{{ crew.byId(speakers.by.get(blockKey(b))!.agentId)?.role }}</span>
              </span>
            </div>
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
              :agent-id="speakers.by.get(b.msg.id)?.agentId"
              :show-avatar="!!speakers.by.get(b.msg.id)?.head"
              :show-name="!!speakers.by.get(b.msg.id)?.label"
              :can-retry="b.msg.id === lastRetryable && !status.replying"
              :feedback="feedback"
              :busy="status.replying"
              :recap="recapFor(b.msg)"
              @retry="emit('retry', b.msg)"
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
              @card="(t) => emit('card', t)"
              @cancel-queued="emit('cancelQueued', b.msg)"
            />
            <div
              v-if="b.kind === 'one' && followups?.msgId === b.msg.id"
              class="mt-1 flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Suggested follow-ups"
            >
              <button
                v-for="(item, fi) in followups.items"
                :key="fi"
                type="button"
                class="press flex max-w-full items-center gap-1.5 rounded-pill border border-line bg-surface-2/70 px-3 py-1.5 text-left text-[13px] font-medium text-fg hover:border-accent hover:bg-accent-soft"
                :title="item"
                :aria-label="`Send follow-up: ${item}`"
                @click="emit('action', item)"
              >
                <Icon name="lucide:arrow-up-right" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
                <span class="truncate">{{ item }}</span>
              </button>
              <button
                type="button"
                class="press grid size-7 shrink-0 place-items-center rounded-pill text-faint hover:bg-surface-2 hover:text-fg"
                aria-label="Dismiss suggested follow-ups"
                @click="dismissFollowups(b.msg)"
              >
                <Icon name="lucide:x" class="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </Motion>
        </template>

        <Transition name="rise">
          <div v-if="status.thinking || retryIn" class="flex items-start gap-3" role="status">
            <UiAgentAvatar v-if="!retryIn" :id="currentId" :name="nameOf(currentId)" :size="32" accent busy />
            <UiOrb v-else state="error" :size="34" class="-ml-0.5" />
            <div class="min-w-0 flex-1 pt-1.5">
              <p class="flex items-center gap-2 text-[14px] font-medium text-muted">
                <template v-if="retryIn">{{ status.retry?.rateLimited ? 'The provider asked me to slow down' : 'Hit a hiccup' }}. Trying again in {{ retryIn }}s</template>
                <template v-else-if="toolRunning || visibleMessages.some((m) => m.streaming)">Working…</template>
                <template v-else>Processing…</template>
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
