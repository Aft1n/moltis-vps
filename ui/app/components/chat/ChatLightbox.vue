<script setup lang="ts">
// Fullscreen image viewer: swipe/arrow between images, pinch / wheel / double-tap zoom, drag to pan.
const props = defineProps<{ images: { url: string; name?: string }[] }>()
const open = defineModel<boolean>('open', { default: false })
const index = defineModel<number>('index', { default: 0 })
const current = computed(() => props.images[index.value])

const view = reactive({ scale: 1, x: 0, y: 0 })
const pointers = new Map<number, { x: number; y: number }>()
let pinchStart = 0
let scaleStart = 1
let last = { x: 0, y: 0 }
let swipeStartX = 0
let lastTap = 0
const animating = ref(true)

function reset() {
  view.scale = 1
  view.x = 0
  view.y = 0
}
watch([index, open], reset)

function go(d: number) {
  const n = index.value + d
  if (n >= 0 && n < props.images.length) index.value = n
}
function dist() {
  const [a, b] = [...pointers.values()]
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}
function down(e: PointerEvent) {
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  animating.value = false
  last = { x: e.clientX, y: e.clientY }
  swipeStartX = e.clientX
  if (pointers.size === 2) {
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
  }
  last = { x: e.clientX, y: e.clientY }
}
function up(e: PointerEvent) {
  pointers.delete(e.pointerId)
  animating.value = true
  if (pointers.size < 2) pinchStart = 0
  if (pointers.size) return
  if (view.scale <= 1.02) {
    reset()
    const dx = e.clientX - swipeStartX
    if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1)
    const now = performance.now()
    if (Math.abs(dx) < 8 && now - lastTap < 280) view.scale = 2.5
    lastTap = now
  } else {
    const now = performance.now()
    if (now - lastTap < 280) reset()
    lastTap = now
  }
}
function wheel(e: WheelEvent) {
  e.preventDefault()
  view.scale = Math.min(6, Math.max(1, view.scale * (e.deltaY < 0 ? 1.12 : 0.89)))
  if (view.scale === 1) reset()
}
onKeyStroke('ArrowRight', () => open.value && go(1))
onKeyStroke('ArrowLeft', () => open.value && go(-1))
</script>

<template>
  <UiOverlay :open="open" :z="75" scrim-class="!bg-[oklch(0.1_0.01_60/0.92)] backdrop-blur-md" @close="open = false">
    <Transition name="fade">
      <div v-if="open && current" class="pointer-events-auto absolute inset-0 flex flex-col" role="dialog" aria-modal="true" aria-label="Image viewer">
        <div class="relative z-10 flex items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-[oklch(0.95_0.02_85)]">
          <span class="min-w-0 flex-1 truncate px-2 text-sm opacity-80">{{ current.name || '' }}<template v-if="images.length > 1"> · {{ index + 1 }} / {{ images.length }}</template></span>
          <a :href="current.url" :download="current.name || ''" target="_blank" rel="noopener" class="press grid size-11 place-items-center rounded-pill hover:bg-white/10" aria-label="Download">
            <Icon name="lucide:download" class="size-5" />
          </a>
          <button type="button" class="press grid size-11 place-items-center rounded-pill hover:bg-white/10" aria-label="Close" @click="open = false">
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
          @click.self="view.scale === 1 && (open = false)"
        >
          <Transition name="pop" mode="out-in">
            <img
              :key="current.url"
              :src="current.url"
              :alt="current.name || 'Image'"
              draggable="false"
              class="max-h-full max-w-full object-contain select-none"
              :style="{
                transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                transition: animating ? 'transform 0.35s var(--ease-out)' : 'none',
                cursor: view.scale > 1 ? 'grab' : 'zoom-in',
              }"
            >
          </Transition>
        </div>
        <div v-if="images.length > 1" class="relative z-10 hidden justify-center gap-2 pb-6 sm:flex">
          <button type="button" class="press grid size-11 place-items-center rounded-pill bg-white/10 text-white disabled:opacity-30" :disabled="index === 0" aria-label="Previous image" @click="go(-1)">
            <Icon name="lucide:chevron-left" class="size-5" />
          </button>
          <button type="button" class="press grid size-11 place-items-center rounded-pill bg-white/10 text-white disabled:opacity-30" :disabled="index === images.length - 1" aria-label="Next image" @click="go(1)">
            <Icon name="lucide:chevron-right" class="size-5" />
          </button>
        </div>
      </div>
    </Transition>
  </UiOverlay>
</template>
