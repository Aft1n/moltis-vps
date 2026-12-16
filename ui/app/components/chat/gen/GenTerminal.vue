<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const command = computed(() => (typeof props.block.command === 'string' ? props.block.command : ''))
const output = computed(() => (typeof props.block.output === 'string' ? props.block.output : ''))
const title = computed(() => (typeof props.block.title === 'string' ? props.block.title.trim() : ''))
const cwd = computed(() => (typeof props.block.cwd === 'string' ? props.block.cwd.trim() : ''))
const exit = computed(() => (typeof props.block.exit === 'number' && Number.isFinite(props.block.exit) ? Math.trunc(props.block.exit) : null))
const failed = computed(() => exit.value !== null && exit.value !== 0)
</script>

<template>
  <div class="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface-2/50">
    <div class="flex min-w-0 items-center gap-2 border-b border-line px-3 py-2">
      <Icon name="lucide:terminal" class="size-3.5 shrink-0 text-accent" aria-hidden="true" />
      <span class="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted">
        {{ title || 'Terminal' }}<template v-if="cwd"> · {{ cwd }}</template>
      </span>
      <span
        v-if="exit !== null"
        :class="['shrink-0 rounded-pill px-2 py-0.5 text-[11px] font-medium tabular-nums', failed ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success']"
      >exit {{ exit }}</span>
      <UiCopy v-if="command" :value="command" label="Copy command" />
    </div>
    <pre class="max-h-80 overflow-auto bg-surface/60 p-3.5 font-mono text-[12.5px] leading-relaxed whitespace-pre text-fg"><code><template v-if="command"><span class="select-none text-accent" aria-hidden="true">$ </span>{{ command }}</template><template v-if="command && output">{{ '\n' }}</template><span v-if="output" class="text-muted">{{ output }}</span></code></pre>
  </div>
</template>
