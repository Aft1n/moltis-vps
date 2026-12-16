<script setup lang="ts">
import type { GenBlock, GenOffer } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ detail: [index: number] }>()
const title = computed(() => (typeof props.block.title === 'string' ? props.block.title.trim() : ''))
const hint = computed(() => (typeof props.block.hint === 'string' ? props.block.hint.trim() : ''))

function safeUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}
const offers = computed(() => (Array.isArray(props.block.offers) ? props.block.offers : [])
  .filter((o) => o && typeof o === 'object')
  .map((o) => {
    const rating = typeof o.rating === 'number' && Number.isFinite(o.rating) ? Math.min(5, Math.max(0, o.rating)) : null
    return {
      merchant: typeof o.merchant === 'string' ? o.merchant.trim() : '',
      price: typeof o.price === 'string' ? o.price.trim() : '',
      total: typeof o.total === 'string' ? o.total.trim() : '',
      shipping: typeof o.shipping === 'string' ? o.shipping.trim() : '',
      note: typeof o.note === 'string' ? o.note.trim() : '',
      badge: typeof o.badge === 'string' ? o.badge.trim() : '',
      rating,
      url: safeUrl(o.url),
    }
  })
  .filter((o) => o.merchant && o.price))
function onOfferClick(e: MouseEvent, index: number) {
  if ((e.target as HTMLElement | null)?.closest('a,button,input,select,textarea,[role="button"]')) return
  emit('detail', index)
}
</script>

<template>
  <div v-if="offers.length" class="min-w-0 rounded-2xl border border-line bg-surface-2/50 p-4">
    <div class="flex min-w-0 flex-wrap items-baseline gap-x-2">
      <h3 v-if="title" class="min-w-0 text-[14px] font-medium break-words text-fg">{{ title }}</h3>
      <p v-if="hint" class="text-[11.5px] text-faint">{{ hint }}</p>
    </div>
    <ul class="mt-3 flex flex-col divide-y divide-line">
      <li v-for="(o, i) in offers" :key="i" class="flex min-w-0 cursor-pointer flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:gap-3" @click="onOfferClick($event, i)">
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="text-[13.5px] font-medium break-words text-fg">{{ o.merchant }}</span>
            <span v-if="o.badge" class="rounded-pill bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">{{ o.badge }}</span>
          </div>
          <div class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-muted">
            <span v-if="o.rating !== null" class="flex items-center gap-1" role="img" :aria-label="`Rated ${o.rating.toFixed(1)} out of 5`">
              <Icon name="lucide:star" class="size-3.5 fill-current text-warning" aria-hidden="true" />
              <span class="tabular-nums" aria-hidden="true">{{ o.rating.toFixed(1) }}</span>
            </span>
            <span v-if="o.shipping">{{ o.shipping }}</span>
            <span v-if="o.total">Total {{ o.total }}</span>
          </div>
          <p v-if="o.note" class="mt-1 text-[12px] leading-relaxed break-words text-faint">{{ o.note }}</p>
        </div>
        <div class="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-1.5">
          <span class="text-lg font-semibold tabular-nums text-fg">{{ o.price }}</span>
          <div class="flex items-center gap-1.5">
            <UiIconButton icon="lucide:info" :label="`Details for ${o.merchant}`" size="sm" @click.stop="emit('detail', i)" />
            <UiButton v-if="o.url" size="sm" variant="soft" :to="o.url" target="_blank" rel="noopener noreferrer" icon-right="lucide:external-link">Visit</UiButton>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
