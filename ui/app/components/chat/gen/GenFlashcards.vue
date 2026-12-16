<script setup lang="ts">
import type { GenBlock } from '~/utils/genui'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const title = computed(() => str(props.block.title))
const cards = computed(() => (Array.isArray(props.block.flashcards) ? props.block.flashcards : [])
  .filter((c) => c && typeof c === 'object' && str(c.front) && str(c.back))
  .map((c) => ({ front: str(c.front), back: str(c.back), hint: str(c.hint) })))
const index = ref(0)
const revealed = ref(false)
watch(cards, () => { index.value = 0; revealed.value = false })
const current = computed(() => cards.value[index.value] ?? cards.value[0] ?? null)
function prev() {
  if (index.value > 0) { index.value -= 1; revealed.value = false }
}
function next() {
  if (index.value < cards.value.length - 1) { index.value += 1; revealed.value = false }
}
function toggle() { revealed.value = !revealed.value }
</script>

<template>
  <div v-if="current" class="min-w-0 rounded-2xl border border-line bg-surface-2/50 p-4">
    <div class="flex min-w-0 items-center justify-between gap-2">
      <h3 v-if="title" class="min-w-0 truncate text-[14px] font-medium text-fg">{{ title }}</h3>
      <span class="ml-auto shrink-0 text-[12px] tabular-nums text-faint">{{ index + 1 }} / {{ cards.length }}</span>
    </div>

    <div class="mt-3 rounded-xl border border-line bg-surface/60 p-4">
      <p class="text-[11px] font-medium tracking-wide text-faint uppercase">{{ revealed ? 'Answer' : 'Question' }}</p>
      <p class="mt-1.5 text-[15px] leading-relaxed break-words text-fg">{{ current.front }}</p>
      <p v-if="current.hint && !revealed" class="mt-2 text-[12px] leading-relaxed break-words text-faint">Hint: {{ current.hint }}</p>
      <div v-if="revealed" aria-live="polite" class="mt-3 border-t border-line pt-3">
        <p class="text-[14px] leading-relaxed break-words whitespace-pre-line text-muted">{{ current.back }}</p>
      </div>
    </div>

    <div class="mt-3 flex flex-wrap items-center gap-2">
      <UiButton size="sm" variant="soft" :icon="revealed ? 'lucide:eye-off' : 'lucide:eye'" :aria-expanded="revealed" @click="toggle">
        {{ revealed ? 'Hide answer' : 'Show answer' }}
      </UiButton>
      <div class="ml-auto flex items-center gap-1.5">
        <UiButton size="sm" variant="ghost" icon="lucide:chevron-left" :disabled="index === 0" @click="prev">Previous</UiButton>
        <UiButton size="sm" variant="ghost" icon-right="lucide:chevron-right" :disabled="index >= cards.length - 1" @click="next">Next</UiButton>
      </div>
    </div>
  </div>
</template>
