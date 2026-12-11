<script setup lang="ts">
// Cartoon avatar for a crew member (never an emoji). Uses the saved override for this id, or the
// props / deterministic DiceBear character. Falls back to initials only if generation fails.
import { agentAvatar, type AvatarStyle } from '~/utils/avatar'
import { crewColor } from '~/utils/crew'
// `accent` rings the avatar in this agent's own colour (same colour the chat, panel and sidebar use); `busy` pulses it.
const props = withDefaults(defineProps<{ id: string; name?: string; size?: number; ring?: boolean; accent?: boolean; busy?: boolean; style?: AvatarStyle; seed?: string }>(), { size: 36, ring: false, accent: false, busy: false })
const { get } = useAgentAvatars()
const svg = computed(() => {
  const saved = get(props.id)
  try {
    return agentAvatar(props.id, {
      size: Math.max(props.size * 2, 64),
      style: props.style ?? saved?.style,
      seed: props.seed ?? saved?.seed,
    })
  } catch { return '' }
})
const initials = computed(() => (props.name || props.id).trim().slice(0, 2).toUpperCase())
</script>
<template>
  <span
    :style="{ width: `${size}px`, height: `${size}px`, ...(accent ? { boxShadow: `0 0 0 2px var(--c-bg), 0 0 0 3.5px ${crewColor(id)}` } : {}) }"
    :class="['inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-surface-3', ring && 'ring-2 ring-surface', busy && 'animate-pulse']"
    :aria-label="name || id" role="img"
  >
    <!-- eslint-disable-next-line vue/no-v-html -- DiceBear SVG for a known seed, generated locally -->
    <span v-if="svg" class="block h-full w-full [&>svg]:h-full [&>svg]:w-full" v-html="svg" />
    <span v-else class="text-[11px] font-semibold text-muted">{{ initials }}</span>
  </span>
</template>
