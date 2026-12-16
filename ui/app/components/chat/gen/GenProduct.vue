<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ action: [text: string]; detail: [] }>()

function safeUrl(v: unknown, httpsOnly = false): string | null {
  if (typeof v !== 'string') return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || (!httpsOnly && u.protocol === 'http:') ? u.href : null
  } catch {
    return null
  }
}

const title = computed(() => props.block.title?.trim() || 'Product')
const image = computed(() => safeUrl(props.block.image, true))
const failed = ref(false)
watch(image, () => (failed.value = false))
const link = computed(() => safeUrl(props.block.url))
const price = computed(() => (props.block.price == null ? '' : String(props.block.price).trim()))
const rating = computed(() => {
  const n = Number(props.block.rating)
  return props.block.rating == null || !Number.isFinite(n) ? null : Math.min(5, Math.max(0, n))
})
const send = computed(() => (typeof props.block.send === 'string' ? props.block.send.trim() : ''))
function onCardClick(e: MouseEvent) {
  if ((e.target as HTMLElement | null)?.closest('a,button,input,select,textarea,[role="button"]')) return
  emit('detail')
}
</script>

<template>
  <div class="flex cursor-pointer flex-col gap-3.5 rounded-2xl border border-line bg-surface-2/50 p-4 transition-colors hover:border-accent/30 sm:flex-row" @click="onCardClick">
    <div class="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-xl bg-surface-3 sm:w-[120px] sm:self-start">
      <img
        v-if="image && !failed"
        :src="image"
        :alt="title"
        loading="lazy"
        class="size-full object-cover"
        @error="failed = true"
      >
      <div v-else class="grid size-full place-items-center text-faint" aria-hidden="true">
        <Icon name="lucide:package" class="size-6" />
      </div>
    </div>

    <div class="flex min-w-0 flex-1 flex-col">
      <span v-if="block.badge" class="mb-1.5 self-start rounded-pill bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">{{ block.badge }}</span>
      <h3 class="text-[14px] font-medium text-fg">{{ title }}</h3>
      <p v-if="block.hint" class="mt-0.5 truncate text-[12px] text-faint">{{ block.hint }}</p>

      <div v-if="price || rating !== null" class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span v-if="price" class="text-xl font-semibold tabular-nums text-fg">{{ price }}</span>
        <span v-if="rating !== null" class="flex items-center gap-1" role="img" :aria-label="`Rated ${rating.toFixed(1)} out of 5`">
          <span class="flex" aria-hidden="true">
            <Icon
              v-for="i in 5"
              :key="i"
              name="lucide:star"
              :class="['size-3.5', i <= Math.round(rating) ? 'fill-current text-warning' : 'text-line-strong']"
            />
          </span>
          <span class="text-[12px] tabular-nums text-muted" aria-hidden="true">{{ rating.toFixed(1) }}</span>
        </span>
      </div>

      <p v-if="block.text" class="mt-2 line-clamp-3 text-[13px] leading-relaxed text-muted">{{ block.text }}</p>

      <div class="mt-3 flex flex-wrap gap-2">
        <UiButton v-if="link" size="sm" :to="link" target="_blank" rel="noopener noreferrer" icon-right="lucide:external-link">View</UiButton>
        <UiButton v-if="send" size="sm" variant="ghost" class="max-w-full" icon="lucide:message-circle" @click.stop="emit('action', send)">{{ send }}</UiButton>
        <UiButton size="sm" variant="ghost" icon="lucide:info" @click.stop="emit('detail')">Details</UiButton>
      </div>
    </div>
  </div>
</template>
