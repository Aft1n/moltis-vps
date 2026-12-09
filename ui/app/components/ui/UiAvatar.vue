<script setup lang="ts">
const props = withDefaults(defineProps<{ emoji?: string; src?: string; name?: string; size?: number; ring?: boolean }>(), { size: 40 })
const failed = ref(false)
watch(() => props.src, () => (failed.value = false))
const initials = computed(() => (props.name ?? '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?')
const hue = computed(() => [...(props.name ?? '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 40))
</script>

<template>
  <span
    :class="['relative inline-grid shrink-0 place-items-center overflow-hidden rounded-pill bg-surface-3 select-none', ring && 'ring-2 ring-accent ring-offset-2 ring-offset-bg']"
    :style="{ width: `${size}px`, height: `${size}px`, fontSize: `${size * (emoji ? 0.52 : 0.38)}px` }"
    :role="name ? 'img' : undefined"
    :aria-label="name"
  >
    <img v-if="src && !failed" :src="src" :alt="name ?? ''" class="size-full object-cover" loading="lazy" @error="failed = true">
    <span v-else-if="emoji" aria-hidden="true" class="leading-none">{{ emoji }}</span>
    <span
      v-else
      aria-hidden="true"
      class="grid size-full place-items-center font-semibold"
      :style="{ background: `linear-gradient(140deg, oklch(0.82 0.09 ${hue}), oklch(0.72 0.11 ${(hue + 60) % 360}))`, color: 'oklch(0.25 0.04 60)' }"
    >{{ initials }}</span>
  </span>
</template>
