<script setup lang="ts">
import type { StyleValue } from 'vue'
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ rows?: number; autoresize?: boolean; placeholder?: string; disabled?: boolean; maxHeight?: number; mono?: boolean }>(), { rows: 3, maxHeight: 420 })
const model = defineModel<string>({ default: '' })
const field = inject<{ id: string; describedBy: Ref<string | undefined>; invalid: Ref<boolean> } | null>('ui-field', null)
const el = useTemplateRef<HTMLTextAreaElement>('el')
const attrs = useAttrs()
const rest = computed(() => {
  const { class: _c, style: _s, ...r } = attrs
  return r
})
let lastWidth = 0
function resize() {
  const t = el.value
  // Hidden (v-show tab, closed sheet): scrollHeight is 0 and would squash it; measure once it is shown.
  if (!t || !props.autoresize || !t.offsetParent) return
  lastWidth = t.clientWidth
  t.style.height = 'auto'
  t.style.height = `${Math.min(t.scrollHeight + 2, props.maxHeight)}px`
}
watch(model, () => nextTick(resize))
onMounted(resize)
// Becoming visible or changing width (hidden→shown, panel resize) re-measures.
useResizeObserver(el, () => { if (el.value && el.value.clientWidth !== lastWidth) resize() })
defineExpose({ focus: () => el.value?.focus() })
</script>

<template>
  <textarea
    :id="field?.id"
    ref="el"
    v-model="model"
    v-bind="rest"
    :rows="rows"
    :placeholder="placeholder"
    :disabled="disabled"
    :aria-invalid="field?.invalid.value || undefined"
    :aria-describedby="field?.describedBy.value"
    :style="attrs.style as StyleValue"
    :class="[
      'scroll-y w-full resize-none rounded-xl border bg-surface-2/70 px-3.5 py-3 text-[15px] leading-relaxed text-fg placeholder:text-faint transition-[border-color,box-shadow,background-color] duration-200',
      'focus:border-accent focus:bg-surface focus:shadow-[0_0_0_4px_var(--c-accent-soft)] focus:outline-none disabled:opacity-55',
      field?.invalid.value ? 'border-danger' : 'border-line hover:border-line-strong',
      mono && 'font-mono text-[13px]',
      !autoresize && 'resize-y',
      attrs.class,
    ]"
  />
</template>
