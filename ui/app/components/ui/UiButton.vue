<script setup lang="ts">
const props = withDefaults(defineProps<{
  variant?: 'solid' | 'soft' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  icon?: string
  iconRight?: string
  loading?: boolean
  block?: boolean
  to?: string
  type?: 'button' | 'submit' | 'reset'
  disabled?: boolean
}>(), { variant: 'soft', size: 'md', type: 'button' })

const NuxtLink = resolveComponent('NuxtLink')

const sizes = {
  sm: 'h-9 px-3.5 text-sm gap-1.5',
  md: 'h-11 px-5 text-[15px] gap-2',
  lg: 'h-13 px-7 text-base gap-2.5',
}
const variants = {
  solid: 'bg-accent text-accent-fg shadow-glow hover:brightness-[1.06]',
  soft: 'bg-surface-2 text-fg border border-line hover:bg-surface-3 hover:border-line-strong',
  ghost: 'text-muted hover:text-fg hover:bg-surface-2',
  danger: 'bg-danger-soft text-danger hover:bg-danger hover:text-bg',
}
const iconSize = computed(() => (props.size === 'sm' ? 'size-4' : props.size === 'lg' ? 'size-5' : 'size-[18px]'))
const inert = computed(() => props.disabled || props.loading)
</script>

<template>
  <component
    :is="to ? NuxtLink : 'button'"
    :to="to"
    :type="to ? undefined : type"
    :disabled="to ? undefined : inert"
    :aria-disabled="inert || undefined"
    :aria-busy="loading || undefined"
    :class="[
      'press relative inline-flex items-center justify-center rounded-pill font-medium whitespace-nowrap select-none disabled:opacity-50 aria-disabled:opacity-60 aria-disabled:pointer-events-none',
      sizes[size], variants[variant], block && 'w-full',
    ]"
  >
    <UiSpinner v-if="loading" :size="size === 'sm' ? 14 : 16" />
    <Icon v-else-if="icon" :name="icon" :class="iconSize" aria-hidden="true" />
    <span v-if="$slots.default" class="truncate"><slot /></span>
    <Icon v-if="iconRight" :name="iconRight" :class="iconSize" aria-hidden="true" />
  </component>
</template>
