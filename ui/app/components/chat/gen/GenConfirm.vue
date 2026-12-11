<script setup lang="ts">
// Preview of something the assistant is about to do. Confirm/Cancel only send a chat message;
// the assistant acts on the reply, this card never performs the action itself.
import type { GenBlock } from '~/utils/genui'
import { useGenResolved } from '~/composables/useGenResolved'

const props = defineProps<{ block: GenBlock; blockId: string }>()
const emit = defineEmits<{ action: [text: string] }>()
const { get, resolve } = useGenResolved()

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const title = computed(() => str(props.block.title) || 'Confirm')
const pairs = computed(() => (Array.isArray(props.block.pairs) ? props.block.pairs : [])
  .filter((p) => p && typeof p === 'object' && (str(p.k) || str(String(p.v ?? ''))))
  .slice(0, 12))
const danger = computed(() => props.block.danger === true || props.block.tone === 'danger')
const warning = computed(() => !danger.value && props.block.tone === 'warning')
const confirmLabel = computed(() => str(props.block.confirmLabel) || 'Confirm')
const cancelLabel = computed(() => str(props.block.cancelLabel) || 'Cancel')
const resolved = computed(() => get(props.blockId))

function answer(yes: boolean) {
  if (resolved.value) return
  resolve(props.blockId, yes ? { label: confirmLabel.value, outcome: 'yes' } : { label: cancelLabel.value, outcome: 'no' })
  emit('action', yes
    ? str(props.block.confirmSend) || `Yes, go ahead: ${title.value}`
    : str(props.block.cancelSend) || `No, don't: ${title.value}`)
}
</script>

<template>
  <section class="rounded-2xl border border-line bg-surface-2/50 p-4" :aria-label="title">
    <div class="flex items-start gap-3">
      <span
        :class="['grid size-8 shrink-0 place-items-center rounded-xl',
                 danger ? 'bg-danger-soft text-danger' : warning ? 'bg-warning-soft text-warning' : 'bg-accent-soft text-accent']"
        aria-hidden="true"
      >
        <Icon :name="danger || warning ? 'lucide:triangle-alert' : 'lucide:shield-check'" class="size-4" />
      </span>
      <div class="min-w-0 flex-1 pt-1">
        <h3 class="text-[14px] font-medium break-words text-fg">{{ title }}</h3>
        <p v-if="str(block.text)" class="mt-1 text-[13px] leading-relaxed break-words whitespace-pre-line text-muted">{{ str(block.text) }}</p>
      </div>
    </div>

    <dl v-if="pairs.length" class="mt-3 divide-y divide-line rounded-xl border border-line bg-surface/50 px-3">
      <div v-for="(p, i) in pairs" :key="i" class="flex flex-col gap-0.5 py-2 text-[13px] sm:flex-row sm:gap-3">
        <dt class="shrink-0 text-faint sm:w-32 sm:truncate">{{ str(p.k) }}</dt>
        <dd class="min-w-0 break-words whitespace-pre-line text-fg">{{ String(p.v ?? '') }}</dd>
      </div>
    </dl>

    <div aria-live="polite">
      <p
        v-if="resolved"
        :class="['mt-3 flex items-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-medium',
                 resolved.outcome === 'yes' ? 'bg-success-soft text-success' : 'bg-surface-3 text-muted']"
      >
        <Icon :name="resolved.outcome === 'yes' ? 'lucide:check' : 'lucide:x'" class="size-4 shrink-0" aria-hidden="true" />
        <span class="min-w-0 truncate">{{ resolved.outcome === 'yes' ? `Confirmed · ${resolved.label}` : 'Cancelled' }}</span>
      </p>
    </div>

    <div v-if="!resolved" class="mt-4 flex flex-wrap items-center justify-end gap-2">
      <UiButton variant="ghost" @click="answer(false)">{{ cancelLabel }}</UiButton>
      <UiButton :variant="danger ? 'danger' : 'solid'" :icon="danger ? 'lucide:triangle-alert' : 'lucide:check'" @click="answer(true)">{{ confirmLabel }}</UiButton>
    </div>
  </section>
</template>
