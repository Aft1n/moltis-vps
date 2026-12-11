<script setup lang="ts">
import type { ChatMessage } from '~/api/chat'

interface Media { url: string; name?: string }
const props = defineProps<{ msg: ChatMessage; sessionKey: string; agentEmoji?: string; canRetry?: boolean; showAvatar?: boolean; feedback?: boolean }>()
const emit = defineEmits<{
  retry: []; fork: []; share: []; continue: []; speak: []; edit: [text: string]; dismiss: []
  rate: [signal: 'positive' | 'negative']; image: [url: string, all?: Media[]]; action: [text: string]
  cancelQueued: []
  quote: [text: string, kind: 'reply' | 'ask' | 'memory']
}>()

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
// Context menu: right-click on desktop, long-press (500 ms) on touch. Quoting respects a text
// selection inside the message; without one the whole message is quoted (trimmed).
const menu = ref<{ x: number; y: number } | null>(null)
const root = useTemplateRef<HTMLElement>('root')
const quoted = ref('')
function selectionInside(): string {
  const sel = window.getSelection?.()
  const text = sel?.toString().trim() ?? ''
  if (!text || !sel?.anchorNode || !root.value?.contains(sel.anchorNode)) return ''
  return text.slice(0, 1200)
}
function openMenu(e: MouseEvent) {
  quoted.value = selectionInside() || (props.msg.text ?? '').trim().slice(0, 1200)
  menu.value = { x: e.clientX, y: e.clientY }
}
let pressTimer: ReturnType<typeof setTimeout> | null = null
let pressedAt: { x: number; y: number } | null = null
function onPressStart(e: PointerEvent) {
  if (e.pointerType === 'mouse') return
  pressedAt = { x: e.clientX, y: e.clientY }
  pressTimer = setTimeout(() => {
    if (pressedAt) menu.value = { x: pressedAt.x, y: pressedAt.y }
    quoted.value = selectionInside() || (props.msg.text ?? '').trim().slice(0, 1200)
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
  const a: { label: string; icon: string; danger?: boolean; hint?: string; onSelect: () => void }[] = []
  const hasQuote = quoted.value.length > 0
  if (hasQuote) {
    a.push({ label: props.msg.role === 'user' ? 'Quote in reply' : 'Reply with quote', icon: 'lucide:quote', onSelect: () => emit('quote', quoted.value, 'reply') })
    a.push({ label: 'Ask a follow-up', icon: 'lucide:message-circle-question', onSelect: () => emit('quote', quoted.value, 'ask') })
    a.push({ label: 'Save to memory', icon: 'lucide:brain', onSelect: () => emit('quote', quoted.value, 'memory') })
    a.push({ label: 'Copy', icon: 'lucide:copy', onSelect: () => void navigator.clipboard?.writeText(quoted.value) })
  }
  if (props.msg.role === 'assistant') {
    if (!props.msg.streaming) a.push({ label: 'Read aloud', icon: 'lucide:volume-2', onSelect: () => emit('speak') })
    if (props.canRetry) a.push({ label: 'Try again', icon: 'lucide:rotate-ccw', onSelect: () => emit('retry') })
    if (props.msg.historyIndex !== undefined) a.push({ label: 'Fork from here', icon: 'lucide:git-branch', onSelect: () => emit('fork') })
  }
  return a
})
function openImage(url: string, all?: Media[]) {
  // What this bubble knows: its own attachments plus whatever the markdown reply collected.
  emit('image', url, all?.length ? all : images.value)
}
</script>

<template>
  <!-- user -->
  <div v-if="msg.role === 'user'" ref="root" @contextmenu.prevent="openMenu" @pointerdown="onPressStart" @pointermove="onPressMove" @pointerup="cancelPress" @pointercancel="cancelPress" :class="['group flex flex-col items-end gap-1.5 pl-10 sm:pl-24', (msg.pending || msg.queued || msg.outboxId) && 'opacity-70']">
    <span v-if="channelLabel" class="flex items-center gap-1 text-[11px] text-faint"><Icon name="lucide:messages-square" class="size-3" aria-hidden="true" />{{ channelLabel }}</span>
    <div v-if="images.length" class="flex flex-wrap justify-end gap-2">
      <ChatMediaFrame v-for="m in images" :key="m.url" :url="m.url" :name="m.name" compact @open="openImage(m.url)" />
    </div>
    <ChatMediaFrame v-for="d in msg.documents ?? []" :key="d.url" :url="d.url" kind="file" :name="d.name" :mime="d.mime" :size="d.size" />
    <ChatMediaFrame v-if="msg.audio" :url="msg.audio" kind="audio" name="Voice message" />
    <div v-if="msg.text" :class="['max-w-full rounded-[22px] rounded-br-md px-4 py-2.5 text-[16px] leading-relaxed break-words whitespace-pre-wrap text-fg', msg.failed ? 'bg-danger-soft' : 'bg-surface-3']">{{ msg.text }}</div>
    <div class="flex h-8 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
      <span v-if="msg.outboxId" class="flex items-center gap-1 px-1.5 text-[11px] text-muted"><Icon name="lucide:clock" class="size-3" aria-hidden="true" />Queued</span>
      <span v-else-if="msg.queued" class="flex items-center gap-1 px-1.5 text-[11px] text-accent"><Icon name="lucide:clock" class="size-3" />Up next</span>
      <span v-else-if="msg.pending" class="px-1.5 text-[11px] text-faint">Sending…</span>
      <span v-else-if="time" class="px-1.5 text-[11px] text-faint">{{ time }}</span>
      <UiIconButton v-if="msg.outboxId" icon="lucide:x" label="Cancel queued message" size="sm" class="!size-8" @click="emit('cancelQueued')" />
      <UiCopy v-if="msg.text" :value="msg.text" label="Copy message" />
      <UiIconButton v-if="msg.text && !msg.pending" icon="lucide:pencil" label="Edit and resend" size="sm" class="!size-8" @click="emit('edit', msg.text)" />
    </div>
  </div>

  <!-- tool call -->
  <div v-else-if="msg.role === 'tool' && msg.tool" class="sm:pl-11">
    <ChatToolCard :tool="msg.tool" :session-key="sessionKey" :reasoning="msg.reasoning" />
    <div v-if="images.length" class="mt-2 flex flex-wrap gap-2">
      <ChatMediaFrame v-for="m in images" :key="m.url" :url="m.url" :name="m.name" @open="openImage(m.url)" />
    </div>
    <div v-if="msg.documents?.length" class="mt-2 flex flex-col gap-2">
      <ChatMediaFrame v-for="d in msg.documents" :key="d.url" :url="d.url" kind="file" :name="d.name" :mime="d.mime" :size="d.size" />
    </div>
  </div>

  <!-- error -->
  <div v-else-if="msg.role === 'error'" class="flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger-soft p-3.5 sm:ml-11" role="alert">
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
  <div v-else ref="root" class="group flex gap-3" @contextmenu.prevent="openMenu" @pointerdown="onPressStart" @pointermove="onPressMove" @pointerup="cancelPress" @pointercancel="cancelPress">
    <div class="hidden w-8 shrink-0 pt-0.5 sm:block">
      <span v-if="showAvatar" class="grid size-8 place-items-center rounded-pill bg-surface-2 text-lg ring-1 ring-line" aria-hidden="true">{{ agentEmoji || '✨' }}</span>
    </div>
    <div class="min-w-0 flex-1">
      <ChatThinking v-if="msg.reasoning" :text="msg.reasoning" :duration-ms="msg.usage?.durationMs" />
      <ChatMarkdown v-if="msg.text" :text="msg.text" :streaming="msg.streaming" @image="openImage" @action="(t) => emit('action', t)" />
      <p v-if="msg.aborted" class="mt-1 flex items-center gap-1.5 text-[13px] text-faint"><Icon name="lucide:square" class="size-3" />Stopped</p>
      <div v-if="images.length" class="mt-2 flex flex-wrap gap-2">
        <ChatMediaFrame v-for="m in images" :key="m.url" :url="m.url" :name="m.name" @open="openImage(m.url)" />
      </div>
      <div v-if="msg.documents?.length || msg.audio" class="mt-2 flex flex-col gap-2">
        <ChatMediaFrame v-if="msg.audio" :url="msg.audio" kind="audio" name="Spoken reply" />
        <ChatMediaFrame v-for="d in msg.documents ?? []" :key="d.url" :url="d.url" kind="file" :name="d.name" :mime="d.mime" :size="d.size" />
      </div>
      <div v-if="!msg.streaming && msg.text" class="-ml-2 flex h-9 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
        <UiCopy :value="msg.text" label="Copy reply" />
        <UiIconButton v-if="!msg.audio" icon="lucide:volume-2" label="Read aloud" size="sm" class="!size-8" @click="emit('speak')" />
        <UiIconButton v-if="canRetry" icon="lucide:rotate-ccw" label="Try again" size="sm" class="!size-8" @click="emit('retry')" />
        <UiIconButton v-if="msg.historyIndex !== undefined" icon="lucide:git-branch" label="Fork from here" size="sm" class="!size-8" @click="emit('fork')" />
        <UiIconButton icon="lucide:share" label="Share chat" size="sm" class="!size-8" @click="emit('share')" />
        <template v-if="feedback && msg.runId">
          <UiIconButton icon="lucide:thumbs-up" label="Good reply" size="sm" class="!size-8" :active="msg.feedback === 'positive'" @click="emit('rate', 'positive')" />
          <UiIconButton icon="lucide:thumbs-down" label="Bad reply" size="sm" class="!size-8" :active="msg.feedback === 'negative'" @click="emit('rate', 'negative')" />
        </template>
        <span class="ml-1.5 truncate text-[11px] text-faint">
          <template v-if="modelShort">{{ modelShort }}</template>
          <template v-if="speed"> · {{ speed }}</template>
          <template v-if="time"> · {{ time }}</template>
        </span>
      </div>
    </div>
  </div>
  <ChatMessageMenu v-if="menu" :x="menu.x" :y="menu.y" :actions="actions" @close="menu = null" />
</template>
