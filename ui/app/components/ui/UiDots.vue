<script setup lang="ts">
withDefaults(defineProps<{ count?: number; label?: string }>(), { count: 3, label: 'Working' })
</script>

<template>
  <span class="inline-flex items-center gap-1" role="status" :aria-label="label">
    <span v-for="i in count" :key="i" class="ui-dot size-1.5 rounded-pill bg-current" :style="{ animationDelay: `${(i - 1) * 0.14}s` }" />
  </span>
</template>

<style scoped>
.ui-dot { animation: ui-dot 1.1s var(--ease-out) infinite; opacity: 0.35; }
@keyframes ui-dot {
  0%, 60%, 100% { transform: translateY(0); opacity: 0.35; }
  30% { transform: translateY(-4px); opacity: 1; }
}
</style>
