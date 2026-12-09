<script setup lang="ts">
withDefaults(defineProps<{ size?: number; label?: string }>(), { size: 18, label: 'Loading' })
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" role="status" :aria-label="label" class="shrink-0 animate-spin [animation-duration:0.8s]">
    <circle cx="12" cy="12" r="9.5" stroke="currentColor" stroke-opacity="0.2" stroke-width="2.5" />
    <path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
  </svg>
</template>
