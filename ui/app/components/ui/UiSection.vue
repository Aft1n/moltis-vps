<script setup lang="ts">
defineProps<{ title?: string; description?: string }>()
</script>

<template>
  <section class="flex flex-col gap-3">
    <header v-if="title || $slots.actions" class="flex items-end justify-between gap-3 px-1">
      <div class="min-w-0">
        <h2 v-if="title" class="text-[13px] font-semibold tracking-[0.06em] text-faint uppercase">{{ title }}</h2>
        <p v-if="description" class="mt-1 text-sm text-muted">{{ description }}</p>
      </div>
      <div v-if="$slots.actions" class="flex shrink-0 items-center gap-1.5"><slot name="actions" /></div>
    </header>
    <slot />
  </section>
</template>
