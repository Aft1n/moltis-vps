<script setup lang="ts">
// The entry chat, pinned above the list: it never scrolls, archives or gets deleted.
const emit = defineEmits<{ navigate: [] }>()
const conn = useConnection()
const name = computed(() => conn.identity.name || 'Moltis')
</script>

<template>
  <div class="shrink-0 px-3 pb-2">
    <NuxtLink
      to="/"
      aria-label="Default chat — the assistant entry point"
      class="press flex min-h-14 items-center gap-2.5 rounded-xl border border-line bg-surface-2/60 py-2 pr-3 pl-2.5 transition-colors hover:border-line-strong hover:bg-surface-2"
      @click="emit('navigate')"
    >
      <UiOrb :size="30" state="idle" />
      <span class="min-w-0 flex-1">
        <span class="flex items-center gap-1.5">
          <span class="truncate text-[14px] font-semibold text-fg">Default chat</span>
          <UiBadge tone="accent" class="!h-5 !px-2 !text-[10px]">Default</UiBadge>
        </span>
        <span class="block truncate text-[12px] text-faint"><span class="text-muted">{{ name }}</span> · Start here — I'll create themed chats, routines and remember things</span>
      </span>
      <Icon name="lucide:corner-down-left" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />
    </NuxtLink>
  </div>
</template>
