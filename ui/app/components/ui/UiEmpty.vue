<script setup lang="ts">
withDefaults(defineProps<{ icon?: string; title: string; text?: string; compact?: boolean }>(), { icon: 'lucide:sparkles' })
</script>

<template>
  <div :class="['flex flex-col items-center text-center animate-fade-up', compact ? 'gap-2 py-8' : 'gap-3 py-14']">
    <span class="mb-1 grid size-12 place-items-center rounded-2xl bg-surface-2 text-muted" aria-hidden="true">
      <Icon :name="icon" class="size-5" />
    </span>
    <h3 class="text-lg font-semibold tracking-tight text-fg">{{ title }}</h3>
    <p v-if="text" class="max-w-sm text-[15px] leading-relaxed text-muted">{{ text }}</p>
    <div v-if="$slots.action" class="mt-2 flex flex-wrap justify-center gap-2"><slot name="action" /></div>
  </div>
</template>
