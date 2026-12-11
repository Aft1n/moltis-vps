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
  { icon: 'lucide:calendar-days', label: 'Plan my week', text: 'Help me plan my week. Ask me a few questions first.' },
  { icon: 'lucide:lightbulb', label: 'Explain it simply', text: 'Explain something to me like I am curious but new to it: ' },
  { icon: 'lucide:mail', label: 'Draft a message', text: 'Help me write a friendly message to ' },
  { icon: 'lucide:sparkles', label: 'What can you do?', text: 'What can you do for me? Show me a few surprising things.' },
]

const crew = useCrew()
const agent = computed(() => (props.agentId ? crew.byId(props.agentId) : undefined))
const suggestions = computed(() => agent.value?.starters.length
  ? agent.value.starters.slice(0, 4).map((s) => ({ icon: 'lucide:corner-down-right', label: s.length > 48 ? `${s.slice(0, 48)}…` : s, text: s }))
  : SUGGESTIONS)
</script>

<template>
  <div class="flex flex-col items-center px-4 text-center">
    <template v-if="agentId">
      <Motion :initial="{ opacity: 0, scale: 0.85 }" :animate="{ opacity: 1, scale: 1 }" :transition="{ type: 'spring', stiffness: 220, damping: 22 }">
        <UiAgentAvatar :id="agentId" :name="agent?.name || agentName" :size="96" accent :busy="orbState === 'thinking'" />
      </Motion>
      <Motion as="h1" class="mt-5 text-[1.9rem] leading-tight font-semibold tracking-[-0.025em] text-fg sm:text-[2.4rem]" :initial="{ opacity: 0, y: 10 }" :animate="{ opacity: 1, y: 0 }" :transition="{ delay: 0.08, type: 'spring', stiffness: 300, damping: 28 }">
        {{ agent?.name || agentName || agentId }}
      </Motion>
      <Motion as="p" class="mt-1.5 max-w-md text-[16px] text-muted" :initial="{ opacity: 0, y: 8 }" :animate="{ opacity: 1, y: 0 }" :transition="{ delay: 0.14, type: 'spring', stiffness: 300, damping: 28 }">
        {{ agent?.role || "What's on your mind?" }}
      </Motion>
      <ul v-if="agent?.caps.length" class="mt-3 flex max-w-md flex-wrap justify-center gap-1.5" aria-label="What sets them apart">
        <li v-for="c in agent.caps" :key="c.key" class="inline-flex h-7 items-center gap-1.5 rounded-pill border border-line px-2.5 text-[12px] text-muted">
          <Icon :name="c.icon" class="size-3.5" aria-hidden="true" />{{ c.label }}
        </li>
      </ul>
    </template>
    <template v-else>
      <Motion :initial="{ opacity: 0, scale: 0.85 }" :animate="{ opacity: 1, scale: 1 }" :transition="{ type: 'spring', stiffness: 220, damping: 22 }">
        <UiOrb :state="orbState" :level="level" :size="168" :label="agentName" />
      </Motion>
      <Motion as="h1" class="mt-5 text-[1.9rem] leading-tight font-semibold tracking-[-0.025em] text-fg sm:text-[2.4rem]" :initial="{ opacity: 0, y: 10 }" :animate="{ opacity: 1, y: 0 }" :transition="{ delay: 0.08, type: 'spring', stiffness: 300, damping: 28 }">
        {{ greeting }}<template v-if="userName">, {{ userName }}</template><span class="text-gradient">.</span>
      </Motion>
      <Motion as="p" class="mt-1.5 text-[16px] text-muted" :initial="{ opacity: 0, y: 8 }" :animate="{ opacity: 1, y: 0 }" :transition="{ delay: 0.14, type: 'spring', stiffness: 300, damping: 28 }">
        What's on your mind?
      </Motion>
    </template>
    <slot name="extras" />
    <div class="mt-7 flex max-w-xl flex-wrap justify-center gap-2">
      <Motion
        v-for="(s, i) in suggestions"
        :key="s.text"
        as="button"
        type="button"
        class="press inline-flex h-11 max-w-full items-center gap-2 rounded-pill border border-line/50 bg-surface/30 px-4 text-[15px] text-faint transition-colors hover:border-line-strong hover:bg-surface-2 hover:text-fg"
        :initial="{ opacity: 0, y: 14 }"
        :animate="{ opacity: 1, y: 0 }"
        :transition="{ delay: 0.2 + i * 0.045, type: 'spring', stiffness: 380, damping: 26 }"
        @click="emit('pick', s.text)"
      >
        <Icon :name="s.icon" class="size-4 shrink-0 opacity-70" aria-hidden="true" /><span class="truncate">{{ s.label }}</span>
      </Motion>
    </div>
  </div>
</template>
