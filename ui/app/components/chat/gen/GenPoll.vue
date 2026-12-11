<script setup lang="ts">
// A poll: pick one (or several) options, then Vote sends the pick as a chat message.
// Picking never sends on its own, so a stray tap can't answer for the user.
import type { GenBlock } from '~/utils/genui'
import { useGenResolved } from '~/composables/useGenResolved'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ action: [text: string] }>()
const { get, resolve } = useGenResolved()

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '')
const title = computed(() => str(props.block.title) || 'Poll')
const multiple = computed(() => props.block.multiple === true)
const options = computed(() => {
  const raw: unknown[] = Array.isArray(props.block.options) ? props.block.options : []
  const out: { label: string; hint: string }[] = []
  for (const o of raw.slice(0, 12)) {
    const r = o && typeof o === 'object' ? (o as Record<string, unknown>) : {}
    const label = typeof o === 'string' ? o.trim() : str(r.label)
    if (label && !out.some((x) => x.label === label)) out.push({ label, hint: str(r.hint) })
  }
  return out
})
const picked = ref<string[]>([])
const resolved = computed(() => get(props.blockId))
// The resolution label is the picked labels joined with ', ', which restores the highlight after a reload.
const chosen = (label: string) => resolved.value
  ? resolved.value.label === label || resolved.value.label.split(', ').includes(label)
  : picked.value.includes(label)

function toggle(label: string) {
  if (resolved.value) return
  if (!multiple.value) picked.value = [label]
  else picked.value = picked.value.includes(label) ? picked.value.filter((l) => l !== label) : [...picked.value, label]
}
function onArrow(e: KeyboardEvent) {
  if (multiple.value) return
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  const n = options.value.length
  if (!step || !n) return
  e.preventDefault()
  const group = e.currentTarget as HTMLElement
  const i = options.value.findIndex((o) => o.label === picked.value[0])
  toggle(options.value[(Math.max(i, step > 0 ? -1 : 0) + step + n) % n]!.label)
  nextTick(() => group.querySelector<HTMLElement>('[tabindex="0"]')?.focus())
}
function vote() {
  if (resolved.value || !picked.value.length) return
  // Keep the option order, not the tap order.
  const labels = options.value.map((o) => o.label).filter((l) => picked.value.includes(l)).join(', ')
  resolve(props.blockId, { label: labels, outcome: 'done' })
  emit('action', `${title.value}: ${labels}`)
}
</script>

<template>
  <section class="rounded-2xl border border-line bg-surface-2/50 p-4" :aria-label="title">
    <div class="flex items-start gap-3">
      <span class="grid size-8 shrink-0 place-items-center rounded-xl bg-surface-3 text-muted" aria-hidden="true">
        <Icon name="lucide:vote" class="size-4" />
      </span>
      <div class="min-w-0 flex-1 pt-1">
        <h3 :id="`${blockId}-poll`" class="text-[14px] font-medium break-words text-fg">{{ title }}</h3>
        <p v-if="str(block.description)" class="mt-1 text-[13px] leading-relaxed break-words text-muted">{{ str(block.description) }}</p>
      </div>
      <span class="shrink-0 pt-1.5 text-[12px] text-faint">{{ multiple ? 'Pick any' : 'Pick one' }}</span>
    </div>

    <div
      :role="multiple ? 'group' : 'radiogroup'"
      :aria-labelledby="`${blockId}-poll`"
      class="mt-3 flex flex-col gap-2"
      @keydown="onArrow"
    >
      <button
        v-for="(o, i) in options"
        :key="o.label"
        type="button"
        :role="multiple ? 'checkbox' : 'radio'"
        :aria-checked="chosen(o.label)"
        :aria-disabled="!!resolved || undefined"
        :tabindex="multiple || chosen(o.label) || (!picked.length && i === 0) ? 0 : -1"
        :class="[
          'press flex min-h-11 w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-[border-color,background-color,opacity]',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          chosen(o.label) ? 'border-accent bg-accent-soft' : 'border-line bg-surface/60',
          resolved ? 'cursor-default' : !chosen(o.label) && 'hover:border-line-strong hover:bg-surface-3/60',
          resolved && !chosen(o.label) && 'opacity-45',
        ]"
        @click="toggle(o.label)"
      >
        <span
          :class="['grid size-5 shrink-0 place-items-center border transition-colors', multiple ? 'rounded-md' : 'rounded-pill',
                   chosen(o.label) ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong']"
          aria-hidden="true"
        >
          <Icon v-if="chosen(o.label) && multiple" name="lucide:check" class="size-3.5" />
          <span v-else-if="chosen(o.label)" class="size-2 rounded-pill bg-accent-fg" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block text-[14px] break-words text-fg">{{ o.label }}</span>
          <span v-if="o.hint" class="mt-0.5 block text-[12.5px] leading-snug break-words text-muted">{{ o.hint }}</span>
        </span>
      </button>
    </div>

    <div aria-live="polite">
      <p v-if="resolved" class="mt-3 flex items-center gap-2 text-[13px] text-muted">
        <Icon name="lucide:check" class="size-4 shrink-0 text-success" aria-hidden="true" />
        <span class="min-w-0 break-words">You picked {{ resolved.label }}</span>
      </p>
    </div>

    <div v-if="!resolved" class="mt-4 flex justify-end">
      <UiButton variant="solid" icon="lucide:check" :disabled="!picked.length" @click="vote">{{ str(block.submitLabel) || 'Vote' }}</UiButton>
    </div>
  </section>
</template>
