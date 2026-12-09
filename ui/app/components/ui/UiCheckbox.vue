<script setup lang="ts">
defineProps<{ label?: string; description?: string; disabled?: boolean }>()
const model = defineModel<boolean>({ default: false })
</script>

<template>
  <label :class="['group flex cursor-pointer items-start gap-3 py-1', disabled && 'pointer-events-none opacity-50']">
    <span class="relative mt-0.5 grid size-5.5 shrink-0 place-items-center">
      <input v-model="model" type="checkbox" :disabled="disabled" class="peer absolute inset-0 cursor-pointer opacity-0">
      <span
        :class="[
          'pointer-events-none grid size-full place-items-center rounded-[7px] border transition-all duration-300 peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-bg',
          model ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong bg-surface-2 group-hover:border-faint',
        ]"
      >
        <Icon name="lucide:check" :class="['size-3.5 transition-transform duration-[400ms] ease-[var(--ease-spring)]', model ? 'scale-100' : 'scale-0']" aria-hidden="true" />
      </span>
    </span>
    <span v-if="label || description || $slots.default" class="min-w-0">
      <span class="block text-[15px] leading-snug text-fg"><slot>{{ label }}</slot></span>
      <span v-if="description" class="mt-0.5 block text-[13px] text-faint">{{ description }}</span>
    </span>
  </label>
</template>
