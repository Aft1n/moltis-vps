<script setup lang="ts">
// Up to three crew avatars packed as a triangle that sits fully inside a circle (the "crew" button beside New chat).
// The open chat's agent comes first so the button hints at who is on duty.
import type { CrewMember } from '~/composables/useCrew'
const props = withDefaults(defineProps<{ agents: CrewMember[]; activeId?: string; size?: number }>(), { size: 40 })
const shown = computed(() => {
  const first = props.agents.find((a) => a.id === props.activeId)
  return [first, ...props.agents.filter((a) => a !== first)].filter((a): a is CrewMember => !!a).slice(0, 3)
})
// Avatar diameter and offsets are fractions of the circle so any `size` stays inside it.
const d = computed(() => Math.round(props.size * 0.46))
const spots = computed(() => {
  const s = props.size
  const pad = Math.round(s * 0.08)
  const top = Math.round(s * 0.07)
  const low = s - d.value - Math.round(s * 0.07)
  const mid = Math.round((s - d.value) / 2)
  const right = s - d.value - pad
  return shown.value.length === 1 ? [[mid, mid]]
    : shown.value.length === 2 ? [[pad, mid], [right, mid]]
      : [[mid, top], [pad, low], [right, low]]
})
</script>

<template>
  <span class="relative block rounded-full" :style="{ width: `${size}px`, height: `${size}px` }" aria-hidden="true">
    <span
      v-for="(a, i) in shown"
      :key="a.id"
      class="absolute rounded-full ring-2 ring-[var(--c-surface-2)]"
      :style="{ width: `${d}px`, height: `${d}px`, left: `${spots[i]![0]}px`, top: `${spots[i]![1]}px`, zIndex: shown.length - i }"
    >
      <UiAgentAvatar :id="a.id" :name="a.name" :size="d" />
    </span>
    <span v-if="!shown.length" class="grid size-full place-items-center text-muted"><Icon name="lucide:users-round" class="size-4" /></span>
  </span>
</template>
