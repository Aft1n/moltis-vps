<script setup lang="ts">
// Live screenshot of the page. The <img> is sized to the exact painted aspect
// box so its bounds equal the painted pixels; clicks map back to CSS viewport
// pixels through mapClientToCssPoint (handles letterboxing and DPR).
import { fitImageBox, mapClientToCssPoint } from '~/utils/browser'

const props = withDefaults(defineProps<{
  src: string | null
  scale?: number
  busy?: boolean
  alt?: string
}>(), { alt: 'Browser screenshot', scale: 1 })
const emit = defineEmits<{
  pick: [point: { x: number; y: number; button: 'left' | 'right' | 'middle' }]
  scroll: [payload: { deltaX: number; deltaY: number; x?: number; y?: number }]
}>()

const box = useTemplateRef<HTMLElement>('box')
const img = useTemplateRef<HTMLImageElement>('img')
const natural = ref({ width: 0, height: 0 })
const container = ref({ width: 0, height: 0 })
const painted = computed(() => fitImageBox(container.value.width, container.value.height, natural.value.width, natural.value.height))
const ripple = ref<{ x: number; y: number; id: number } | null>(null)
let rippleTimer: number | undefined
let resizeObserver: ResizeObserver | null = null

function measure() {
  const el = box.value
  if (el) container.value = { width: el.clientWidth, height: el.clientHeight }
}

function loaded(e: Event) {
  const el = e.target as HTMLImageElement
  natural.value = { width: el.naturalWidth || 0, height: el.naturalHeight || 0 }
  measure()
}

function pointerDown(e: PointerEvent) {
  const el = img.value
  if (!el || !el.naturalWidth || !el.naturalHeight) return
  const rect = el.getBoundingClientRect()
  const point = mapClientToCssPoint(rect, el.naturalWidth, el.naturalHeight, e.clientX, e.clientY, props.scale > 0 ? props.scale : 1)
  if (!point) return
  const button = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left'
  emit('pick', { ...point, button })
  const boxRect = box.value?.getBoundingClientRect()
  if (boxRect) {
    ripple.value = { x: e.clientX - boxRect.left, y: e.clientY - boxRect.top, id: Date.now() }
    clearTimeout(rippleTimer)
    rippleTimer = window.setTimeout(() => (ripple.value = null), 500)
  }
}

let scrollTimer: number | undefined
let pendingScroll = { deltaX: 0, deltaY: 0, x: undefined as number | undefined, y: undefined as number | undefined }

function wheel(e: WheelEvent) {
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
  const el = img.value
  if (el && el.naturalWidth) {
    const rect = el.getBoundingClientRect()
    const point = mapClientToCssPoint(rect, el.naturalWidth, el.naturalHeight, e.clientX, e.clientY, props.scale > 0 ? props.scale : 1)
    if (point) { pendingScroll.x = point.x; pendingScroll.y = point.y }
  }
  pendingScroll.deltaX += e.deltaX * unit
  pendingScroll.deltaY += e.deltaY * unit
  if (scrollTimer !== undefined) return
  scrollTimer = window.setTimeout(() => {
    scrollTimer = undefined
    const payload = {
      deltaX: Math.round(pendingScroll.deltaX),
      deltaY: Math.round(pendingScroll.deltaY),
      x: pendingScroll.x,
      y: pendingScroll.y,
    }
    pendingScroll = { deltaX: 0, deltaY: 0, x: undefined, y: undefined }
    if (payload.deltaX || payload.deltaY) emit('scroll', payload)
  }, 80)
}

onMounted(() => {
  measure()
  if (box.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(measure)
    resizeObserver.observe(box.value)
  }
})
onUnmounted(() => {
  resizeObserver?.disconnect()
  clearTimeout(rippleTimer)
  clearTimeout(scrollTimer)
})
</script>

<template>
  <div ref="box" class="relative flex h-full min-h-0 w-full items-center justify-center overflow-hidden bg-surface-2" @wheel.prevent="wheel">
    <img
      v-if="src"
      ref="img"
      :src="src"
      :alt="alt"
      class="block max-w-none shrink-0 cursor-crosshair select-none"
      :style="painted.width > 0 && painted.height > 0 ? { width: `${painted.width}px`, height: `${painted.height}px` } : { maxWidth: '100%', maxHeight: '100%' }"
      draggable="false"
      @load="loaded"
      @pointerdown="pointerDown"
      @contextmenu.prevent
    >
    <div v-else class="flex h-full w-full items-center justify-center gap-2 text-sm text-faint">
      <UiSpinner :size="16" />
      <span>Waiting for a browser frame…</span>
    </div>

    <span v-if="busy" class="pointer-events-none absolute top-2 right-2 grid size-6 place-items-center rounded-pill bg-surface/80 text-muted shadow-sm" aria-hidden="true">
      <UiSpinner :size="14" />
    </span>

    <span
      v-if="ripple"
      :key="ripple.id"
      class="browser-ripple pointer-events-none absolute size-8 rounded-pill border-2 border-accent bg-accent/25"
      :style="{ left: `${ripple.x}px`, top: `${ripple.y}px` }"
      aria-hidden="true"
    />
  </div>
</template>

<style scoped>
.browser-ripple {
  transform: translate(-50%, -50%);
  animation: browser-ripple 0.5s ease-out forwards;
}
@keyframes browser-ripple {
  from {
    opacity: 0.8;
    transform: translate(-50%, -50%) scale(0.4);
  }
  to {
    opacity: 0;
    transform: translate(-50%, -50%) scale(1.5);
  }
}
</style>
