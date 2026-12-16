<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const code = computed(() => (typeof props.block.code === 'string' ? props.block.code : ''))
const lang = computed(() => (typeof props.block.lang === 'string' && props.block.lang.trim()) || 'text')
const title = computed(() => (typeof props.block.title === 'string' ? props.block.title.trim() : ''))
const hint = computed(() => (typeof props.block.hint === 'string' ? props.block.hint.trim() : ''))
</script>

<template>
  <div class="flex min-w-0 flex-col gap-1.5">
    <div v-if="title || hint" class="flex min-w-0 flex-wrap items-baseline gap-x-2">
      <p v-if="title" class="flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium text-muted">
        <Icon name="lucide:file-code" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
        <span class="truncate">{{ title }}</span>
      </p>
      <p v-if="hint" class="truncate text-[11.5px] text-faint">{{ hint }}</p>
    </div>
    <UiCode :code="code" :lang="lang" max-height="22rem" />
  </div>
</template>
