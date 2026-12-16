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
const title = computed(() => str(props.block.title) || 'Recipe')
const image = computed(() => assetUrl(props.block.image))
const failed = ref(false)
watch(image, () => (failed.value = false))
const meta = computed(() => [
  str(props.block.servings) ? { icon: 'lucide:users', text: str(props.block.servings) } : null,
  str(props.block.time) ? { icon: 'lucide:clock', text: str(props.block.time) } : null,
].filter((m): m is { icon: string; text: string } => !!m))
const ingredients = computed(() => (Array.isArray(props.block.ingredients) ? props.block.ingredients : []).map((s) => String(s).trim()).filter(Boolean))
const instructions = computed(() => (Array.isArray(props.block.instructions) ? props.block.instructions : []).map((s) => String(s).trim()).filter(Boolean))

function openImage() {
  if (!image.value) return
  emit('image', image.value, [{ url: image.value, name: title.value }])
}
function onImageError() {
  failed.value = true
  if (image.value) markBroken(image.value)
}
</script>

<template>
  <div class="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface-2/50">
    <button v-if="image && !failed" type="button" class="press relative block w-full" :aria-label="`Open photo of ${title}`" @click="openImage">
      <img :src="image" :alt="title" class="block max-h-64 w-full object-cover" loading="lazy" decoding="async" @error="onImageError">
    </button>
    <div v-else-if="image" class="grid h-32 place-items-center bg-surface-3 text-faint" aria-hidden="true">
      <Icon name="lucide:image-off" class="size-5" />
    </div>

    <div class="flex min-w-0 flex-col gap-3 p-4">
      <div class="min-w-0">
        <h3 class="text-[15px] font-medium break-words text-fg">{{ title }}</h3>
        <p v-if="block.text" class="mt-1 text-[13px] leading-relaxed break-words text-muted">{{ block.text }}</p>
        <div v-if="meta.length" class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
          <span v-for="m in meta" :key="m.icon" class="flex items-center gap-1">
            <Icon :name="m.icon" class="size-3.5 shrink-0 text-faint" aria-hidden="true" />{{ m.text }}
          </span>
        </div>
      </div>

      <div class="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <section v-if="ingredients.length" class="min-w-0">
          <h4 class="text-[12.5px] font-semibold text-fg">Ingredients</h4>
          <ul class="mt-1.5 flex flex-col gap-1.5">
            <li v-for="(it, i) in ingredients" :key="i" class="flex items-start gap-2 text-[13px] leading-relaxed text-muted">
              <span class="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
              <span class="min-w-0 break-words">{{ it }}</span>
            </li>
          </ul>
        </section>
        <section v-if="instructions.length" class="min-w-0">
          <h4 class="text-[12.5px] font-semibold text-fg">Instructions</h4>
          <ol class="mt-1.5 flex flex-col gap-2">
            <li v-for="(step, i) in instructions" :key="i" class="flex items-start gap-2 text-[13px] leading-relaxed text-muted">
              <span class="grid size-5 shrink-0 place-items-center rounded-full bg-surface-3 text-[11px] font-semibold tabular-nums text-muted" aria-hidden="true">{{ i + 1 }}</span>
              <span class="min-w-0 break-words">{{ step }}</span>
            </li>
          </ol>
        </section>
      </div>
    </div>
  </div>
</template>
