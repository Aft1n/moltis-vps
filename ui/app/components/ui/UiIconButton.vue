<script setup lang="ts">
const props = withDefaults(defineProps<{
  icon: string
  label: string
  variant?: 'solid' | 'soft' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  to?: string
  active?: boolean
  loading?: boolean
  disabled?: boolean
  type?: 'button' | 'submit'
}>(), { variant: 'ghost', size: 'md', type: 'button' })

const NuxtLink = resolveComponent('NuxtLink')
const sizes = { sm: 'size-9', md: 'size-11', lg: 'size-13' }
const icons = { sm: 'size-[17px]', md: 'size-5', lg: 'size-6' }
const variants = {
  solid: 'bg-accent text-accent-fg shadow-glow hover:brightness-[1.06]',
  soft: 'bg-surface-2 text-fg border border-line hover:bg-surface-3',
  ghost: 'text-muted hover:text-fg hover:bg-surface-2',
  danger: 'text-danger hover:bg-danger-soft',
}
const cls = computed(() => [
  'press inline-flex shrink-0 items-center justify-center rounded-pill disabled:opacity-40',
  sizes[props.size], variants[props.variant], props.active && 'bg-accent-soft text-accent',
])
</script>

<template>
  <component
    :is="to ? NuxtLink : 'button'"
    :to="to"
    :type="to ? undefined : type"
    :disabled="to ? undefined : disabled || loading"
    :aria-label="label"
    :title="label"
    :aria-pressed="active === undefined || to ? undefined : active"
    :class="cls"
  >
    <UiSpinner v-if="loading" :size="16" />
    <Icon v-else :name="icon" :class="icons[size]" aria-hidden="true" />
  </component>
</template>
