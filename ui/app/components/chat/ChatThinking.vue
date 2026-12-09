<script setup lang="ts">
// "Thought for a moment" disclosure; open while the model is still thinking.
const props = defineProps<{ text?: string; active?: boolean; durationMs?: number }>()
const open = ref(false)
const label = computed(() => {
  if (props.active) return 'Thinking'
  const s = props.durationMs ? Math.max(1, Math.round(props.durationMs / 1000)) : 0
  return s ? `Thought for ${s}s` : 'Thought it through'
})
</script>

<template>
  <div class="my-1">
    <button
      type="button"
      :aria-expanded="open"
      :disabled="!text"
      class="press inline-flex h-8 items-center gap-2 rounded-pill pr-3 pl-2 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg disabled:cursor-default disabled:hover:bg-transparent"
      @click="open = !open"
    >
      <Icon name="lucide:sparkle" :class="['size-4 text-accent', active && 'animate-spin [animation-duration:2.4s]']" aria-hidden="true" />
      <span :class="active && 'animate-pulse'">{{ label }}</span>
      <UiDots v-if="active && !text" class="text-accent" />
      <Icon v-if="text" name="lucide:chevron-down" :class="['size-3.5 transition-transform duration-300', open && 'rotate-180']" aria-hidden="true" />
    </button>
    <div :class="['grid transition-[grid-template-rows,opacity] duration-400 ease-[var(--ease-out)]', open && text ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0']">
      <div class="min-h-0 overflow-hidden">
        <div class="mt-1 mb-2 ml-3.5 border-l-2 border-accent/40 pl-4 text-[14px] leading-relaxed whitespace-pre-wrap text-muted">{{ text }}</div>
      </div>
    </div>
  </div>
</template>
