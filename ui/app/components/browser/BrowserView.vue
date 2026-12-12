<script setup lang="ts">
// Screenshot of the agent's page. Clicks are mapped from displayed pixels back to
// CSS viewport pixels with the screenshot device scale factor; BrowserControl
// resolves the element and issues the click.
const props = withDefaults(defineProps<{
  src: string | null
  scale?: number
  busy?: boolean
  alt?: string
  /** Fit the screenshot to the pane; off shows it at actual CSS size in a scroll box. */
  fit?: boolean
}>(), { alt: 'Browser screenshot', scale: 1, fit: true })
const emit = defineEmits<{ pick: [point: { x: number; y: number }] }>()

const img = useTemplateRef<HTMLImageElement>('img')
const ripple = ref<{ x: number; y: number; id: number } | null>(null)
/** Natural width divided by the capture scale = the page's CSS width. */
const actualWidth = ref(0)
let rippleTimer: number | undefined

function loaded(e: Event) {
  const el = e.target as HTMLImageElement
  actualWidth.value = Math.round((el.naturalWidth || 0) / (props.scale > 0 ? props.scale : 1))
}

function down(e: PointerEvent) {
  const el = img.value
  if (!el || !el.naturalWidth || props.busy) return
  const rect = el.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const px = ((e.clientX - rect.left) / rect.width) * el.naturalWidth
  const py = ((e.clientY - rect.top) / rect.height) * el.naturalHeight
  emit('pick', { x: px / (props.scale > 0 ? props.scale : 1), y: py / (props.scale > 0 ? props.scale : 1) })
  ripple.value = { x: e.clientX - rect.left, y: e.clientY - rect.top, id: Date.now() }
  clearTimeout(rippleTimer)
  rippleTimer = window.setTimeout(() => (ripple.value = null), 500)
}

onUnmounted(() => clearTimeout(rippleTimer))
</script>

<template>
  <div class="relative rounded-xl border border-line bg-surface-2" :class="fit ? 'overflow-hidden' : 'scroll-y max-h-[70dvh] overflow-auto'">
    <img
      v-if="src"
      ref="img"
      :src="src"
      :alt="alt"
      class="block h-auto"
      :class="[fit ? 'max-h-[70dvh] w-full object-contain' : 'max-w-none', busy ? 'cursor-wait' : 'cursor-crosshair']"
      :style="fit || !actualWidth ? undefined : { width: `${actualWidth}px` }"
      draggable="false"
      @load="loaded"
      @pointerdown.prevent="down"
    >
    <div v-else class="flex aspect-[16/10] max-h-[70dvh] items-center justify-center gap-2 text-sm text-faint">
      <UiSpinner :size="16" />
      <span>Waiting for a browser frame…</span>
    </div>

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
