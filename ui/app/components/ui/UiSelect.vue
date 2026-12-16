<script setup lang="ts">
import type { StyleValue } from 'vue'
defineOptions({ inheritAttrs: false })
interface SelectOption { value: string | number; label: string; hint?: string; disabled?: boolean }
defineProps<{ options: SelectOption[]; placeholder?: string; disabled?: boolean }>()
const model = defineModel<string | number | null | undefined>()
const field = inject<{ id: string; describedBy: Ref<string | undefined>; invalid: Ref<boolean> } | null>('ui-field', null)
const attrs = useAttrs()
const rest = computed(() => {
  const { class: _c, style: _s, ...r } = attrs
  return r
})
</script>

<template>
  <div :class="['relative', attrs.class]" :style="attrs.style as StyleValue">
    <select
      :id="field?.id"
      v-model="model"
      v-bind="rest"
      :disabled="disabled"
      :aria-invalid="field?.invalid.value || undefined"
      :aria-describedby="field?.describedBy.value"
      :class="[
        'h-11 w-full cursor-pointer appearance-none rounded-xl border bg-surface-2/70 pr-10 pl-3.5 text-[16px] text-fg transition-[border-color,box-shadow] duration-200 sm:text-[15px]',
        'focus:border-accent focus:shadow-[0_0_0_3px_var(--c-accent-soft)] focus:outline-none disabled:opacity-55',
        field?.invalid.value ? 'border-danger' : 'border-line hover:border-line-strong',
        (model === undefined || model === null || model === '') && 'text-faint',
      ]"
    >
      <option v-if="placeholder" value="" disabled>{{ placeholder }}</option>
      <option v-for="o in options" :key="o.value" :value="o.value" :disabled="o.disabled" class="bg-surface text-fg">
        {{ o.hint ? `${o.label} · ${o.hint}` : o.label }}
      </option>
    </select>
    <Icon name="lucide:chevrons-up-down" class="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
  </div>
</template>
