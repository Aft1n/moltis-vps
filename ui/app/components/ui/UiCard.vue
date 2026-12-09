<script setup lang="ts">
withDefaults(defineProps<{ interactive?: boolean; padded?: boolean }>(), { padded: true })
</script>

<template>
  <div
    :class="[
      'rounded-2xl border border-line bg-surface shadow-soft',
      padded && 'p-4 sm:p-5',
      interactive && 'press cursor-pointer transition-[box-shadow,border-color,translate] duration-300 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift',
    ]"
  >
    <slot />
  </div>
</template>
