<script setup lang="ts">
// Empty chat. With `agentId` it introduces that crew member (avatar, role, what sets them apart, their starters);
// without it, the generic orb greeting.
const props = withDefaults(defineProps<{ orbState?: 'idle' | 'thinking' | 'speaking' | 'listening' | 'error' | 'sleep'; level?: number; agentName?: string; userName?: string; agentId?: string }>(), { orbState: 'idle' })
const emit = defineEmits<{ pick: [text: string] }>()

const greeting = (() => {
  const h = new Date().getHours()
  return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
})()
const SUGGESTIONS = [
  { label: 'Plan my week', text: 'Help me plan my week. Ask me a few questions first.' },
  { label: 'Explain it simply', text: 'Explain something to me like I am curious but new to it: ' },
  { label: 'Draft a message', text: 'Help me write a friendly message to ' },
]

const crew = useCrew()
const agent = computed(() => (props.agentId ? crew.byId(props.agentId) : undefined))
const suggestions = computed(() => (agent.value?.starters.length
  ? agent.value.starters.slice(0, 3).map((s) => ({ label: s.length > 48 ? `${s.slice(0, 48)}…` : s, text: s }))
  : SUGGESTIONS))
</script>

<template>
  <div class="flex flex-col items-center px-4 text-center">
    <template v-if="agentId">
      <UiAgentAvatar :id="agentId" :name="agent?.name || agentName" :size="80" accent :busy="orbState === 'thinking'" />
      <h1 class="mt-4 text-[1.75rem] leading-tight font-semibold tracking-[-0.025em] text-fg sm:text-[2rem]">
        {{ agent?.name || agentName || agentId }}
      </h1>
      <p class="mt-1 text-[15px] text-muted">{{ agent?.role || "What's on your mind?" }}</p>
      <ul v-if="agent?.caps.length" class="mt-3 flex max-w-md flex-wrap justify-center gap-1.5" aria-label="What sets them apart">
        <li v-for="c in agent.caps" :key="c.key" class="inline-flex h-7 items-center gap-1.5 rounded-pill px-2.5 text-[12px] text-faint">
          <Icon :name="c.icon" class="size-3.5" aria-hidden="true" />{{ c.label }}
        </li>
      </ul>
    </template>
    <template v-else>
      <UiOrb :state="orbState" :level="level" :size="104" :label="agentName" />
      <h1 class="mt-4 text-[1.75rem] leading-tight font-semibold tracking-[-0.025em] text-fg sm:text-[2rem]">
        {{ greeting }}<template v-if="userName">, {{ userName }}</template>
      </h1>
      <p class="mt-1 text-[15px] text-muted">What's on your mind?</p>
    </template>
    <div class="mt-5 flex w-full max-w-sm flex-col gap-0.5">
      <button
        v-for="s in suggestions"
        :key="s.text"
        type="button"
        class="press flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[14px] text-muted transition-colors hover:bg-surface-2 hover:text-fg"
        @click="emit('pick', s.text)"
      >
        <Icon name="lucide:arrow-right" class="size-3.5 shrink-0 text-faint" aria-hidden="true" /><span class="truncate">{{ s.label }}</span>
      </button>
    </div>
    <slot name="extras" />
  </div>
</template>
