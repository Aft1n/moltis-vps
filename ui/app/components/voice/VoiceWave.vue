<script setup lang="ts">
// Live bars while listening (real mic peaks), a gentle travelling wave while speaking.
const props = withDefaults(defineProps<{
  levels?: number[]
  mode?: 'live' | 'speaking' | 'idle'
}>(), { levels: () => [], mode: 'idle' })

const bars = computed(() => Array.from({ length: 20 }, (_, i) => props.levels.at(-20 + i) ?? 0))
</script>

<template>
  <div class="flex h-11 items-end justify-center gap-[3px]" aria-hidden="true">
    <span
      v-for="(v, i) in bars"
      :key="i"
      :class="[
        'w-[3px] rounded-pill bg-accent/75 transition-[height,opacity] duration-100',
        mode === 'idle' && 'opacity-25',
        mode === 'speaking' && 'voice-bar',
      ]"
      :style="mode === 'speaking'
        ? { height: '18px', animationDelay: `${i * -90}ms` }
        : { height: `${Math.round(3 + Math.min(1, v) * 34)}px`, opacity: 0.25 + Math.min(1, v) * 0.6 }"
    />
  </div>
</template>

<style scoped>
/* 20 bars, 90ms apart: a reading wave, not a strobe. */
@keyframes voice-bar {
  0%, 100% { transform: scaleY(0.35); }
  50% { transform: scaleY(1.6); }
}
.voice-bar { height: 18px; transform-origin: center; animation: voice-bar 1.1s ease-in-out infinite; }

@media (prefers-reduced-motion: reduce) {
  .voice-bar { animation: none; transform: scaleY(0.8); }
}
</style>
