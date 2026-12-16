<script setup lang="ts">
interface Tab { value: string; label: string; icon?: string; count?: number }
const props = defineProps<{ tabs: Tab[] }>()
const model = defineModel<string>()
const root = useTemplateRef<HTMLElement>('root')
const bar = reactive({ x: 0, w: 0, ready: false })

function measure() {
  const el = root.value?.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!el) return
  bar.x = el.offsetLeft
  bar.w = el.offsetWidth
  bar.ready = true
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
}
watch(() => [model.value, props.tabs], () => nextTick(measure), { deep: true })
onMounted(() => {
  if (model.value === undefined && props.tabs[0]) model.value = props.tabs[0].value
  measure()
})
useResizeObserver(root, measure)

function onKey(e: KeyboardEvent) {
  const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
  if (!dir) return
  e.preventDefault()
  const i = props.tabs.findIndex((t) => t.value === model.value)
  const next = props.tabs[(i + dir + props.tabs.length) % props.tabs.length]
  if (!next) return
  model.value = next.value
  nextTick(() => root.value?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus())
}
</script>

<template>
  <div ref="root" role="tablist" class="no-scrollbar relative flex gap-1 overflow-x-auto border-b border-line" @keydown="onKey">
    <button
      v-for="t in tabs"
      :key="t.value"
      type="button"
      role="tab"
      :aria-selected="model === t.value"
      :tabindex="model === t.value ? 0 : -1"
      :class="[
        'relative inline-flex h-11 shrink-0 items-center gap-2 rounded-t-xl px-3.5 text-sm font-medium transition-colors',
        model === t.value ? 'text-fg' : 'text-muted hover:text-fg',
      ]"
      @click="model = t.value"
    >
      <Icon v-if="t.icon" :name="t.icon" class="size-4" aria-hidden="true" />
      {{ t.label }}
      <span v-if="t.count !== undefined" :class="['rounded-pill px-1.5 py-px text-[11px] tabular-nums', model === t.value ? 'bg-accent-soft text-accent' : 'bg-surface-3 text-faint']">{{ t.count }}</span>
    </button>
    <span
      aria-hidden="true"
      class="absolute bottom-0 left-0 h-[2px] rounded-t-pill bg-accent transition-[translate,width] duration-[var(--dur-quick)] ease-[var(--ease-out)]"
      :style="{ width: `${bar.w}px`, translate: `${bar.x}px 0`, opacity: bar.ready ? 1 : 0 }"
    />
  </div>
</template>
