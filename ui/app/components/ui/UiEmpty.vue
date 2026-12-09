<script setup lang="ts">
withDefaults(defineProps<{ icon?: string; title: string; text?: string; compact?: boolean }>(), { icon: 'lucide:sparkles' })
</script>

<template>
  <div :class="['flex flex-col items-center text-center animate-fade-up', compact ? 'gap-2 py-8' : 'gap-3 py-14']">
    <div class="relative mb-1 grid size-20 place-items-center">
      <span class="dot-grid absolute inset-0 rounded-pill [mask-image:radial-gradient(circle,black_35%,transparent_70%)]" aria-hidden="true" />
      <span class="relative grid size-13 place-items-center rounded-2xl bg-surface-2 text-accent shadow-soft ring-1 ring-line">
        <Icon :name="icon" class="size-6" aria-hidden="true" />
      </span>
    </div>
    <h3 class="text-lg font-semibold tracking-tight text-fg">{{ title }}</h3>
    <p v-if="text" class="max-w-sm text-[15px] leading-relaxed text-muted">{{ text }}</p>
    <div v-if="$slots.action" class="mt-2 flex flex-wrap justify-center gap-2"><slot name="action" /></div>
  </div>
</template>
