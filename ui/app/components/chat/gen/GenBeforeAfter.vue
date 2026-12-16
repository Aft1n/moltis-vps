<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'
import { markBroken } from '~/utils/media'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ image: [url: string, all?: { url: string; name?: string }[]] }>()

function assetUrl(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (/^\/api\/sessions\/[^/?#]+\/media\/[^/?#]+/.test(s)) return s
  try {
    const u = new URL(s)
    return u.protocol === 'https:' ? u.href : null
  } catch {
    return null
  }
}
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const title = computed(() => str(props.block.title))
const text = computed(() => str(props.block.text))
const before = computed(() => ({
  url: assetUrl(props.block.before?.url),
  label: str(props.block.before?.label) || 'Before',
}))
const after = computed(() => ({
  url: assetUrl(props.block.after?.url),
  label: str(props.block.after?.label) || 'After',
}))
const pos = ref(50)
const beforeFailed = ref(false)
const afterFailed = ref(false)
watch(() => [before.value.url, after.value.url], () => {
  beforeFailed.value = false
  afterFailed.value = false
})
function onSlide(e: Event) {
  const v = Number((e.target as HTMLInputElement).value)
  if (Number.isFinite(v)) pos.value = Math.min(100, Math.max(0, Math.round(v)))
}
function open(side: 'before' | 'after') {
  const target = side === 'before' ? before.value : after.value
  if (!target.url) return
  const list = [before.value, after.value]
    .filter((s): s is { url: string; label: string } => !!s.url)
    .map((s) => ({ url: s.url, name: s.label }))
  emit('image', target.url, list)
}
function fail(side: 'before' | 'after') {
  const target = side === 'before' ? before.value : after.value
  if (target.url) markBroken(target.url)
  if (side === 'before') beforeFailed.value = true
  else afterFailed.value = true
}
</script>

<template>
  <div v-if="before.url && after.url" class="min-w-0 rounded-2xl border border-line bg-surface-2/50 p-3.5">
    <p v-if="title" class="mb-2 text-[14px] font-medium break-words text-fg">{{ title }}</p>
    <div class="relative min-w-0 overflow-hidden rounded-xl border border-line bg-surface-3">
      <img
        v-if="!afterFailed"
        :src="after.url"
        :alt="after.label"
        class="block aspect-[16/10] w-full object-cover"
        loading="lazy"
        decoding="async"
        @error="fail('after')"
      >
      <div v-if="afterFailed" class="grid aspect-[16/10] w-full place-items-center text-faint" aria-hidden="true">
        <Icon name="lucide:image-off" class="size-5" />
      </div>
      <img
        v-if="!beforeFailed"
        :src="before.url"
        :alt="before.label"
        class="absolute inset-0 block size-full object-cover"
        :style="{ clipPath: `inset(0 ${100 - pos}% 0 0)` }"
        loading="lazy"
        decoding="async"
        @error="fail('before')"
      >
      <div class="pointer-events-none absolute inset-y-0 w-0.5 bg-accent" :style="{ left: `${pos}%` }" aria-hidden="true">
        <span class="absolute top-1/2 left-1/2 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-line bg-bg/90 text-fg shadow-soft">
          <Icon name="lucide:move-horizontal" class="size-3.5" />
        </span>
      </div>
      <div class="absolute top-2 right-2 flex gap-1.5">
        <button
          type="button"
          class="press grid size-8 place-items-center rounded-lg bg-bg/75 text-fg backdrop-blur hover:bg-bg"
          :aria-label="`Preview ${before.label} image`"
          @click="open('before')"
        >
          <Icon name="lucide:maximize-2" class="size-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press grid size-8 place-items-center rounded-lg bg-bg/75 text-fg backdrop-blur hover:bg-bg"
          :aria-label="`Preview ${after.label} image`"
          @click="open('after')"
        >
          <Icon name="lucide:maximize-2" class="size-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
    <div class="mt-2 flex min-w-0 items-center gap-2.5">
      <span class="shrink-0 text-[11.5px] text-faint">{{ before.label }}</span>
      <input
        type="range"
        min="0"
        max="100"
        step="1"
        :value="pos"
        class="h-5 min-w-0 flex-1 accent-[var(--c-accent)]"
        aria-label="Comparison slider: reveal before image"
        :aria-valuetext="`${pos}% before`"
        @input="onSlide"
      >
      <span class="shrink-0 text-[11.5px] text-faint">{{ after.label }}</span>
    </div>
    <p v-if="text" class="mt-1.5 text-[12px] leading-relaxed break-words text-muted">{{ text }}</p>
  </div>
</template>
