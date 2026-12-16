<script setup lang="ts">
withDefaults(defineProps<{ interactive?: boolean; padded?: boolean; variant?: 'quiet' | 'inset' | 'elevated' }>(), { padded: true, variant: 'quiet' })
const variants = {
  quiet: 'bg-surface',
  inset: 'bg-surface-2/60',
  elevated: 'bg-surface shadow-lift',
}
</script>

<template>
  <div
    :class="[
      'rounded-2xl',
      variants[variant],
      padded && 'p-4 sm:p-5',
      interactive && 'press cursor-pointer transition-colors hover:bg-surface-2',
    ]"
  >
    <slot />
  </div>
</template>
