<script setup lang="ts">
withDefaults(defineProps<{ orbState?: 'idle' | 'thinking' | 'speaking' | 'listening' | 'error' | 'sleep'; level?: number; agentName?: string; userName?: string }>(), { orbState: 'idle' })
const emit = defineEmits<{ pick: [text: string] }>()

const greeting = (() => {
  const h = new Date().getHours()
  return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
})()
const SUGGESTIONS = [
  { emoji: '🗓️', label: 'Plan my week', text: 'Help me plan my week. Ask me a few questions first.' },
  { emoji: '💡', label: 'Explain it simply', text: 'Explain something to me like I am curious but new to it: ' },
  { emoji: '✉️', label: 'Draft a message', text: 'Help me write a friendly message to ' },
  { emoji: '🔗', label: 'Summarise a link', text: 'Summarise this page for me: ' },
  { emoji: '🎁', label: 'Gift ideas', text: 'Brainstorm thoughtful gift ideas for ' },
  { emoji: '✨', label: 'What can you do?', text: 'What can you do for me? Show me a few surprising things.' },
]
</script>

<template>
  <div class="flex flex-col items-center px-4 text-center">
    <Motion :initial="{ opacity: 0, scale: 0.85 }" :animate="{ opacity: 1, scale: 1 }" :transition="{ type: 'spring', stiffness: 220, damping: 22 }">
      <UiOrb :state="orbState" :level="level" :size="168" :label="agentName" />
    </Motion>
    <Motion as="h1" class="mt-5 text-[1.9rem] leading-tight font-semibold tracking-[-0.025em] text-fg sm:text-[2.4rem]" :initial="{ opacity: 0, y: 10 }" :animate="{ opacity: 1, y: 0 }" :transition="{ delay: 0.08, type: 'spring', stiffness: 300, damping: 28 }">
      {{ greeting }}<template v-if="userName">, {{ userName }}</template><span class="text-gradient">.</span>
    </Motion>
    <Motion as="p" class="mt-1.5 text-[16px] text-muted" :initial="{ opacity: 0, y: 8 }" :animate="{ opacity: 1, y: 0 }" :transition="{ delay: 0.14, type: 'spring', stiffness: 300, damping: 28 }">
      What's on your mind?
    </Motion>
    <slot name="extras" />
    <div class="mt-7 flex max-w-xl flex-wrap justify-center gap-2">
      <Motion
        v-for="(s, i) in SUGGESTIONS"
        :key="s.label"
        as="button"
        type="button"
        class="press inline-flex h-11 items-center gap-2 rounded-pill border border-line bg-surface/80 px-4 text-[15px] text-fg shadow-soft hover:border-line-strong hover:bg-surface-2"
        :initial="{ opacity: 0, y: 14 }"
        :animate="{ opacity: 1, y: 0 }"
        :transition="{ delay: 0.2 + i * 0.045, type: 'spring', stiffness: 380, damping: 26 }"
        @click="emit('pick', s.text)"
      >
        <span aria-hidden="true">{{ s.emoji }}</span>{{ s.label }}
      </Motion>
    </div>
  </div>
</template>
