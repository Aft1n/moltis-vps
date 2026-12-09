<script setup lang="ts">
defineProps<{ label?: string; description?: string; disabled?: boolean }>()
const model = defineModel<boolean>({ default: false })
const field = inject<{ id: string } | null>('ui-field', null)
const id = field?.id ?? useId()
</script>

<template>
  <div class="flex items-center justify-between gap-4">
    <label v-if="label || description" :for="id" class="min-w-0 flex-1 cursor-pointer">
      <span v-if="label" class="block text-[15px] text-fg">{{ label }}</span>
      <span v-if="description" class="mt-0.5 block text-[13px] leading-snug text-faint">{{ description }}</span>
    </label>
    <button
      :id="id"
      type="button"
      role="switch"
      :aria-checked="model"
      :disabled="disabled"
      :class="[
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-pill border transition-colors duration-300 disabled:opacity-45',
        model ? 'border-transparent bg-accent' : 'border-line-strong bg-surface-3',
      ]"
      @click="model = !model"
    >
      <span
        :class="[
          'block size-5.5 rounded-pill shadow-soft transition-[translate,width,background-color] duration-[450ms] ease-[var(--ease-spring)]',
          model ? 'translate-x-[22px] bg-accent-fg' : 'translate-x-[3px] bg-fg/85',
        ]"
      />
    </button>
  </div>
</template>
