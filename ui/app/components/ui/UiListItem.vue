<script setup lang="ts">
const props = defineProps<{ title: string; subtitle?: string; icon?: string; emoji?: string; to?: string; interactive?: boolean; active?: boolean }>()
const NuxtLink = resolveComponent('NuxtLink')
const tag = computed(() => (props.to ? NuxtLink : props.interactive ? 'button' : 'div'))
const live = computed(() => !!props.to || props.interactive)
</script>

<template>
  <component
    :is="tag"
    :to="to"
    :type="tag === 'button' ? 'button' : undefined"
    :class="[
      'group flex min-h-14 w-full items-center gap-3.5 rounded-2xl px-3 py-2.5 text-left',
      live && 'press hover:bg-surface-2 focus-visible:bg-surface-2',
      active && 'bg-surface-2',
    ]"
  >
    <slot name="leading">
      <span v-if="emoji" class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-xl ring-1 ring-line" aria-hidden="true">{{ emoji }}</span>
      <span v-else-if="icon" class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted ring-1 ring-line transition-colors group-hover:text-accent" aria-hidden="true">
        <Icon :name="icon" class="size-5" />
      </span>
    </slot>
    <span class="min-w-0 flex-1">
      <span class="block truncate text-[15px] font-medium text-fg">{{ title }}</span>
      <span v-if="subtitle" class="mt-0.5 block truncate text-[13px] text-muted">{{ subtitle }}</span>
      <slot />
    </span>
    <span v-if="$slots.trailing" class="flex shrink-0 items-center gap-1.5" @click.stop="(e: MouseEvent) => to && e.preventDefault()">
      <slot name="trailing" />
    </span>
    <Icon v-else-if="to" name="lucide:chevron-right" class="size-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
  </component>
</template>
