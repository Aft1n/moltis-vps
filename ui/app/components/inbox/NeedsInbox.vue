<script setup lang="ts">
import type { InboxKind } from '~/utils/needsInbox'

defineProps<{ collapsed?: boolean }>()

const { items, count, refresh, dismiss, clear } = useNeedsInbox()
const open = ref(false)
watch(open, (v) => { if (v) refresh() })

const icons: Record<InboxKind, string> = {
  approval: 'lucide:shield-alert',
  'failed-run': 'lucide:triangle-alert',
  handoff: 'lucide:hand',
  card: 'lucide:circle-help',
  'unread-routine': 'lucide:alarm-clock',
}

function go(url: string) {
  open.value = false
  void navigateTo(url)
}
</script>

<template>
  <UiTooltip text="Needs you" side="right" :disabled="!collapsed">
    <button
      type="button"
      :aria-label="count ? `Needs you, ${count} waiting` : 'Needs you'"
      :class="[
        'group/dock press relative flex h-9 min-w-0 items-center rounded-xl transition-colors',
        collapsed ? 'w-9 justify-center px-0' : 'gap-1.5 px-2',
        count ? 'text-accent' : 'text-muted hover:bg-surface-2 hover:text-fg',
      ]"
      @click="open = true"
    >
      <span class="relative shrink-0">
        <Icon name="lucide:inbox" class="size-[18px]" aria-hidden="true" />
        <span
          v-if="count"
          class="absolute -top-1.5 -right-2.5 grid h-4 min-w-4 place-items-center rounded-pill bg-accent px-1 text-[10px] leading-none font-bold text-accent-fg tabular-nums"
          aria-hidden="true"
        >{{ count > 9 ? '9+' : count }}</span>
      </span>
      <span v-if="!collapsed" class="max-w-0 overflow-hidden whitespace-nowrap text-[13px] font-medium opacity-0 transition-[max-width,opacity,margin] duration-300 ease-[var(--ease-spring)] group-hover/dock:ml-0.5 group-hover/dock:max-w-28 group-hover/dock:opacity-100 group-focus-visible/dock:max-w-28 group-focus-visible/dock:opacity-100">
        Needs you{{ count ? ` · ${count}` : '' }}
      </span>
    </button>
  </UiTooltip>

  <UiSheet v-model:open="open" title="Needs you" description="Approvals, failed routines, browser handoffs and cards waiting for an answer." width="30rem">
    <div v-if="items.length" class="flex flex-col gap-1">
      <div class="flex items-center justify-between gap-2 px-1 pb-1">
        <span class="text-[12px] font-medium text-faint">{{ count }} item{{ count === 1 ? '' : 's' }}</span>
        <UiButton size="sm" variant="ghost" @click="clear()">Clear all</UiButton>
      </div>
      <div v-for="item in items" :key="item.id" class="flex items-start gap-1 rounded-2xl transition-colors hover:bg-surface-2">
        <button type="button" class="press flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-2.5 text-left" @click="go(item.url)">
          <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent">
            <Icon :name="icons[item.kind]" class="size-[18px]" aria-hidden="true" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-[14px] font-medium text-fg">{{ item.title }}</span>
            <span class="mt-0.5 line-clamp-2 block text-[12.5px] leading-snug text-muted">{{ item.detail }}</span>
          </span>
          <Icon name="lucide:chevron-right" class="mt-1 size-4 shrink-0 text-faint" aria-hidden="true" />
        </button>
        <UiIconButton icon="lucide:x" :label="`Dismiss: ${item.title}`" size="sm" class="!size-8" @click="dismiss(item.id)" />
      </div>
    </div>
    <UiEmpty
      v-else
      compact
      icon="lucide:inbox"
      title="Nothing needs you"
      text="Pending approvals, failed routines, browser handoffs and cards waiting for an answer show up here."
    />
    <template #footer>
      <UiButton variant="ghost" @click="open = false">Close</UiButton>
    </template>
  </UiSheet>
</template>
