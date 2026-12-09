<script setup lang="ts">
withDefaults(defineProps<{ tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info'; dot?: boolean; icon?: string }>(), { tone: 'neutral' })
const tones = {
  neutral: 'bg-surface-3 text-muted',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
}
</script>

<template>
  <span :class="['inline-flex h-6 shrink-0 items-center gap-1.5 rounded-pill px-2.5 text-xs font-medium whitespace-nowrap', tones[tone]]">
    <span v-if="dot" class="size-1.5 rounded-pill bg-current" aria-hidden="true" />
    <Icon v-else-if="icon" :name="icon" class="size-3.5" aria-hidden="true" />
    <slot />
  </span>
</template>
