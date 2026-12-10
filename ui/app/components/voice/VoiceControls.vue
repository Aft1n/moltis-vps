<script setup lang="ts">
import type { MicAction } from '~/utils/voice-state'

// One mic button: start hands-free, then it is a mute toggle. No send button exists.
const props = defineProps<{
  mic: MicAction
  live?: boolean
  muted?: boolean
  listening?: boolean
}>()
const emit = defineEmits<{ toggle: [] }>()

const label = computed(() => ({
  start: 'Start talking',
  mute: 'Mute microphone',
  unmute: 'Unmute microphone',
  off: 'Microphone unavailable',
  busy: 'Getting the microphone ready',
}[props.mic]))
const hint = computed(() => ({
  start: 'Tap to start · Space',
  mute: 'Mic on — tap to mute · Space',
  unmute: 'Mic off — tap to resume · Space',
  off: 'Allow the microphone in your browser',
  busy: 'Getting the microphone ready…',
}[props.mic]))
const busy = computed(() => props.mic === 'off' || props.mic === 'busy')
const pulse = computed(() => props.listening && !props.muted && !busy.value)
</script>

<template>
  <div class="flex flex-col items-center gap-3">
    <div class="relative grid place-items-center">
      <span
        v-if="pulse"
        aria-hidden="true"
        class="absolute size-[7.5rem] rounded-full bg-accent/20 ring-pulse"
      />
      <button
        type="button"
        :aria-label="label"
        :aria-pressed="live && !muted"
        :aria-disabled="busy || undefined"
        :disabled="busy"
        :class="[
          'press relative grid size-24 touch-manipulation place-items-center rounded-full border shadow-lift transition-[background-color,color,transform] duration-300 select-none sm:size-28',
          mic === 'unmute'
            ? 'border-line-strong bg-surface-2 text-muted hover:text-fg'
            : mic === 'mute'
              ? 'border-accent/50 bg-accent/15 text-accent backdrop-blur'
              : mic === 'busy'
                ? 'border-line bg-surface-2 text-muted'
                : mic === 'off'
                  ? 'border-line bg-surface-2 text-faint'
                  : 'border-accent/50 bg-accent text-accent-fg shadow-glow',
        ]"
        @click="emit('toggle')"
      >
        <UiSpinner v-if="mic === 'busy'" :size="28" />
        <Icon
          v-else
          :name="mic === 'unmute' || mic === 'off' ? 'lucide:mic-off' : 'lucide:mic'"
          class="size-9"
          aria-hidden="true"
        />
      </button>
    </div>
    <p class="flex flex-wrap items-center justify-center gap-1.5 text-center text-[13px] text-muted">
      <span>{{ hint }}</span>
      <span class="inline-flex items-center gap-1"><UiKbd>Esc</UiKbd> exits</span>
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
