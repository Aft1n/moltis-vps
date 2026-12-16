<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const title = computed(() => str(props.block.title))
const merchant = computed(() => {
  const m = str(props.block.merchant)
  return m && m !== title.value ? m : ''
})
const lines = computed(() => (Array.isArray(props.block.lines) ? props.block.lines : [])
  .filter((l) => l && typeof l === 'object' && str(l.label) && str(l.amount))
  .map((l) => ({ label: str(l.label), amount: str(l.amount), qty: str(l.qty) })))
const rows = computed(() => [
  { key: 'Subtotal', value: str(props.block.subtotal) },
  { key: 'Tax', value: str(props.block.tax) },
  { key: 'Tip', value: str(props.block.tip) },
].filter((r) => r.value))
const total = computed(() => str(props.block.total))
</script>

<template>
  <div v-if="lines.length" class="min-w-0 rounded-2xl border border-line bg-surface-2/50 p-4">
    <div class="flex items-start gap-3">
      <span class="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-3 text-muted" aria-hidden="true">
        <Icon name="lucide:receipt-text" class="size-4.5" />
      </span>
      <div class="min-w-0 flex-1">
        <h3 class="text-[14px] font-medium break-words text-fg">{{ title }}</h3>
        <p v-if="merchant || block.date" class="mt-0.5 flex flex-wrap gap-x-1.5 text-[12px] text-faint">
          <span v-if="merchant" class="break-words">{{ merchant }}</span>
          <span v-if="merchant && block.date" aria-hidden="true">·</span>
          <span v-if="block.date">{{ block.date }}</span>
        </p>
      </div>
    </div>

    <ul class="mt-3 flex flex-col gap-1.5 border-t border-line pt-3 text-[13px]">
      <li v-for="(l, i) in lines" :key="i" class="flex min-w-0 items-baseline justify-between gap-3">
        <span class="min-w-0 break-words text-muted">
          {{ l.label }}<span v-if="l.qty" class="text-faint"> × {{ l.qty }}</span>
        </span>
        <span class="shrink-0 tabular-nums text-fg">{{ l.amount }}</span>
      </li>
    </ul>

    <dl class="mt-3 border-t border-line pt-2.5 text-[13px]">
      <div v-for="r in rows" :key="r.key" class="flex items-baseline justify-between gap-3 py-0.5">
        <dt class="text-muted">{{ r.key }}</dt>
        <dd class="shrink-0 tabular-nums text-fg">{{ r.value }}</dd>
      </div>
      <div v-if="total" class="mt-1.5 flex items-baseline justify-between gap-3 border-t border-line pt-2">
        <dt class="text-[14px] font-semibold text-fg">Total</dt>
        <dd class="shrink-0 text-[16px] font-semibold tabular-nums text-fg">{{ total }}</dd>
      </div>
    </dl>
    <p v-if="block.note" class="mt-2.5 text-[11.5px] leading-relaxed break-words text-faint">{{ block.note }}</p>
  </div>
</template>
