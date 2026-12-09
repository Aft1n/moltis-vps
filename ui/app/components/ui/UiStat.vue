<script setup lang="ts">
const props = defineProps<{ label: string; value: string | number; hint?: string; trend?: number; icon?: string }>()
const tone = computed(() => (props.trend === undefined || props.trend === 0 ? 'text-faint' : props.trend > 0 ? 'text-success' : 'text-danger'))
</script>

<template>
  <div class="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-4">
    <span class="flex items-center gap-1.5 text-[13px] text-muted">
      <Icon v-if="icon" :name="icon" class="size-4" aria-hidden="true" />{{ label }}
    </span>
    <span class="text-2xl font-semibold tracking-tight text-fg tabular-nums">{{ value }}</span>
    <span v-if="hint || trend !== undefined" class="flex items-center gap-1.5 text-xs">
      <span v-if="trend !== undefined" :class="['inline-flex items-center gap-0.5 font-medium', tone]">
        <Icon :name="trend >= 0 ? 'lucide:trending-up' : 'lucide:trending-down'" class="size-3.5" aria-hidden="true" />{{ Math.abs(trend) }}%
      </span>
      <span v-if="hint" class="text-faint">{{ hint }}</span>
    </span>
  </div>
</template>
