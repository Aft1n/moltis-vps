<script setup lang="ts">
const props = defineProps<{ label?: string; hint?: string; error?: string; required?: boolean }>()
const id = useId()
const hintId = `${id}-hint`
provide('ui-field', { id, describedBy: computed(() => (props.error || props.hint ? hintId : undefined)), invalid: computed(() => !!props.error) })
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <label v-if="label" :for="id" class="text-sm font-medium text-fg">
      {{ label }}<span v-if="required" class="text-accent" aria-hidden="true"> *</span>
    </label>
    <slot />
    <Transition name="fade" mode="out-in">
      <p v-if="error" :id="hintId" :key="'e'" role="alert" class="flex items-center gap-1.5 text-[13px] text-danger">
        <Icon name="lucide:circle-alert" class="size-3.5 shrink-0" aria-hidden="true" />{{ error }}
      </p>
      <p v-else-if="hint" :id="hintId" :key="'h'" class="text-[13px] leading-snug text-faint">{{ hint }}</p>
    </Transition>
  </div>
</template>
