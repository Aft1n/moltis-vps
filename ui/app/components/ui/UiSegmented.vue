<script setup lang="ts">
interface Option { value: string | number; label: string; icon?: string }
const props = withDefaults(defineProps<{ options: Option[]; size?: 'sm' | 'md'; block?: boolean; label?: string }>(), { size: 'md' })
const model = defineModel<string | number>()
const root = useTemplateRef<HTMLElement>('root')
const pill = reactive({ x: 0, w: 0, ready: false })

function measure() {
  const el = root.value?.querySelector<HTMLElement>('[aria-checked="true"]')
  if (!el) return
  pill.x = el.offsetLeft
  pill.w = el.offsetWidth
  pill.ready = true
}
watch(() => [model.value, props.options], () => nextTick(measure), { deep: true })
onMounted(measure)
useResizeObserver(root, measure)

function onKey(e: KeyboardEvent) {
  const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  if (!dir) return
  e.preventDefault()
  const i = props.options.findIndex((o) => o.value === model.value)
  const next = props.options[(i + dir + props.options.length) % props.options.length]
  if (!next) return
  model.value = next.value
  nextTick(() => root.value?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus())
}
</script>

<template>
  <div
    ref="root"
    role="radiogroup"
    :aria-label="label"
    :class="['relative inline-flex rounded-pill border border-line bg-surface-2 p-1', block && 'flex w-full']"
    @keydown="onKey"
  >
    <span
      aria-hidden="true"
      class="absolute top-1 bottom-1 rounded-pill bg-surface shadow-soft transition-[translate,width] duration-500 ease-[var(--ease-spring)] light:bg-surface"
      :style="{ width: `${pill.w}px`, translate: `${pill.x - 4}px 0`, opacity: pill.ready ? 1 : 0, left: '4px' }"
    />
    <button
      v-for="o in options"
      :key="o.value"
      type="button"
      role="radio"
      :aria-checked="model === o.value"
      :tabindex="model === o.value ? 0 : -1"
      :class="[
        'press relative z-10 inline-flex items-center justify-center gap-1.5 rounded-pill font-medium whitespace-nowrap transition-colors',
        size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-9 px-4 text-sm',
        block && 'flex-1',
        model === o.value ? 'text-fg' : 'text-muted hover:text-fg',
      ]"
      @click="model = o.value"
    >
      <Icon v-if="o.icon" :name="o.icon" class="size-4" aria-hidden="true" />
      {{ o.label }}
    </button>
  </div>
</template>
