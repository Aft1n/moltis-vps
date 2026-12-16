<script setup lang="ts">
// Launchpad, the entry chat, pinned above the list: it never scrolls, archives or gets deleted.
const emit = defineEmits<{ navigate: [] }>()
</script>

<template>
  <div class="shrink-0 px-1 pb-1">
    <NuxtLink
      to="/c/main"
      aria-label="Launchpad — the assistant entry point"
      class="press flex min-h-11 items-center gap-2.5 rounded-xl px-2 transition-colors hover:bg-surface-2"
      @click="emit('navigate')"
    >
      <UiOrb :size="24" state="idle" />
      <span class="min-w-0 flex-1 truncate text-[14px] font-medium text-fg">Launchpad</span>
    </NuxtLink>
  </div>
</template>
