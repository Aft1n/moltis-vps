<script setup lang="ts">
// The crew strip: one avatar per persona (teams get a small badge), the active one ringed in its own
// colour. Click = `pick(id)`; the trailing "+N"/"All" button = `more`. Horizontal strips caption the active agent.
import type { CrewMember } from '~/composables/useCrew'
const props = withDefaults(defineProps<{ agents: CrewMember[]; activeId?: string; size?: number; max?: number; vertical?: boolean }>(), { size: 34, max: 6, vertical: false })
const emit = defineEmits<{ pick: [id: string]; more: [] }>()

const active = computed(() => props.agents.find((a) => a.id === props.activeId))
// Keep the active agent visible even when it sits past `max`.
const shown = computed(() => {
  const first = props.agents.slice(0, props.max)
  return !active.value || first.includes(active.value) ? first : [...first.slice(0, props.max - 1), active.value]
})
const hidden = computed(() => props.agents.length - shown.value.length)
const tip = (a: CrewMember) => (a.role ? `${a.name} · ${a.role}` : a.name)
</script>

<template>
  <div :class="vertical ? 'flex flex-col items-center' : 'min-w-0'">
    <ul :class="['flex items-center', vertical ? 'flex-col gap-1.5' : 'flex-wrap gap-0.5']" aria-label="Crew">
      <li v-for="a in shown" :key="a.id">
        <UiTooltip :text="tip(a)" :side="vertical ? 'right' : 'bottom'">
          <button
            type="button"
            class="press relative grid place-items-center rounded-full"
            :style="{ width: `${size}px`, height: `${size}px` }"
            :aria-label="`New chat with ${a.name}`"
            :aria-current="a.id === activeId ? 'true' : undefined"
            @click="emit('pick', a.id)"
          >
            <UiAgentAvatar :id="a.id" :name="a.name" :size="size" :accent="a.id === activeId" />
            <span v-if="a.team" class="absolute -right-0.5 -bottom-0.5 grid size-3.5 place-items-center rounded-full bg-surface-3 text-muted ring-2 ring-[var(--c-bg)]" aria-hidden="true">
              <Icon name="lucide:users-round" class="size-2.5" />
            </span>
          </button>
        </UiTooltip>
      </li>
      <li>
        <UiTooltip text="Everyone in your crew" :side="vertical ? 'right' : 'bottom'">
          <button
            type="button"
            class="press grid place-items-center rounded-full border border-line bg-surface-2 text-[11px] font-semibold text-muted hover:border-accent/50 hover:text-fg"
            :style="{ width: `${size}px`, height: `${size}px` }"
            :aria-label="hidden ? `Show all ${agents.length} crew members` : 'Show all crew members'"
            @click="emit('more')"
          >{{ hidden ? `+${hidden}` : 'All' }}</button>
        </UiTooltip>
      </li>
    </ul>
    <p v-if="!vertical && active" class="mt-1.5 truncate text-[12px] text-faint">
      <span class="font-medium" :style="{ color: active.color }">{{ active.name }}</span><template v-if="active.role"> · {{ active.role }}</template>
    </p>
  </div>
</template>
