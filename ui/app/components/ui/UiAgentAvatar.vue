<script setup lang="ts">
// Cartoon avatar for a crew member (never an emoji). Falls back to initials only if generation fails.
import { agentAvatar } from '~/utils/avatar'
const props = withDefaults(defineProps<{ id: string; name?: string; size?: number; ring?: boolean }>(), { size: 36, ring: false })
const svg = computed(() => {
  try { return agentAvatar(props.id, { size: Math.max(props.size * 2, 64) }) } catch { return '' }
})
const initials = computed(() => (props.name || props.id).trim().slice(0, 2).toUpperCase())
</script>
<template>
  <span
    :style="{ width: `${size}px`, height: `${size}px` }"
    :class="['inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-surface-3', ring && 'ring-2 ring-surface']"
    :aria-label="name || id" role="img"
  >
    <!-- eslint-disable-next-line vue/no-v-html -- DiceBear SVG for a known seed, generated locally -->
    <span v-if="svg" class="block h-full w-full [&>svg]:h-full [&>svg]:w-full" v-html="svg" />
    <span v-else class="text-[11px] font-semibold text-muted">{{ initials }}</span>
  </span>
</template>
