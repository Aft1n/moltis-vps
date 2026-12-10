<script setup lang="ts">
const props = withDefaults(defineProps<{ url: string; kind?: 'image' | 'audio' | 'video' | 'file'; name?: string; size?: number; mime?: string; compact?: boolean }>(), { kind: 'image' })
const emit = defineEmits<{ open: [] }>()
const loaded = ref(false)
const failed = ref(false)
const sizeLabel = computed(() => {
  const s = props.size
  if (!s) return ''
  return s < 1024 ? `${s} B` : s < 1048576 ? `${(s / 1024).toFixed(0)} KB` : `${(s / 1048576).toFixed(1)} MB`
})
const fileIcon = computed(() => {
  const m = props.mime ?? props.name ?? ''
  if (/pdf/i.test(m)) return 'lucide:file-text'
  if (/sheet|csv|xls/i.test(m)) return 'lucide:file-spreadsheet'
  if (/zip|tar|gz/i.test(m)) return 'lucide:file-archive'
  return 'lucide:file'
})
</script>

<template>
  <button
    v-if="kind === 'image'"
    type="button"
    :class="['press group relative block overflow-hidden rounded-2xl border border-line bg-surface-2', compact ? 'size-28' : 'w-full max-w-[26rem]']"
    :aria-label="`Open image${name ? ` ${name}` : ''}`"
    @click="emit('open')"
  >
    <UiSkeleton v-if="!loaded && !failed" :class="['absolute inset-0 rounded-none', !compact && 'min-h-40 min-w-56']" />
    <div v-if="failed" class="grid min-h-28 min-w-40 place-items-center p-4 text-center text-[13px] text-faint">
      <Icon name="lucide:image-off" class="mb-1 size-6" />Image unavailable
    </div>
    <img
      v-else
      :src="url"
      :alt="name || 'Image'"
      loading="lazy"
      decoding="async"
      :class="['block transition-[opacity,scale] duration-500 group-hover:scale-[1.02]', compact ? 'size-full object-cover' : 'h-auto w-full max-h-[min(70vh,26rem)] object-contain', loaded ? 'opacity-100' : 'min-h-40 min-w-56 opacity-0']"
      @load="loaded = true"
      @error="failed = true"
    >
  </button>
  <div v-else-if="kind === 'audio'" class="flex w-full max-w-sm items-center gap-3 rounded-2xl border border-line bg-surface-2 p-2.5 pr-3">
    <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon name="lucide:audio-lines" class="size-5" aria-hidden="true" /></span>
    <audio :src="url" controls preload="metadata" class="h-10 min-w-0 flex-1" :aria-label="name || 'Audio'" />
  </div>
  <video v-else-if="kind === 'video'" :src="url" controls playsinline preload="metadata" class="max-h-[26rem] max-w-full rounded-2xl border border-line bg-surface-2" :aria-label="name || 'Video'" />
  <a v-else :href="url" target="_blank" rel="noopener" :download="name || true" class="press flex max-w-sm items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3 pr-4 hover:border-line-strong">
    <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-info-soft text-info"><Icon :name="fileIcon" class="size-5" aria-hidden="true" /></span>
    <span class="min-w-0 flex-1">
      <span class="block truncate text-sm font-medium text-fg">{{ name || 'File' }}</span>
      <span class="block text-xs text-faint">{{ sizeLabel || 'Download' }}</span>
    </span>
    <Icon name="lucide:download" class="size-4 text-faint" aria-hidden="true" />
  </a>
</template>
