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
  <div class="my-0.5 min-w-0">
    <button
      type="button"
      :aria-expanded="open"
      :disabled="!text"
      class="press flex h-9 max-w-full items-center gap-2 rounded-lg px-1.5 text-left text-[13px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:cursor-default disabled:hover:bg-transparent"
      @click="open = !open"
    >
      <span class="grid size-4 shrink-0 place-items-center">
        <UiSpinner v-if="active" :size="12" />
        <Icon v-else name="lucide:brain" class="size-3.5" aria-hidden="true" />
      </span>
      <span class="truncate">{{ label }}</span>
      <Icon v-if="text" name="lucide:chevron-down" :class="['size-3.5 shrink-0 opacity-60 transition-transform duration-[var(--dur-quick)]', open && 'rotate-180']" aria-hidden="true" />
    </button>
    <div :class="['grid transition-[grid-template-rows,opacity] duration-[var(--dur-quick)] ease-[var(--ease-out)]', open && text ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0']">
      <div class="min-h-0 overflow-hidden">
        <div class="mt-0.5 mb-1.5 ml-3 px-1 text-[13px] leading-relaxed whitespace-pre-wrap text-muted">{{ text }}</div>
      </div>
    </div>
  </div>
</template>
