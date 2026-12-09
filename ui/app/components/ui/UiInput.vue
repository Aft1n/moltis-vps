<script setup lang="ts">
import type { StyleValue } from 'vue'
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{
  type?: string
  placeholder?: string
  icon?: string
  clearable?: boolean
  disabled?: boolean
  size?: 'md' | 'lg'
}>(), { type: 'text', size: 'md' })
const model = defineModel<string | number | null>({ default: '' })
const field = inject<{ id: string; describedBy: Ref<string | undefined>; invalid: Ref<boolean> } | null>('ui-field', null)
const attrs = useAttrs()
const input = useTemplateRef<HTMLInputElement>('input')
const reveal = ref(false)
const isPassword = computed(() => props.type === 'password')
const rest = computed(() => {
  const { class: _c, style: _s, ...r } = attrs
  return r
})
defineExpose({ focus: () => input.value?.focus() })
function clear() {
  model.value = ''
  input.value?.focus()
}
</script>

<template>
  <div
    :class="[
      'group relative flex items-center rounded-xl border bg-surface-2/70 transition-[border-color,box-shadow,background-color] duration-200',
      'focus-within:border-accent focus-within:bg-surface focus-within:shadow-[0_0_0_4px_var(--c-accent-soft)]',
      field?.invalid.value ? 'border-danger' : 'border-line hover:border-line-strong',
      disabled && 'opacity-55',
      size === 'lg' ? 'h-13' : 'h-11',
      attrs.class,
    ]"
    :style="attrs.style as StyleValue"
  >
    <Icon v-if="icon" :name="icon" class="pointer-events-none ml-3.5 size-[18px] shrink-0 text-faint group-focus-within:text-accent" aria-hidden="true" />
    <input
      :id="field?.id"
      ref="input"
      v-model="model"
      v-bind="rest"
      :type="isPassword && reveal ? 'text' : type"
      :placeholder="placeholder"
      :disabled="disabled"
      :aria-invalid="field?.invalid.value || undefined"
      :aria-describedby="field?.describedBy.value"
      :class="['h-full min-w-0 flex-1 bg-transparent px-3.5 text-[15px] text-fg placeholder:text-faint focus:outline-none', icon && 'pl-2.5']"
    >
    <button v-if="clearable && model" type="button" aria-label="Clear" class="press mr-1.5 grid size-8 place-items-center rounded-pill text-faint hover:bg-surface-3 hover:text-fg" @click="clear">
      <Icon name="lucide:x" class="size-4" />
    </button>
    <button v-if="isPassword" type="button" :aria-label="reveal ? 'Hide password' : 'Show password'" class="press mr-1.5 grid size-8 place-items-center rounded-pill text-faint hover:text-fg" @click="reveal = !reveal">
      <Icon :name="reveal ? 'lucide:eye-off' : 'lucide:eye'" class="size-4" />
    </button>
    <slot name="trailing" />
  </div>
</template>
