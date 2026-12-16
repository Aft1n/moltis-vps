<script setup lang="ts">
const props = withDefaults(defineProps<{ side?: 'right' | 'bottom' | 'left'; title?: string; description?: string; width?: string; z?: number }>(), { side: 'right', width: '28rem', z: 50 })
const open = defineModel<boolean>('open', { default: false })
const mobile = useMediaQuery('(max-width: 639px)')
const eff = computed(() => (mobile.value && props.side === 'right' ? 'bottom' : props.side))
const titleId = useId()
const descId = useId()

// drag-to-dismiss for bottom sheets
const drag = reactive({ y: 0, active: false, start: 0, t: 0 })
function down(e: PointerEvent) {
  if (eff.value !== 'bottom') return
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
  if (drag.y > 120 || v > 0.6) open.value = false
  drag.y = 0
}

const panelCls = computed(() => ({
  right: 'top-2 right-2 bottom-2 rounded-2xl',
  left: 'top-2 left-2 bottom-2 rounded-2xl',
  bottom: 'inset-x-0 bottom-0 mx-auto max-h-[92dvh] rounded-t-2xl sm:bottom-3 sm:max-w-xl sm:rounded-2xl',
}[eff.value]))
const transitionName = computed(() => `sheet-${eff.value}`)
</script>

<template>
  <UiOverlay :open="open" :z="z" @close="open = false">
    <Transition :name="transitionName">
      <section
        v-if="open"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="title ? titleId : undefined"
        :aria-describedby="description ? descId : undefined"
        tabindex="-1"
        :class="['pointer-events-auto absolute flex flex-col bg-surface shadow-lift outline-none', panelCls]"
        :style="{
          width: eff === 'bottom' ? undefined : `min(${width}, calc(100vw - 1rem))`,
          transform: drag.y ? `translateY(${drag.y}px)` : undefined,
          transition: drag.active ? 'none' : undefined,
        }"
      >
        <div
          v-if="eff === 'bottom'"
          class="flex shrink-0 cursor-grab touch-none justify-center pt-2.5 pb-1 active:cursor-grabbing"
          @pointerdown="down"
          @pointermove="move"
          @pointerup="up"
          @pointercancel="up"
        >
          <span class="h-1.5 w-11 rounded-pill bg-line-strong" aria-hidden="true" />
        </div>
        <header v-if="title || $slots.header" class="flex shrink-0 items-start gap-3 px-5 pt-4 pb-3 sm:px-6 sm:pt-5">
          <div class="min-w-0 flex-1">
            <slot name="header">
              <h2 :id="titleId" class="text-title font-semibold text-fg">{{ title }}</h2>
              <p v-if="description" :id="descId" class="mt-1 text-sm text-muted">{{ description }}</p>
            </slot>
          </div>
          <UiIconButton icon="lucide:x" label="Close" size="sm" class="-mt-1 -mr-2" @click="open = false" />
        </header>
        <div class="scroll-y min-h-0 flex-1 px-5 pb-5 sm:px-6"><slot /></div>
        <footer v-if="$slots.footer" class="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6">
          <slot name="footer" />
        </footer>
        <div v-else-if="eff === 'bottom'" class="pb-safe" />
      </section>
    </Transition>
  </UiOverlay>
</template>

<style scoped>
.sheet-right-enter-active, .sheet-left-enter-active, .sheet-bottom-enter-active { transition: transform var(--dur-calm) var(--ease-out), opacity var(--dur-quick) var(--ease-out); }
.sheet-right-leave-active, .sheet-left-leave-active, .sheet-bottom-leave-active { transition: transform var(--dur-quick) var(--ease-out), opacity var(--dur-tap) var(--ease-out); }
.sheet-right-enter-from, .sheet-right-leave-to { transform: translateX(calc(100% + 1rem)); opacity: 0.6; }
.sheet-left-enter-from, .sheet-left-leave-to { transform: translateX(calc(-100% - 1rem)); opacity: 0.6; }
.sheet-bottom-enter-from, .sheet-bottom-leave-to { transform: translateY(100%); }
</style>
