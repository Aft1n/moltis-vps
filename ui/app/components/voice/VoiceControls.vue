<script setup lang="ts">
import type { MicAction } from '~/utils/voice-state'

const props = defineProps<{ mic: MicAction; disabled?: boolean }>()
const emit = defineEmits<{ start: []; stop: [] }>()

const HOLD_MS = 420
let downAt = 0
let gesture: 'start' | 'stop' | null = null
let suppressClick = false

const label = computed(() => ({
  talk: 'Start talking',
  stop: 'Stop listening',
  interrupt: 'Interrupt and talk',
  busy: 'Working on your voice',
}[props.mic]))

const hint = computed(() => (props.mic === 'stop' ? 'Tap to send · keep talking' : props.mic === 'interrupt' ? 'Tap to interrupt' : 'Tap to talk · hold to talk'))

// A tap starts and latches; a hold starts on press and stops on release.
function down() {
  if (props.disabled || props.mic === 'busy') return
  downAt = performance.now()
  gesture = props.mic === 'stop' ? 'stop' : 'start'
  if (gesture === 'start') emit('start')
}

function up() {
  if (!downAt) return
  const held = performance.now() - downAt
  downAt = 0
  if (gesture === 'start' && held >= HOLD_MS) {
    suppressClick = true
    gesture = null
    emit('stop')
  }
}

function click() {
  const g = gesture
  gesture = null
  if (suppressClick) {
    suppressClick = false
    return
  }
  if (g === 'stop') {
    emit('stop')
    return
  }
  if (g === 'start') return // the press already latched listening
  // Keyboard activation has no pointer gesture: follow the current mic affordance.
  if (props.disabled || props.mic === 'busy') return
  if (props.mic === 'stop') emit('stop')
  else emit('start')
}
</script>

<template>
  <div class="flex flex-col items-center gap-3">
    <div class="relative grid place-items-center">
      <span
        v-if="mic === 'stop' && !disabled"
        aria-hidden="true"
        class="absolute size-[7.5rem] rounded-full bg-accent/20 ring-pulse"
      />
      <button
        type="button"
        :aria-label="label"
        :aria-pressed="mic === 'stop'"
        :aria-disabled="disabled || mic === 'busy' || undefined"
        :disabled="disabled || mic === 'busy'"
        :class="[
          'press relative grid size-24 touch-manipulation place-items-center rounded-full border shadow-lift transition-[background-color,color,transform] duration-300 select-none sm:size-28',
          mic === 'stop'
            ? 'border-danger/40 bg-danger text-bg'
            : mic === 'interrupt'
              ? 'border-accent/50 bg-accent/15 text-accent backdrop-blur'
              : mic === 'busy'
                ? 'border-line bg-surface-2 text-muted'
                : 'border-accent/50 bg-accent text-accent-fg shadow-glow',
        ]"
        @pointerdown="down"
        @pointerup="up"
        @pointercancel="gesture = null; downAt = 0"
        @lostpointercapture="up"
        @click="click"
      >
        <UiSpinner v-if="mic === 'busy'" :size="28" />
        <Icon v-else :name="mic === 'stop' ? 'lucide:square' : 'lucide:mic'" class="size-9" aria-hidden="true" />
      </button>
    </div>
    <p class="flex flex-wrap items-center justify-center gap-1.5 text-center text-[13px] text-muted">
      <span>{{ hint }}</span>
      <span class="inline-flex items-center gap-1"><UiKbd>Space</UiKbd> toggles</span>
    </p>
  </div>
</template>

<style scoped>
@keyframes ring-pulse {
  0% { transform: scale(0.82); opacity: 0.55; }
  70% { transform: scale(1.14); opacity: 0; }
  100% { transform: scale(1.14); opacity: 0; }
}
.ring-pulse { animation: ring-pulse 2s ease-out infinite; }

@media (prefers-reduced-motion: reduce) {
  .ring-pulse { display: none; }
}
</style>
