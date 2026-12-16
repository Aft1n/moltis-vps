<script setup lang="ts">
// One static hint under the composer, shown only on the empty new-chat screen (no timer, no rotation).
import { SHORTCUTS, shortcutLabel } from '~/composables/useShortcuts'
const text = computed(() => `${shortcutLabel(SHORTCUTS.newChat)} new chat · ${shortcutLabel(SHORTCUTS.search)} search chats`)
</script>

<template>
  <div class="flex min-h-7 items-center justify-center">
    <p class="flex items-center gap-2 text-center text-[12px] text-faint">
      <Icon name="lucide:command" class="size-3.5 text-muted" aria-hidden="true" />
      <span class="max-w-[52ch]">{{ text }}</span>
    </p>
  </div>
</template>
