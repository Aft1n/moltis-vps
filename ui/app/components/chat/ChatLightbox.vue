<script setup lang="ts">
// Fullscreen image viewer: swipe (follows the finger, 40px snap), arrows, keyboard, pinch/wheel/
// double-tap zoom, counter and dots. One viewer for every image surface in the app.
import { isBroken, markBroken, type Media } from '~/utils/media'

const props = defineProps<{ images: Media[] }>()
const open = defineModel<boolean>('open', { default: false })
const index = defineModel<number>('index', { default: 0 })
const current = computed(() => props.images[index.value])
const count = computed(() => props.images.length)
const many = computed(() => count.value > 1)

const SWIPE = 40 // px before a drag becomes a page turn
const view = reactive({ scale: 1, x: 0, y: 0 })
const drag = reactive({ active: false, x: 0, startX: 0, moved: false })
const pointers = new Map<number, { x: number; y: number }>()
let pinchStart = 0
let scaleStart = 1
let last = { x: 0, y: 0 }
let lastTap = 0
let swipedAt = 0
const animating = ref(true)
const failed = ref(false)

function reset() {
  view.scale = 1
  view.x = 0
  view.y = 0
  drag.x = 0
  drag.active = false
  drag.moved = false
}

/** Clamped paging (the counter says where you are); drags past the ends resist instead of jumping. */
function go(d: number) {
  const n = index.value + d
  if (n >= 0 && n < count.value) index.value = n
}

// Preload neighbours so a swipe lands on a decoded image; reset zoom on every page turn.
watch([index, open], ([i]) => {
  reset()
  failed.value = false
  animating.value = true
  if (!open.value) return
  for (const d of [1, -1]) {
    const next = props.images[i + d]
    if (next && !isBroken(next.url)) new Image().src = next.url
  }
}, { immediate: true })
watch(() => current.value?.url, () => { failed.value = false })

function dist() {
  const [a, b] = [...pointers.values()]
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}
function down(e: PointerEvent) {
  // Capture keeps the tracking outside the stage, but a synthetic pointer (tests, CDP touch)
  // has no active pointer to capture and throws; the drag must start anyway.
  try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* no active pointer */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  animating.value = false
  last = { x: e.clientX, y: e.clientY }
  drag.startX = e.clientX
  drag.x = 0
  drag.moved = false
  drag.active = true
  if (pointers.size === 2) {
    drag.active = false
    pinchStart = dist()
    scaleStart = view.scale
  }
}
function move(e: PointerEvent) {
  if (!pointers.has(e.pointerId)) return
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pointers.size === 2 && pinchStart) {
    view.scale = Math.min(6, Math.max(1, scaleStart * (dist() / pinchStart)))
  } else if (pointers.size === 1 && view.scale > 1) {
    view.x += e.clientX - last.x
    view.y += e.clientY - last.y
    drag.moved = true
  } else if (pointers.size === 1 && drag.active) {
    const dx = e.clientX - drag.startX
    const edge = (index.value === 0 && dx > 0) || (index.value === count.value - 1 && dx < 0)
    drag.x = edge ? dx / 3 : dx
    if (Math.abs(dx) > 8) drag.moved = true
  }
  last = { x: e.clientX, y: e.clientY }
}
function up(e: PointerEvent) {
  if (!pointers.has(e.pointerId)) return
  pointers.delete(e.pointerId)
  animating.value = true
  if (pointers.size < 2) pinchStart = 0
  if (pointers.size) return
  const dx = drag.x
  const moved = drag.moved
  const now = performance.now()
  drag.active = false
  // While zoomed a drag pans and never pages; a second tap fits the image again.
  if (view.scale > 1.02) {
    const tapped = !moved && now - lastTap < 280
    lastTap = tapped ? 0 : now
    if (tapped) reset()
    drag.x = 0
    return
  }
  if (Math.abs(dx) >= SWIPE) {
    reset()
    go(dx < 0 ? 1 : -1)
    swipedAt = now
    return
  }
  const tapped = !moved && now - lastTap < 280
  reset()
  if (tapped) {
    view.scale = 2.5
    lastTap = 0
  } else lastTap = now
}
// If capture failed and the finger leaves the stage, the window still sees the release.
function endOutside(e: PointerEvent) { if (pointers.has(e.pointerId)) up(e) }
/** Window capture phase: runs before any focused element or sheet handler can swallow the key. */
function onKeyDown(e: KeyboardEvent) {
  if (!open.value) return
  if (e.key === 'Escape' || e.key === 'Esc') {
    e.preventDefault()
    e.stopPropagation()
    open.value = false
    return
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'ArrowRight') {
    e.preventDefault()
    go(1)
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    go(-1)
  }
}
// Back closes the preview, not the chat (shared overlay history: see useBackClose).
useBackClose(open)

onMounted(() => {
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('pointerup', endOutside, true)
  window.addEventListener('pointercancel', endOutside, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown, true)
  window.removeEventListener('pointerup', endOutside, true)
  window.removeEventListener('pointercancel', endOutside, true)
})

function wheel(e: WheelEvent) {
  e.preventDefault()
  view.scale = Math.min(6, Math.max(1, view.scale * (e.deltaY < 0 ? 1.12 : 0.89)))
  if (view.scale === 1) reset()
}
function backdrop() {
  // A drag that just ended must not be read as a click on the empty space.
  if (performance.now() - swipedAt < 350) return
  if (view.scale === 1) open.value = false
}
function onImageError() {
  failed.value = true
  markBroken(current.value?.url)
}
function dot(i: number) {
  index.value = i
}

</script>

<template>
  <UiOverlay :open="open" :z="75" scrim-class="!bg-[oklch(0.1_0.01_60/0.92)] backdrop-blur-md" @close="open = false">
    <Transition name="fade">
      <div v-if="open && current" class="pointer-events-auto absolute inset-0 flex flex-col overflow-hidden" role="dialog" aria-modal="true" aria-label="Image viewer">
        <div class="relative z-10 flex shrink-0 items-center gap-1.5 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-1 text-[oklch(0.95_0.02_85)] sm:px-3">
          <span class="min-w-0 flex-1 truncate px-2 text-sm opacity-80">{{ current.name || 'Image' }}</span>
          <span v-if="many" class="shrink-0 px-1 font-mono text-[12.5px] tabular-nums opacity-80" role="status" aria-live="polite">{{ index + 1 }} / {{ count }}</span>
          <a :href="current.url" :download="current.name || ''" target="_blank" rel="noopener" class="press grid size-11 shrink-0 place-items-center rounded-pill hover:bg-white/10" aria-label="Download">
            <Icon name="lucide:download" class="size-5" />
          </a>
          <button type="button" class="press grid size-11 shrink-0 place-items-center rounded-pill hover:bg-white/10" aria-label="Close" @click="open = false">
            <Icon name="lucide:x" class="size-5" />
          </button>
        </div>

        <div
          class="relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden"
          @pointerdown="down"
          @pointermove="move"
          @pointerup="up"
          @pointercancel="up"
          @wheel="wheel"
          @click.self="backdrop"
        >
          <!-- a refused source still says what it was and offers the file -->
          <a v-if="failed || isBroken(current.url)" :href="current.url" target="_blank" rel="noopener"
            class="pointer-events-auto flex max-w-[min(90%,22rem)] flex-col items-center gap-2 rounded-2xl border border-white/20 px-5 py-4 text-center text-sm text-white/80">
            <Icon name="lucide:image-off" class="size-6" aria-hidden="true" />
            <span class="break-all">Image unavailable — open the file</span>
          </a>
          <Transition v-else name="pop" mode="out-in">
            <img
              :key="current.url"
              :src="current.url"
              :alt="current.name || 'Image'"
              draggable="false"
              class="max-h-full max-w-full object-contain select-none"
              :style="{
                transform: `translate(${drag.x + view.x}px, ${view.y}px) scale(${view.scale})`,
                transition: animating && !drag.active ? 'transform 0.3s var(--ease-out)' : 'none',
                cursor: view.scale > 1 ? 'grab' : 'zoom-in',
              }"
              @error="onImageError"
            />
          </Transition>
        </div>

        <div v-if="many" class="relative z-10 flex shrink-0 flex-col items-center gap-2 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
          <div class="flex items-center gap-2">
            <button type="button" class="press grid size-11 place-items-center rounded-pill bg-white/10 text-white disabled:opacity-30" :disabled="index === 0" aria-label="Previous image" @click="go(-1)">
              <Icon name="lucide:chevron-left" class="size-5" />
            </button>
            <div v-if="count <= 8" class="flex items-center gap-1.5 px-1">
              <button v-for="(m, i) in images" :key="m.url" type="button" :aria-label="`Image ${i + 1}`" :aria-current="i === index ? 'true' : undefined"
                :class="['press size-2.5 rounded-pill transition-colors', i === index ? 'bg-white' : 'bg-white/35 hover:bg-white/60']" @click="dot(i)" />
            </div>
            <button type="button" class="press grid size-11 place-items-center rounded-pill bg-white/10 text-white disabled:opacity-30" :disabled="index === count - 1" aria-label="Next image" @click="go(1)">
              <Icon name="lucide:chevron-right" class="size-5" />
            </button>
          </div>
          <p class="text-[11px] text-white/45">Swipe or use ← →</p>
        </div>
      </div>
    </Transition>
  </UiOverlay>
</template>
