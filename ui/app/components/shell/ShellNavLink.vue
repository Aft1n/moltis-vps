<script setup lang="ts">
import type { NavItem } from '~/nav'
const props = defineProps<{ item: NavItem; active: boolean; collapsed?: boolean; kbd?: string | null }>()
</script>

<template>
  <UiTooltip v-if="collapsed" :text="`${item.label}${kbd ? ` · ${kbd}` : ''}`" side="right" class="mx-auto">
    <NuxtLink
      :to="item.to"
      :aria-label="item.label"
      :aria-current="active ? 'page' : undefined"
      :class="['press grid size-11 place-items-center rounded-2xl transition-colors', active ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-surface-2 hover:text-fg']"
    >
      <Icon :name="item.icon" class="size-5" aria-hidden="true" />
    </NuxtLink>
  </UiTooltip>
  <NuxtLink
    v-else
    :to="item.to"
    :aria-current="active ? 'page' : undefined"
    :title="`${item.hint}${kbd ? ` (${kbd})` : ''}`"
    :class="[
      'press group relative flex h-10 items-center gap-3 rounded-xl px-3 text-[15px] transition-colors',
      active ? 'bg-surface-2 font-medium text-fg' : 'text-muted hover:bg-surface-2/60 hover:text-fg',
    ]"
  >
    <span v-if="active" class="absolute top-2 bottom-2 left-0 w-[3px] rounded-pill bg-accent" aria-hidden="true" />
    <Icon :name="item.icon" :class="['size-[18px] shrink-0 transition-colors', active ? 'text-accent' : 'group-hover:text-fg']" aria-hidden="true" />
    <span class="truncate">{{ item.label }}</span>
    <UiKbd v-if="kbd" class="ml-auto hidden opacity-0 transition-opacity group-hover:opacity-100 sm:inline-flex">{{ kbd }}</UiKbd>
  </NuxtLink>
</template>
