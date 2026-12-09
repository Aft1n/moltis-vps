<script setup lang="ts">
withDefaults(defineProps<{ text: string; side?: 'top' | 'bottom' | 'right' | 'left' }>(), { side: 'top' })
const id = useId()
</script>

<template>
  <span class="group/tt relative inline-flex" :aria-describedby="id">
    <slot />
    <span
      :id="id"
      role="tooltip"
      :class="[
        'pointer-events-none absolute z-[70] w-max max-w-60 rounded-xl bg-fg px-2.5 py-1.5 text-xs font-medium text-bg opacity-0 shadow-lift transition-[opacity,scale] duration-200 [scale:0.92]',
        'delay-0 group-hover/tt:opacity-100 group-hover/tt:[scale:1] group-hover/tt:delay-300 group-focus-within/tt:opacity-100 group-focus-within/tt:[scale:1]',
        {
          top: 'bottom-full left-1/2 mb-2 -translate-x-1/2 origin-bottom',
          bottom: 'top-full left-1/2 mt-2 -translate-x-1/2 origin-top',
          right: 'top-1/2 left-full ml-2 -translate-y-1/2 origin-left',
          left: 'top-1/2 right-full mr-2 -translate-y-1/2 origin-right',
        }[side],
      ]"
    >{{ text }}</span>
  </span>
</template>
