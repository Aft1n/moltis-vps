<script setup lang="ts">
// @-mention picker for crew agents: typing @ in the composer lists agents; picking one binds
// this chat's next turn to that agent (agents.set_session), then keep a chip to clear it.
import type { AgentPersona } from '~/api/agents'

const props = defineProps<{ query: string; agents: AgentPersona[] }>()
const emit = defineEmits<{ select: [agent: AgentPersona] }>()

const matches = computed(() => {
  const q = props.query.trim().toLowerCase()
  return props.agents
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
  <div class="glass absolute inset-x-0 bottom-full z-40 mb-2 max-h-64 overflow-y-auto rounded-2xl p-1.5 shadow-lift">
    <p class="px-2.5 py-1.5 text-[11px] font-semibold tracking-wide text-faint uppercase">Crew</p>
    <NuxtLink v-if="!matches.length" to="/agents" class="flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13.5px] text-muted hover:bg-surface-2 hover:text-fg">
      <Icon name="lucide:users-round" class="size-4 text-accent" aria-hidden="true" />
      No crew yet — add starter personas
    </NuxtLink>
    <button
      v-for="(a, i) in matches"
      :key="a.id"
      type="button"
      :class="['flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13.5px] transition-colors', i === active ? 'bg-accent-soft text-accent' : 'text-fg hover:bg-surface-2']"
      @mousedown.prevent="emit('select', a)"
    >
      <UiAgentAvatar :id="a.id" :name="a.name" :size="24" />
      <span class="min-w-0 flex-1 truncate">{{ a.name }}</span>
      <span v-if="a.is_default" class="text-[11px] text-faint">default</span>
    </button>
  </div>
</template>
