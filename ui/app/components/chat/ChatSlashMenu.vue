<script setup lang="ts">
interface SlashCommand { name: string; hint: string; icon: string; action: 'new' | 'clear' | 'compact' | 'fork' | 'abort' | 'model' | 'text'; arg?: string }
const props = defineProps<{ query: string }>()
const emit = defineEmits<{ select: [cmd: SlashCommand] }>()

const COMMANDS: SlashCommand[] = [
  { name: 'new', hint: 'Start a fresh chat', icon: 'lucide:square-pen', action: 'new' },
  { name: 'model', hint: 'Switch the AI model', icon: 'lucide:cpu', action: 'model' },
  { name: 'fork', hint: 'Branch this chat into a copy', icon: 'lucide:git-branch', action: 'fork', arg: '[label]' },
  { name: 'compact', hint: 'Summarise to free up memory', icon: 'lucide:shrink', action: 'compact' },
  { name: 'clear', hint: 'Wipe this chat’s history', icon: 'lucide:eraser', action: 'clear' },
  { name: 'stop', hint: 'Stop the current reply', icon: 'lucide:square', action: 'abort' },
  { name: 'title', hint: 'Give this chat a name', icon: 'lucide:heading', action: 'text' },
  { name: 'btw', hint: 'Quick side question, not saved', icon: 'lucide:message-circle-question', action: 'text', arg: '<question>' },
  { name: 'steer', hint: 'Nudge the reply in progress', icon: 'lucide:navigation', action: 'text', arg: '<text>' },
  { name: 'queue', hint: 'Line up a message for next turn', icon: 'lucide:list-plus', action: 'text', arg: '<message>' },
  { name: 'fast', hint: 'Toggle fast mode', icon: 'lucide:zap', action: 'text', arg: '[on|off]' },
  { name: 'context', hint: 'Show what I currently know', icon: 'lucide:info', action: 'text' },
  { name: 'insights', hint: 'Usage over the last days', icon: 'lucide:chart-column', action: 'text', arg: '[days]' },
]
const active = ref(0)
const list = computed(() => {
  const q = props.query.toLowerCase().split(/\s/)[0] ?? ''
  return COMMANDS.filter((c) => c.name.startsWith(q))
})
watch(() => props.query, () => (active.value = 0))

function move(d: number) {
  if (!list.value.length) return
  active.value = (active.value + d + list.value.length) % list.value.length
}
function choose() {
  const c = list.value[active.value]
  if (c) emit('select', c)
  return !!c
}
defineExpose({ move, choose, count: computed(() => list.value.length) })
</script>

<template>
  <div v-if="list.length" class="glass max-h-72 overflow-y-auto rounded-2xl p-1.5 shadow-lift" role="listbox" aria-label="Commands">
    <button
      v-for="(c, i) in list"
      :key="c.name"
      type="button"
      role="option"
      :aria-selected="i === active"
      :class="['flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left transition-colors', i === active ? 'bg-surface-3' : 'hover:bg-surface-2']"
      @mouseenter="active = i"
      @mousedown.prevent="emit('select', c)"
    >
      <Icon :name="c.icon" class="size-[18px] shrink-0 text-accent" aria-hidden="true" />
      <span class="font-mono text-sm text-fg">/{{ c.name }}<span v-if="c.arg" class="text-faint"> {{ c.arg }}</span></span>
      <span class="ml-auto truncate pl-3 text-[13px] text-muted">{{ c.hint }}</span>
    </button>
  </div>
</template>
