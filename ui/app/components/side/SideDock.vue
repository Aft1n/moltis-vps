<script setup lang="ts">
// Canvas: the agent side panel, one tap away on every screen. ≥768px a slim right-edge handle
// that slides a drawer over the scroll area; below that the header opens a bottom sheet.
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
}>()
const open = defineModel<boolean>('open', { default: false })
const width = defineModel<number>('width', { default: 384 })

const desktop = useMediaQuery('(min-width: 768px)')
const browserRequest = ref<BrowserHandoffRequest | null>(null)
const handoff = useBrowserHandoff()
const question = ref('')
const panel = useTemplateRef<HTMLElement>('panel')
const handle = useTemplateRef<HTMLElement>('handle')
const STORAGE = 'moltis:canvas-open'
let restore: HTMLElement | null = null

// A "/btw" or a status pill calls show(): open Canvas, with a fresh sidechat when a question arrives.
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

// A `browser` block hands a live page to Canvas: the dock opens on the browser pane.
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
      else handle.value?.focus({ preventScroll: true })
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
  // aria-modal on the phone sheet: keep Tab inside it.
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

// Swipe-down on the sheet's grip.
const drag = reactive({ y: 0, active: false, start: 0, t: 0 })
const kbInset = ref(0)
function syncViewport() {
  const vv = window.visualViewport
  // iOS does not resize the layout viewport for the keyboard: lift the sheet above it.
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
function down(e: PointerEvent) {
  if (desktop.value) return
  drag.active = true
  drag.start = e.clientY
  drag.t = performance.now()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!drag.active) return
  const dy = e.clientY - drag.start
  drag.y = dy > 0 ? dy : dy / 6
}
function up() {
  if (!drag.active) return
  const v = drag.y / Math.max(1, performance.now() - drag.t)
  drag.active = false
  if (drag.y > 110 || v > 0.6) open.value = false
  drag.y = 0
}

defineExpose({ show })
</script>

<template>
  <!-- Desktop: the edge handle, always a tap away. -->
  <button
    v-if="desktop && !open"
    ref="handle"
    type="button"
    class="group absolute top-1/2 right-0 z-30 flex h-28 w-7 -translate-y-1/2 flex-col items-center justify-center gap-2 rounded-l-xl border border-r-0 border-line glass text-faint transition-colors hover:text-accent press"
    aria-expanded="false"
    aria-controls="canvas-dock"
    aria-label="Open Canvas"
    @click="show()"
  >
    <span class="size-1.5 shrink-0 rounded-pill bg-line-strong group-hover:bg-accent" :class="status.thinking || status.replying ? 'bg-accent' : ''" aria-hidden="true" />
    <span class="[writing-mode:vertical-rl] text-[10px] font-semibold tracking-[0.22em] text-faint uppercase group-hover:text-accent">Canvas</span>
  </button>

  <!-- Desktop: the drawer, over the scroll area only (the page pads its content). -->
  <Transition name="dock">
    <section
      v-if="open && desktop"
      id="canvas-dock"
      ref="panel"
      role="dialog"
      aria-label="Canvas"
      tabindex="-1"
      class="absolute top-12 right-0 bottom-0 z-40 flex max-w-[92vw] flex-col overflow-hidden rounded-l-3xl border border-r-0 border-line glass shadow-lift outline-none"
      :style="{ width: `${width}px` }"
    >
      <div
        class="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize touch-none hover:bg-accent/30"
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
        @close="open = false"
      />
    </section>
  </Transition>

  <!-- Phone: scrim + bottom sheet. -->
  <Transition name="fade">
    <div v-if="open && !desktop" class="fixed inset-0 z-40 bg-scrim" aria-hidden="true" @click="open = false" />
  </Transition>
  <Transition name="sheet">
    <section
      v-if="open && !desktop"
      id="canvas-dock"
      ref="panel"
      role="dialog"
      aria-modal="true"
      aria-label="Canvas"
      tabindex="-1"
      class="fixed inset-x-0 top-[env(safe-area-inset-top)] bottom-0 z-50 flex flex-col overflow-hidden rounded-t-3xl border-t border-line glass shadow-lift outline-none"
      :style="{
        transform: drag.y ? `translateY(${drag.y}px)` : undefined,
        transition: drag.active ? 'none' : undefined,
        bottom: kbInset ? `${kbInset}px` : undefined,
      }"
    >
      <div
        class="flex shrink-0 cursor-grab touch-none justify-center pt-2.5 pb-1 active:cursor-grabbing"
        aria-hidden="true"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
      >
        <span class="h-1.5 w-11 rounded-pill bg-line-strong" />
      </div>
      <SideChatSidePanel
        class="min-h-0 flex-1"
        :messages="messages"
        :session-key="sessionKey"
        :status="status"
        :initial-question="question"
        :browser="browserRequest"
        @action="emit('action', $event)"
        @image="(url, all) => emit('image', url, all)"
        @close="open = false"
      />
      <div class="shrink-0 pb-safe" />
    </section>
  </Transition>
</template>

<style scoped>
.dock-enter-active { transition: transform 0.5s var(--ease-spring), opacity 0.2s var(--ease-out); }
.dock-leave-active { transition: transform 0.22s var(--ease-out), opacity 0.15s var(--ease-out); }
.dock-enter-from, .dock-leave-to { transform: translateX(calc(100% + 1rem)); opacity: 0.5; }
.sheet-enter-active { transition: transform 0.5s var(--ease-spring); }
.sheet-leave-active { transition: transform 0.25s var(--ease-out); }
.sheet-enter-from, .sheet-leave-to { transform: translateY(100%); }
@media (prefers-reduced-motion: reduce) {
  .dock-enter-from, .dock-leave-to, .sheet-enter-from, .sheet-leave-to { transform: none; }
}
</style>
