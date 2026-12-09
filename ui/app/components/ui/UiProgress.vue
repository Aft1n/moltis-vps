<script setup lang="ts">
defineProps<{ value?: number; indeterminate?: boolean; label?: string; tone?: 'accent' | 'success' | 'warning' | 'danger' }>()
</script>

<template>
  <div
    role="progressbar"
    :aria-label="label"
    :aria-valuenow="indeterminate ? undefined : Math.round(value ?? 0)"
    aria-valuemin="0"
    aria-valuemax="100"
    class="relative h-2 w-full overflow-hidden rounded-pill bg-surface-3"
  >
    <div
      v-if="indeterminate"
      class="ui-indet absolute inset-y-0 w-2/5 rounded-pill bg-gradient"
    />
    <div
      v-else
      :class="['h-full rounded-pill transition-[width] duration-700 ease-[var(--ease-out)]', tone ? { accent: 'bg-accent', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' }[tone] : 'bg-gradient']"
      :style="{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }"
    />
  </div>
</template>

<style scoped>
.ui-indet { animation: ui-indet 1.4s var(--ease-out) infinite; }
@keyframes ui-indet {
  from { left: -40%; }
  to { left: 100%; }
}
</style>
