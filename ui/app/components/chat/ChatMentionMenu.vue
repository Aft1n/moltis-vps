<script setup lang="ts">
// @-mention picker for crew agents: typing @ in the composer lists agents and teams; picking one binds
// this chat's next turn to that agent (agents.set_session), then keep a chip to clear it.
import type { AgentPersona } from '~/api/agents'

// `agents` is kept for callers; roles, teams and order come from the shared crew roster.
const props = defineProps<{ query: string; agents: AgentPersona[] }>()
const emit = defineEmits<{ select: [agent: { id: string; name: string }] }>()
const crew = useCrew()

const matches = computed(() => {
  const q = props.query.trim().toLowerCase()
  return [...crew.members.value, ...crew.teams.value]
    .filter((a) => !q || a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q))
    .slice(0, 6)
})
const active = ref(0)
watch(() => props.query, () => { active.value = 0 })

function move(d: number) {
  const n = matches.value.length
  if (n) active.value = (active.value + d + n) % n
}
function choose() {
  const a = matches.value[active.value]
  if (a) emit('select', a)
  return !!a
}
defineExpose({ move, choose, count: computed(() => matches.value.length) })
</script>

<template>
  <div class="absolute inset-x-0 bottom-full z-40 mb-2 max-h-72 overflow-y-auto rounded-xl bg-surface p-1.5 shadow-lift" role="listbox" aria-label="Ask a crew member">
    <NuxtLink v-if="!matches.length" to="/agents" class="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] text-muted hover:bg-surface-2 hover:text-fg">
      <Icon name="lucide:users-round" class="size-4 text-accent" aria-hidden="true" />
      {{ query ? `No one called “${query}” — manage crew` : 'No crew yet — add starter personas' }}
    </NuxtLink>
    <button
      v-for="(a, i) in matches"
      :key="a.id"
      type="button"
      role="option"
      :aria-selected="i === active"
      :class="['flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors', i === active ? 'bg-surface-2' : 'hover:bg-surface-2']"
      @mousedown.prevent="emit('select', a)"
    >
      <UiAgentAvatar :id="a.id" :name="a.name" :size="28" accent />
      <span class="min-w-0 flex-1">
        <span class="flex items-center gap-1.5">
          <Icon v-if="a.team" name="lucide:users-round" class="size-3.5 shrink-0" :style="{ color: a.color }" aria-hidden="true" />
          <span class="truncate text-[13.5px] font-medium text-fg">{{ a.name }}</span>
        </span>
        <span v-if="a.role || a.team" class="block truncate text-[12px] text-muted">{{ a.team ? `Team of ${a.team.members.length}` : a.role }}</span>
      </span>
      <span v-if="a.isDefault" class="text-[11px] text-faint">default</span>
    </button>
  </div>
</template>
