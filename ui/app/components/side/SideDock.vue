<script setup lang="ts">
// The chat's side panel: a flush column. The chat header toggles it; ≥768px it slides in on the
// right at full height (the page pads its content), below that a full-height pane slides over the chat.
import type { ChatMessage } from '~/api/chat'
import { BROWSER_OPEN_EVENT, useBrowserHandoff, type BrowserHandoffRequest } from '~/composables/useBrowserHandoff'

defineProps<{
  messages: ChatMessage[]
  sessionKey: string
  status: { replying: boolean; thinking: boolean }
}>()
const emit = defineEmits<{
  action: [text: string]
  image: [url: string, all: { url: string; name?: string }[]]
  jump: [msgId: string]
}>()
const open = defineModel<boolean>('open', { default: false })
const width = defineModel<number>('width', { default: 384 })

const desktop = useMediaQuery('(min-width: 768px)')
const browserRequest = ref<BrowserHandoffRequest | null>(null)
const handoff = useBrowserHandoff()
const question = ref('')
const panel = useTemplateRef<HTMLElement>('panel')
const STORAGE = 'moltis:canvas-open'
let restore: HTMLElement | null = null

// A "/btw" or a status pill calls show(): open the side panel, with a fresh sidechat when a question arrives.
function show(q = '') {
  question.value = q
  open.value = true
  // One-shot: once the panel has mounted it must not re-send this question when it remounts
  // (desktop↔phone resize, or opening again).
  if (q) nextTick(() => { question.value = '' })
}

onMounted(() => {
  if (desktop.value && localStorage.getItem(STORAGE) === '1') open.value = true
  window.addEventListener(BROWSER_OPEN_EVENT, onBrowserOpen)
})
onUnmounted(() => window.removeEventListener(BROWSER_OPEN_EVENT, onBrowserOpen))

// A `browser` block hands a live page to the side panel: the dock opens on the browser pane.
function onBrowserOpen() {
  browserRequest.value = handoff.state.request
  open.value = true
}
const savedWidth = () => {
  try {
    const n = Number(localStorage.getItem('moltis:canvas-width'))
    return n >= 360 && n <= 640 ? n : null
  } catch { return null }
}
onMounted(() => {
  const saved = savedWidth()
  if (saved) width.value = saved
})
watch(width, (v) => {
  try { localStorage.setItem('moltis:canvas-width', String(Math.round(v))) } catch { /* private mode */ }
})
// Desktop resize: drag the drawer's left edge; width persists.
const resizing = ref(false)
function startResize(e: PointerEvent) {
  if (!desktop.value) return
  resizing.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  e.preventDefault()
}
function moveResize(e: PointerEvent) {
  if (!resizing.value) return
  width.value = Math.min(640, Math.max(360, Math.round(window.innerWidth - e.clientX)))
}
function endResize() {
  resizing.value = false
}

watch(open, (v) => {
  if (desktop.value) localStorage.setItem(STORAGE, v ? '1' : '0')
})
watch(open, async (v) => {
  if (v) {
    restore = document.activeElement as HTMLElement | null
    await nextTick()
    panel.value?.focus({ preventScroll: true })
  } else {
    question.value = '' // a /btw question is sent once, not again on the next open
    browserRequest.value = null
    if (restore) {
      const el = restore
      restore = null
      await nextTick()
      if (el.isConnected) el.focus?.({ preventScroll: true })
    }
  }
})

function onKey(e: KeyboardEvent) {
  if (!open.value) return
  if (e.key === 'Escape') {
    e.preventDefault()
    open.value = false
    return
  }
  if (e.key !== 'Tab' || desktop.value || !panel.value) return
  // aria-modal on the phone pane: keep Tab inside it.
  const items = [...panel.value.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter((n) => n.offsetParent !== null)
  if (!items.length) return
  const first = items[0]!
  const last = items[items.length - 1]!
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

const kbInset = ref(0)
function syncViewport() {
  const vv = window.visualViewport
  // iOS does not resize the layout viewport for the keyboard: lift the pane above it.
  kbInset.value = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0
}
onMounted(() => {
  window.visualViewport?.addEventListener('resize', syncViewport)
  window.visualViewport?.addEventListener('scroll', syncViewport)
  syncViewport()
})
onUnmounted(() => {
  window.visualViewport?.removeEventListener('resize', syncViewport)
  window.visualViewport?.removeEventListener('scroll', syncViewport)
})
defineExpose({ show })
</script>

<template>
  <!-- Desktop: flush column on the right edge, full height of the chat page. -->
  <Transition name="dock">
    <section
      v-if="open && desktop"
      id="canvas-dock"
      ref="panel"
      role="dialog"
      aria-label="Side panel"
      tabindex="-1"
      class="absolute inset-y-0 right-0 z-[var(--z-panel)] flex max-w-[92vw] flex-col overflow-hidden border-l border-line bg-surface outline-none"
      :style="{ width: `${width}px` }"
    >
      <div
        class="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize touch-none transition-colors hover:bg-accent/30"
        :class="resizing ? 'bg-accent/40' : ''"
        aria-hidden="true"
        @pointerdown="startResize"
        @pointermove="moveResize"
        @pointerup="endResize"
        @pointercancel="endResize"
      />
      <SideChatSidePanel
        :messages="messages"
        :session-key="sessionKey"
        :status="status"
        :initial-question="question"
        :browser="browserRequest"
        @action="emit('action', $event)"
        @image="(url, all) => emit('image', url, all)"
        @jump="emit('jump', $event)"
        @close="open = false"
      />
    </section>
  </Transition>

  <!-- Phone: scrim + full-height pane from the right. -->
  <Transition name="fade">
    <div v-if="open && !desktop" class="fixed inset-0 z-[var(--z-panel)] bg-scrim" aria-hidden="true" @click="open = false" />
  </Transition>
  <Transition name="dock">
    <section
      v-if="open && !desktop"
      id="canvas-dock"
      ref="panel"
      role="dialog"
      aria-modal="true"
      aria-label="Side panel"
      tabindex="-1"
      class="fixed top-0 right-0 bottom-0 z-[var(--z-sheet)] flex w-full max-w-md flex-col overflow-hidden border-l border-line bg-surface pt-[env(safe-area-inset-top)] outline-none"
      :style="kbInset ? { bottom: `${kbInset}px` } : undefined"
    >
      <SideChatSidePanel
        class="min-h-0 flex-1"
        :messages="messages"
        :session-key="sessionKey"
        :status="status"
        :initial-question="question"
        :browser="browserRequest"
        @action="emit('action', $event)"
        @image="(url, all) => emit('image', url, all)"
        @jump="emit('jump', $event)"
        @close="open = false"
      />
    </section>
  </Transition>
</template>

<style scoped>
.dock-enter-active { transition: transform 0.38s var(--ease-out); }
.dock-leave-active { transition: transform 0.22s var(--ease-out); }
.dock-enter-from, .dock-leave-to { transform: translateX(100%); }
@media (prefers-reduced-motion: reduce) {
  .dock-enter-active, .dock-leave-active { transition: opacity 0.15s linear; }
  .dock-enter-from, .dock-leave-to { transform: none; opacity: 0; }
}
</style>
