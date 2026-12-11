<script setup lang="ts">
import { markBroken } from '~/utils/media'

const props = withDefaults(defineProps<{ url: string; kind?: 'image' | 'audio' | 'video' | 'file'; name?: string; size?: number; mime?: string; compact?: boolean }>(), { kind: 'image' })
const emit = defineEmits<{ open: [] }>()
const loaded = ref(false)
const failed = ref(false)
// Range requests to the media store can come back as a full 200 (R2), which WebKit rejects for <audio>.
// Fetch the clip once into a blob URL instead, so playback never depends on Range.
const audioSrc = ref<string | null>(null)
const audioFailed = ref(false)
let audioObjectUrl: string | null = null
function releaseAudio() {
  if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl)
  audioObjectUrl = null
  audioSrc.value = null
}
watch(() => [props.url, props.kind] as const, async () => {
  releaseAudio()
  audioFailed.value = false
  if (props.kind !== 'audio' || !props.url) return
  try {
    const res = await fetch(props.url, { credentials: 'same-origin' })
    if (!res.ok) throw new Error(String(res.status))
    audioObjectUrl = URL.createObjectURL(await res.blob())
    audioSrc.value = audioObjectUrl
  } catch {
    audioFailed.value = true
  }
}, { immediate: true })
onBeforeUnmount(releaseAudio)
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
  <!-- a failed image opens the file itself: a blank or icon-only box would just look broken -->
  <a
    v-if="kind === 'image' && failed"
    :href="url"
    target="_blank"
    rel="noopener"
    :class="['press flex min-w-0 items-center gap-2.5 rounded-2xl border border-line bg-surface-2 p-3 pr-4 text-faint hover:border-line-strong', compact ? 'w-full max-w-40' : 'w-full max-w-[26rem]']"
  >
    <Icon name="lucide:image-off" class="size-5 shrink-0" aria-hidden="true" />
    <span class="min-w-0 flex-1 truncate text-[13px]">Image unavailable</span>
    <Icon name="lucide:external-link" class="size-4 shrink-0" aria-hidden="true" />
  </a>
  <button
    v-else-if="kind === 'image'"
    type="button"
    :class="['press group relative block overflow-hidden rounded-2xl border border-line bg-surface-2', compact ? 'size-28' : 'w-full max-w-full sm:max-w-[26rem]']"
    :aria-label="`Open image${name ? ` ${name}` : ''}`"
    @click="emit('open')"
  >
    <UiSkeleton v-if="!loaded" class="absolute inset-0 rounded-none" />
    <img
      :src="url"
      :alt="name || 'Image'"
      loading="lazy"
      decoding="async"
      :class="['block transition-[opacity,scale] duration-500 group-hover:scale-[1.02]', compact ? 'size-full object-cover' : 'h-auto w-full max-h-[min(70vh,26rem)] object-contain', loaded ? 'opacity-100' : 'min-h-40 w-full opacity-0']"
      @load="loaded = true"
      @error="failed = true; markBroken(url)"
    >
  </button>
  <div v-else-if="kind === 'audio'" class="flex w-full max-w-sm items-center gap-3 rounded-2xl border border-line bg-surface-2 p-2.5 pr-3">
    <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><Icon name="lucide:audio-lines" class="size-5" aria-hidden="true" /></span>
    <audio v-if="audioSrc" :src="audioSrc" controls preload="metadata" class="h-10 min-w-0 flex-1" :aria-label="name || 'Audio'" />
    <span v-else-if="audioFailed" class="min-w-0 flex-1 text-[12px] text-danger">Audio unavailable</span>
    <UiSkeleton v-else class="h-10 flex-1" />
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
