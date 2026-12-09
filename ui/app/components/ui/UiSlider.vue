<script setup lang="ts">
const props = withDefaults(defineProps<{ min?: number; max?: number; step?: number; disabled?: boolean; showValue?: boolean; format?: (v: number) => string }>(), { min: 0, max: 100, step: 1 })
const model = defineModel<number>({ default: 0 })
const field = inject<{ id: string; describedBy: Ref<string | undefined> } | null>('ui-field', null)
const pct = computed(() => ((Number(model.value) - props.min) / (props.max - props.min || 1)) * 100)
</script>

<template>
  <div class="flex items-center gap-3">
    <input
      :id="field?.id"
      v-model.number="model"
      type="range"
      :min="min"
      :max="max"
      :step="step"
      :disabled="disabled"
      :aria-describedby="field?.describedBy.value"
      :style="{ '--pct': `${pct}%` }"
      class="ui-range h-11 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent disabled:opacity-50"
    >
    <output v-if="showValue" class="min-w-10 text-right font-mono text-sm text-muted tabular-nums">{{ format ? format(model) : model }}</output>
  </div>
</template>

<style scoped>
.ui-range::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--c-accent) var(--pct), var(--c-surface-3) var(--pct));
}
.ui-range::-moz-range-track { height: 6px; border-radius: 999px; background: var(--c-surface-3); }
.ui-range::-moz-range-progress { height: 6px; border-radius: 999px; background: var(--c-accent); }
.ui-range::-webkit-slider-thumb {
  appearance: none;
  margin-top: -8px;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  background: var(--c-fg);
  border: 4px solid var(--c-accent);
  box-shadow: 0 2px 8px var(--c-shadow);
  transition: transform 0.3s var(--ease-spring);
}
.ui-range::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  background: var(--c-fg);
  border: 4px solid var(--c-accent);
}
.ui-range:active::-webkit-slider-thumb { transform: scale(1.15); }
</style>
