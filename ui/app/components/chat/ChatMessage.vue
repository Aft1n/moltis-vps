<script setup lang="ts">
import type { ChatMessage } from '~/api/chat'
import { messageProse } from '~/utils/genui'
import { detectRoutinePrompt, onRoutineOriginsChange } from '~/utils/routineDelivery'
import { useVariantsStore } from '~/stores/variants'

interface Media { url: string; name?: string }
// `agentEmoji` is still accepted from older callers but no longer drawn: the speaker is the crew avatar.
// `agentId` defaults to whoever the crew timeline says wrote this message; `showName` marks a change of speaker.
const props = defineProps<{ msg: ChatMessage; sessionKey: string; agentEmoji?: string; agentId?: string; canRetry?: boolean; showAvatar?: boolean; showName?: boolean; feedback?: boolean; busy?: boolean; recap?: string[] }>()
const emit = defineEmits<{
  retry: []; rewind: []; split: []; share: []; continue: []; speak: [text?: string]; edit: [text: string]; dismiss: []
  rate: [signal: 'positive' | 'negative']; image: [url: string, all?: Media[]]; action: [text: string]
  cancelQueued: []
  quote: [text: string, kind: 'reply' | 'ask' | 'memory']
  card: [text: string]
}>()

const crew = useCrew()
const variants = useVariantsStore()
const toast = useToast()
const variantSet = computed(() => variants.get(props.sessionKey, props.msg))
const displayText = computed(() => variants.display(props.sessionKey, props.msg))
function stepVariant(delta: number) {
  const before = variantSet.value?.active
  const next = variants.step(props.sessionKey, props.msg, delta)
  if (!next || next.active === before) return
  if (variants.warnOnce(props.sessionKey)) {
    toast.info('Showing a saved answer', 'The assistant keeps the latest answer as context; your next message continues from it.')
  }
}
const originsRev = ref(0)
const stopOrigins = onRoutineOriginsChange(() => { originsRev.value++ })
onBeforeUnmount(stopOrigins)
// Derive from current origin metadata so cached/old messages and late cron.list sync still fold correctly.
const routinePrompt = computed(() => {
  void originsRev.value
  if (props.msg.role !== 'user') return null
  return detectRoutinePrompt(props.msg.text, props.sessionKey) ?? props.msg.routinePrompt ?? null
})
const speakerId = computed(() => props.agentId || crew.attribute(props.sessionKey, props.msg.createdAt))
const speaker = computed(() => crew.byId(speakerId.value))
const speakerName = computed(() => speaker.value?.name || speakerId.value)

const canRewind = computed(() => (props.msg.role === 'user' || props.msg.role === 'assistant') && props.msg.historyIndex !== undefined && !props.msg.streaming)
const canSplit = canRewind
const rewindLabel = computed(() => props.busy ? 'Stop and rewind' : 'Rewind')
const images = computed<Media[]>(() => props.msg.images ?? [])
const time = computed(() => (props.msg.createdAt ? new Date(props.msg.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ''))
const modelShort = computed(() => props.msg.model?.split('::').pop()?.replace(/@reasoning-\w+$/, ''))
const speed = computed(() => {
  const u = props.msg.usage
  return u?.output && u.durationMs ? `${Math.round(u.output / (u.durationMs / 1000))} tok/s` : ''
})
const channelLabel = computed(() => {
  const c = props.msg.channel
  return c ? `via ${c.channel_type ?? 'channel'}${c.sender_name || c.username ? ` · ${c.sender_name || c.username}` : ''}` : ''
})
const metaLine = computed(() => [modelShort.value, speed.value, time.value].filter(Boolean).join(' · '))
// Context menu: right-click on desktop, long-press (500 ms) on touch. Quoting respects a text
// selection inside the message; without one the whole message is quoted (trimmed).
const menu = ref<{ x: number; y: number } | null>(null)
const root = useTemplateRef<HTMLElement>('root')
const quoted = ref('')
// Selected-text quick popover (omp-stretch style): never edits the message, only acts on the excerpt.
const popover = ref<{ top: number; left?: number; right?: number; below: boolean } | null>(null)
const popText = ref('')
// Explain/Elaborate open a disposable deep-dive modal; they never post to the active chat.
const ephemeral = reactive<{ open: boolean; selection: string; excerpt: string }>({ open: false, selection: '', excerpt: '' })
let selectionTimer: ReturnType<typeof setTimeout> | null = null
const excerpt = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 400)

function closePopover() { popover.value = null }
function onSelectionChange() {
  if (selectionTimer) clearTimeout(selectionTimer)
  // Let the native selection handles settle before showing anything (mobile especially).
  selectionTimer = setTimeout(() => {
    if (menu.value) return closePopover()
    const sel = window.getSelection?.()
    const text = sel?.toString().trim() ?? ''
    if (!text || !sel?.anchorNode || !root.value?.contains(sel.anchorNode)) { closePopover(); return }
    const range = sel.getRangeAt(0)
    const rect = range.getBoundingClientRect()
    if (!rect || (!rect.width && !rect.height)) { closePopover(); return }
    popText.value = text.slice(0, 1200)
    const vw = window.innerWidth
    const anchorRight = rect.left + rect.width / 2 > vw / 2
    popover.value = {
      top: rect.top > 120 ? rect.top - 8 : rect.bottom + 8,
      below: !(rect.top > 120),
      ...(anchorRight ? { right: 8 } : { left: 8 }),
    }
  }, 300)
}
function hideOnPointerDown(e: PointerEvent) {
  const t = e.target as HTMLElement | null
  if (t?.closest('[role="toolbar"][aria-label="Selected text actions"], [role="menu"], [role="menuitem"]')) return
  closePopover()
}
function hideOnScroll() { closePopover() }
function hideOnEscape(e: KeyboardEvent) { if (e.key === 'Escape') closePopover() }
onMounted(() => {
  document.addEventListener('selectionchange', onSelectionChange)
  window.addEventListener('pointerdown', hideOnPointerDown, true)
  window.addEventListener('scroll', hideOnScroll, { capture: true, passive: true })
  window.addEventListener('keydown', hideOnEscape)
})
onBeforeUnmount(() => {
  if (selectionTimer) clearTimeout(selectionTimer)
  document.removeEventListener('selectionchange', onSelectionChange)
  window.removeEventListener('pointerdown', hideOnPointerDown, true)
  window.removeEventListener('scroll', hideOnScroll, true)
  window.removeEventListener('keydown', hideOnEscape)
})

/** Text of this message without raw UI JSON (assistant prose only); user text untouched. */
function visibleText(): string {
  return props.msg.role === 'assistant' ? messageProse(displayText.value || '') : (props.msg.text || '')
}
/** Full visible prose of this message, without UI JSON/code fences; ≤3000 chars. */
function sourceText(): string {
  let t = visibleText()
  t = t.replace(/```[\s\S]*?```/g, '\n')
  t = t.replace(/\r/g, '')
  return t.replace(/\s+/g, ' ').trim().slice(0, 3000)
}
function openEphemeral() {
  const text = (popText.value || quoted.value).replace(/\s+/g, ' ').trim().slice(0, 1200)
  if (!text) return
  ephemeral.selection = text
  ephemeral.excerpt = sourceText()
  ephemeral.open = true
  closePopover()
}
function elaborateSelection() { openEphemeral() }
/** Read the selection only (≤1200 chars) — never the prose that follows the block. */
function speakSelection() {
  const text = (popText.value || quoted.value).replace(/\s+/g, ' ').trim().slice(0, 1200)
  if (!text) return
  emit('speak', text)
  closePopover()
}
function sidechatSelection() {
  const text = excerpt(popText.value || quoted.value)
  if (!text) return
  // Existing Canvas sidechat path: the page opens Canvas with a fresh sidechat for the question.
  window.dispatchEvent(new CustomEvent('moltis:btw', { detail: { question: text } }))
  closePopover()
}
async function copySelection() {
  const text = popText.value || quoted.value
  try { await navigator.clipboard?.writeText(text) } catch { /* clipboard denied */ }
  closePopover()
}
function selectionInside(): string {
  const sel = window.getSelection?.()
  const text = sel?.toString().trim() ?? ''
  if (!text || !sel?.anchorNode || !root.value?.contains(sel.anchorNode)) return ''
  return text.slice(0, 1200)
}
function openMenu(e: MouseEvent) {
  closePopover()
  quoted.value = selectionInside() || visibleText().trim().slice(0, 1200)
  menu.value = { x: e.clientX, y: e.clientY }
}
let pressTimer: ReturnType<typeof setTimeout> | null = null
let pressedAt: { x: number; y: number } | null = null
function onPressStart(e: PointerEvent) {
  if (e.pointerType === 'mouse') return
  pressedAt = { x: e.clientX, y: e.clientY }
  pressTimer = setTimeout(() => {
    if (pressedAt) menu.value = { x: pressedAt.x, y: pressedAt.y }
    quoted.value = selectionInside() || visibleText().trim().slice(0, 1200)
    pressedAt = null
  }, 500)
}
function onPressMove(e: PointerEvent) {
  if (!pressedAt) return
  if (Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) > 12) cancelPress()
}
function cancelPress() { if (pressTimer) clearTimeout(pressTimer); pressTimer = null; pressedAt = null }
onBeforeUnmount(cancelPress)
const actions = computed(() => {
  const a: { label: string; icon: string; danger?: boolean; primary?: boolean; hint?: string; onSelect: () => void }[] = []
  const hasQuote = quoted.value.length > 0
  if (hasQuote) {
    a.push({ label: 'Elaborate', icon: 'lucide:text', primary: true, onSelect: elaborateSelection })
    a.push({ label: 'Ask a follow-up in main chat', hint: 'main chat', icon: 'lucide:message-circle-question', onSelect: () => emit('quote', quoted.value, 'ask') })
    a.push({ label: props.msg.role === 'user' ? 'Quote in reply' : 'Reply with quote', hint: 'main chat', icon: 'lucide:quote', onSelect: () => emit('quote', quoted.value, 'reply') })
    a.push({ label: 'Save to memory', icon: 'lucide:brain', onSelect: () => emit('quote', quoted.value, 'memory') })
    a.push({ label: 'Ask about this', icon: 'lucide:messages-square', onSelect: sidechatSelection })
    a.push({ label: 'Read selected text', icon: 'lucide:volume-2', onSelect: speakSelection })
    a.push({ label: 'Copy', icon: 'lucide:copy', onSelect: () => void navigator.clipboard?.writeText(quoted.value) })
    a.push({ label: 'Copy as card', icon: 'lucide:image', onSelect: () => emit('card', quoted.value) })
  }
  if (canSplit.value) a.push({ label: 'Split chat from here', icon: 'lucide:split', onSelect: () => emit('split') })
  if (canRewind.value) a.push({ label: props.busy ? 'Stop & rewind' : 'Rewind', icon: 'lucide:history', hint: props.busy ? 'stops reply' : undefined, onSelect: () => emit('rewind') })
  if (props.msg.role === 'assistant') {
    if (!props.msg.streaming) a.push({ label: 'Read aloud', icon: 'lucide:volume-2', onSelect: () => emit('speak') })
    if (props.canRetry) a.push({ label: 'Try again', icon: 'lucide:rotate-ccw', onSelect: () => emit('retry') })
  }
  return a
})
const moreItems = computed(() => {
  const items: { label: string; icon?: string; danger?: boolean; disabled?: boolean; onSelect: () => void }[] = []
  if (metaLine.value) items.push({ label: metaLine.value, icon: 'lucide:info', disabled: true, onSelect: () => {} })
  items.push({ label: 'Save to memory', icon: 'lucide:brain', onSelect: () => emit('quote', visibleText().trim(), 'memory') })
  items.push({ label: 'Read aloud', icon: 'lucide:volume-2', onSelect: () => emit('speak') })
  if (props.canRetry) items.push({ label: 'Try again', icon: 'lucide:rotate-ccw', onSelect: () => emit('retry') })
  if (canSplit.value) items.push({ label: 'Split chat from here', icon: 'lucide:split', onSelect: () => emit('split') })
  if (canRewind.value) items.push({ label: rewindLabel.value, icon: 'lucide:history', onSelect: () => emit('rewind') })
  items.push({ label: 'Share chat', icon: 'lucide:share', onSelect: () => emit('share') })
  if (props.feedback && props.msg.runId) {
    items.push({ label: 'Good reply', icon: 'lucide:thumbs-up', onSelect: () => emit('rate', 'positive') })
    items.push({ label: 'Bad reply', icon: 'lucide:thumbs-down', onSelect: () => emit('rate', 'negative') })
  }
  return items
})
const userMoreItems = computed(() => {
  const items: { label: string; icon?: string; danger?: boolean; onSelect: () => void }[] = []
  if (time.value) items.push({ label: time.value, icon: 'lucide:clock', onSelect: () => {} })
  if (props.msg.text && !props.msg.pending) items.push({ label: 'Edit and resend', icon: 'lucide:pencil', onSelect: () => emit('edit', props.msg.text!) })
  if (canSplit.value) items.push({ label: 'Split chat from here', icon: 'lucide:split', onSelect: () => emit('split') })
  if (canRewind.value) items.push({ label: rewindLabel.value, icon: 'lucide:history', onSelect: () => emit('rewind') })
  return items
})
function openImage(url: string, all?: Media[]) {
  // What this bubble knows: its own attachments plus whatever the markdown reply collected.
  emit('image', url, all?.length ? all : images.value)
}
</script>

<template>
  <!-- cron-injected task prompt / sessions_send report: one tiny folded row -->
  <div v-if="msg.role === 'user' && routinePrompt" class="min-w-0">
    <details class="group/routine rounded-xl border border-line bg-surface-2/40 px-3 py-1.5 text-[12px] text-faint">
      <summary class="flex cursor-pointer list-none items-center gap-1.5 select-none [&::-webkit-details-marker]:hidden">
        <Icon name="lucide:repeat" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
        <span class="min-w-0 truncate">Routine ran · {{ routinePrompt.routineName || 'Routine' }} · {{ time }}</span>
        <Icon name="lucide:chevron-down" class="ml-auto size-3 shrink-0 transition-transform group-open/routine:rotate-180" aria-hidden="true" />
      </summary>
      <div class="mt-1.5 max-h-64 overflow-y-auto border-t border-line pt-1.5 text-[12px] leading-relaxed whitespace-pre-wrap text-muted">{{ msg.text }}</div>
    </details>
  </div>

  <!-- user -->
  <div v-else-if="msg.role === 'user'" ref="root" @contextmenu.prevent="openMenu" @pointerdown="onPressStart" @pointermove="onPressMove" @pointerup="cancelPress" @pointercancel="cancelPress" :class="['group flex flex-col items-end gap-1.5 pl-10 sm:pl-24', (msg.pending || msg.queued || msg.outboxId) && 'opacity-70']">
    <span v-if="channelLabel" class="flex items-center gap-1 text-[11px] text-faint"><Icon name="lucide:messages-square" class="size-3" aria-hidden="true" />{{ channelLabel }}</span>
    <div v-if="images.length" class="flex flex-wrap justify-end gap-2">
      <ChatMediaFrame v-for="m in images" :key="m.url" :url="m.url" :name="m.name" compact @open="openImage(m.url)" />
    </div>
    <ChatMediaFrame v-for="d in msg.documents ?? []" :key="d.url" :url="d.url" kind="file" :name="d.name" :mime="d.mime" :size="d.size" />
    <div v-if="msg.text" :class="['max-w-full rounded-2xl rounded-br-md px-4 py-2.5 text-[16px] leading-relaxed break-words whitespace-pre-wrap text-fg', msg.failed ? 'bg-danger-soft' : 'bg-surface-2']">{{ msg.text }}</div>
    <div class="flex h-11 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
      <span v-if="msg.outboxId" class="flex items-center gap-1 px-1.5 text-meta text-muted"><Icon name="lucide:clock" class="size-3.5" aria-hidden="true" />Queued</span>
      <span v-else-if="msg.queued" class="flex items-center gap-1 px-1.5 text-meta text-accent"><Icon name="lucide:clock" class="size-3.5" />Up next</span>
      <span v-else-if="msg.pending" class="px-1.5 text-meta text-faint">Sending…</span>
      <span v-else-if="time" class="hidden px-1.5 text-meta text-faint sm:inline">{{ time }}</span>
      <UiIconButton v-if="msg.outboxId" icon="lucide:x" label="Cancel queued message" size="sm" class="sm:hidden" @click="emit('cancelQueued')" />
      <UiCopy v-if="msg.text" :value="msg.text" label="Copy message" />
      <span class="hidden items-center gap-0.5 sm:flex">
        <UiIconButton v-if="msg.outboxId" icon="lucide:x" label="Cancel queued message" size="sm" @click="emit('cancelQueued')" />
        <UiIconButton v-if="msg.text && !msg.pending" icon="lucide:pencil" label="Edit and resend" size="sm" @click="emit('edit', msg.text)" />
        <UiIconButton v-if="canSplit" icon="lucide:split" label="Split chat from here" size="sm" @click="emit('split')" />
        <UiIconButton v-if="canRewind" icon="lucide:history" :label="rewindLabel" size="sm" @click="emit('rewind')" />
      </span>
      <UiMenu class="sm:hidden" :items="userMoreItems" label="Message actions" />
    </div>
  </div>

  <!-- tool call -->
  <div v-else-if="msg.role === 'tool' && msg.tool" class="min-w-0">
    <ChatToolCard :tool="msg.tool" :session-key="sessionKey" :reasoning="msg.reasoning" />
    <div v-if="images.length" class="mt-2 flex flex-wrap gap-2">
      <ChatMediaFrame v-for="m in images" :key="m.url" :url="m.url" :name="m.name" @open="openImage(m.url)" />
    </div>
    <div v-if="msg.documents?.length" class="mt-2 flex flex-col gap-2">
      <ChatMediaFrame v-for="d in msg.documents" :key="d.url" :url="d.url" kind="file" :name="d.name" :mime="d.mime" :size="d.size" />
    </div>
  </div>

  <!-- error -->
  <div v-else-if="msg.role === 'error'" class="flex items-start gap-3 rounded-2xl bg-danger-soft p-3.5" role="alert">
    <Icon name="lucide:cloud-alert" class="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />
    <div class="min-w-0 flex-1">
      <p class="text-[15px] font-medium text-fg">{{ msg.error?.title || 'Something went wrong' }}</p>
      <p v-if="msg.error?.detail || msg.text" class="mt-0.5 text-[14px] break-words text-muted">{{ msg.error?.detail || msg.text }}</p>
      <div class="mt-2.5 flex flex-wrap gap-2">
        <UiButton v-if="msg.error?.canContinue" size="sm" variant="solid" icon="lucide:play" @click="emit('continue')">Keep going</UiButton>
        <UiButton v-if="canRetry" size="sm" icon="lucide:rotate-ccw" @click="emit('retry')">Try again</UiButton>
        <UiButton size="sm" variant="ghost" @click="emit('dismiss')">Dismiss</UiButton>
      </div>
    </div>
  </div>

  <!-- notices -->
  <div v-else-if="msg.role === 'notice'" class="flex flex-col items-center gap-1 py-1">
    <div class="flex w-full items-center gap-3 text-[13px] text-faint">
      <span class="h-px flex-1 bg-line" />
      <span class="flex max-w-[80%] items-center gap-1.5 text-center">
        <Icon :name="msg.compact ? 'lucide:shrink' : 'lucide:info'" class="size-3.5 shrink-0" aria-hidden="true" />
        <template v-if="msg.title"><strong class="font-semibold text-muted">{{ msg.title }}</strong> · </template>{{ msg.compact && !msg.text ? 'Conversation summarised to save memory' : msg.text }}
      </span>
      <span class="h-px flex-1 bg-line" />
    </div>
    <details v-if="msg.compact?.summary" class="max-w-xl text-[13px] text-muted">
      <summary class="cursor-pointer text-center text-faint hover:text-fg">Show summary</summary>
      <ChatMarkdown :text="msg.compact.summary" class="mt-2 rounded-2xl bg-surface-2 p-3 !text-[14px]" />
    </details>
  </div>

  <!-- assistant -->
  <div v-else ref="root" class="group min-w-0" @contextmenu.prevent="openMenu" @pointerdown="onPressStart" @pointermove="onPressMove" @pointerup="cancelPress" @pointercancel="cancelPress">
    <div class="min-w-0">
      <div v-if="showName" class="mb-1 flex min-w-0 items-center gap-2">
        <UiAgentAvatar v-if="showAvatar" :id="speakerId" :name="speakerName" :size="20" accent />
        <span class="truncate text-[13px] font-medium text-fg">{{ speakerName }}</span>
        <span v-if="speaker?.role" class="truncate text-meta text-faint">{{ speaker.role }}</span>
      </div>
      <ChatThinking v-if="msg.reasoning" :text="messageProse(msg.reasoning)" :duration-ms="msg.usage?.durationMs" />
      <ChatMarkdown v-if="displayText" :text="displayText" :streaming="msg.streaming" @image="openImage" @action="(t) => emit('action', t)" />
      <p v-if="msg.aborted" class="mt-1 flex items-center gap-1.5 text-[13px] text-faint"><Icon name="lucide:square" class="size-3" />Stopped</p>
      <div v-if="images.length" class="mt-2 flex flex-wrap gap-2">
        <ChatMediaFrame v-for="m in images" :key="m.url" :url="m.url" :name="m.name" @open="openImage(m.url)" />
      </div>
      <div v-if="msg.documents?.length" class="mt-2 flex flex-col gap-2">
        <ChatMediaFrame v-for="d in msg.documents ?? []" :key="d.url" :url="d.url" kind="file" :name="d.name" :mime="d.mime" :size="d.size" />
      </div>
      <div v-if="!msg.streaming && displayText" :class="['-ml-1 flex min-h-11 flex-wrap items-center gap-0.5 transition-opacity', variantSet && variantSet.variants.length > 1 ? 'opacity-100' : 'opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100']">
        <UiCopy :value="visibleText()" label="Copy reply" />
        <div v-if="variantSet && variantSet.variants.length > 1" class="mx-1 flex shrink-0 items-center gap-0.5 rounded-pill bg-surface-2/60 px-0.5" role="group" aria-label="Answer variants">
          <UiIconButton icon="lucide:chevron-left" label="Previous answer" size="sm" :disabled="variantSet.active === 0" @click="stepVariant(-1)" />
          <span class="min-w-7 text-center text-[11px] text-muted tabular-nums" aria-live="polite">{{ variantSet.active + 1 }}/{{ variantSet.variants.length }}</span>
          <UiIconButton icon="lucide:chevron-right" label="Next answer" size="sm" :disabled="variantSet.active === variantSet.variants.length - 1" @click="stepVariant(1)" />
        </div>
        <span class="hidden items-center gap-0.5 sm:flex">
          <UiIconButton icon="lucide:brain" label="Save to memory" size="sm" @click="emit('quote', visibleText().trim(), 'memory')" />
          <UiIconButton icon="lucide:volume-2" label="Read aloud" size="sm" @click="emit('speak')" />
          <UiIconButton v-if="canRetry" icon="lucide:rotate-ccw" label="Try again" size="sm" @click="emit('retry')" />
          <UiIconButton v-if="canSplit" icon="lucide:split" label="Split chat from here" size="sm" @click="emit('split')" />
          <UiIconButton v-if="canRewind" icon="lucide:history" :label="rewindLabel" size="sm" @click="emit('rewind')" />
          <UiIconButton icon="lucide:share" label="Share chat" size="sm" @click="emit('share')" />
          <template v-if="feedback && msg.runId">
            <UiIconButton icon="lucide:thumbs-up" label="Good reply" size="sm" :active="msg.feedback === 'positive'" @click="emit('rate', 'positive')" />
            <UiIconButton icon="lucide:thumbs-down" label="Bad reply" size="sm" :active="msg.feedback === 'negative'" @click="emit('rate', 'negative')" />
          </template>
          <span class="ml-1.5 truncate text-meta text-faint">{{ metaLine }}</span>
        </span>
        <UiMenu class="sm:hidden" :items="moreItems" label="Reply actions" />
      </div>
    </div>
  </div>
  <Teleport to="body">
    <div
      v-if="popover"
      role="toolbar"
      aria-label="Selected text actions"
      class="fixed z-[var(--z-popover)] flex max-w-[calc(100vw-16px)] flex-wrap items-center gap-0.5 rounded-pill bg-surface px-1 py-1 shadow-lift"
      :style="{
        top: `${popover.top}px`,
        left: popover.left !== undefined ? `${popover.left}px` : undefined,
        right: popover.right !== undefined ? `${popover.right}px` : undefined,
        transform: popover.below ? 'none' : 'translateY(-100%)',
      }"
    >
      <button type="button" class="press rounded-pill px-2 py-1 text-[12px] font-medium text-accent hover:bg-surface-3" aria-label="Elaborate on selected text" @click="elaborateSelection">
        <Icon name="lucide:text" class="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />Elaborate
      </button>
      <button type="button" class="press rounded-pill px-2 py-1 text-[12px] text-fg hover:bg-surface-3" aria-label="Read selected text aloud" @click="speakSelection">
        <Icon name="lucide:volume-2" class="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />Read
      </button>
      <button type="button" class="press rounded-pill px-2 py-1 text-[12px] text-fg hover:bg-surface-3" aria-label="Copy selected text" @click="copySelection">
        <Icon name="lucide:copy" class="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />Copy
      </button>
      <UiMenu
        :items="[
          { label: 'Ask a follow-up in main chat', hint: 'main chat', icon: 'lucide:message-circle-question', onSelect: () => emit('quote', popText, 'ask') },
          { label: 'Reply with quote', hint: 'main chat', icon: 'lucide:quote', onSelect: () => emit('quote', popText, 'reply') },
          { label: 'Save to memory', icon: 'lucide:brain', onSelect: () => emit('quote', popText, 'memory') },
          { label: 'Copy as card', icon: 'lucide:image', onSelect: () => { emit('card', popText); closePopover() } },
          { label: 'Ask about this', icon: 'lucide:messages-square', onSelect: sidechatSelection },
        ]"
        label="More selected text actions"
      >
        <template #trigger>
          <button type="button" class="press rounded-pill px-2 py-1 text-[12px] text-muted hover:bg-surface-3" aria-label="More selected text actions">
            <Icon name="lucide:ellipsis" class="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />More
          </button>
        </template>
      </UiMenu>
    </div>
  </Teleport>

  <ChatMessageMenu v-if="menu" :x="menu.x" :y="menu.y" :actions="actions" @close="menu = null" />

  <ChatEphemeralThread
    v-model:open="ephemeral.open"
    :selection="ephemeral.selection"
    :recap="recap"
    :source-excerpt="ephemeral.excerpt"
    :source-session-key="sessionKey"
  />
</template>
