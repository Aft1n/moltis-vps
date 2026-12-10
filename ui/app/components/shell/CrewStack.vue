<script setup lang="ts">
// Overlapping cartoon avatars for the crew (up to three), used as the "Create / Crew" button.
import type { AgentPersona } from '~/api/agents'
const props = withDefaults(defineProps<{ agents: AgentPersona[]; size?: number }>(), { size: 26 })
const shown = computed(() => props.agents.slice(0, 3))
const palette = ['var(--c-accent)', 'var(--c-c2, #9d8cff)', 'var(--c-success)']
</script>
<template>
  <span class="flex items-center -space-x-2" aria-hidden="true">
    <span v-for="(a, i) in shown" :key="a.id" class="grid place-items-center rounded-full border-2 border-surface bg-surface-2 shadow-soft"
      :style="{ width: `${size}px`, height: `${size}px`, boxShadow: `0 0 0 1.5px ${palette[i % 3]}55`, zIndex: shown.length - i }">
      <span :style="{ fontSize: `${Math.round(size * 0.52)}px` }">{{ a.emoji || '🤖' }}</span>
    </span>
    <span v-if="!shown.length" class="grid place-items-center rounded-full border-2 border-surface bg-surface-2 text-muted shadow-soft" :style="{ width: `${size}px`, height: `${size}px` }">
      <Icon name="lucide:users-round" class="size-3.5" />
    </span>
  </span>
</template>
