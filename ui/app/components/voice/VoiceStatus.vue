<script setup lang="ts">
// The one line the whole screen is read through: phase, then error or a helpful note.
const props = withDefaults(defineProps<{
  text: string
  detail?: string
  tone?: 'neutral' | 'danger' | 'accent'
  busy?: boolean
}>(), { tone: 'neutral' })

const spoken = computed(() => [props.text, props.detail].filter(Boolean).join('. '))
const color = computed(() => ({ neutral: 'text-fg', accent: 'text-accent', danger: 'text-danger' }[props.tone]))
</script>

<template>
  <div class="flex max-w-[34rem] flex-col items-center gap-1.5 px-4 text-center">
    <p
      :class="['flex items-center justify-center gap-2 text-[17px] font-medium tracking-tight sm:text-xl', color]"
      role="status"
      :aria-live="tone === 'danger' ? 'assertive' : 'polite'"
      :aria-label="spoken"
    >
      <UiSpinner v-if="busy" :size="17" class="-ml-1" />
      <span>{{ text }}</span>
    </p>
    <p v-if="detail" :class="['text-[13.5px] leading-snug', tone === 'danger' ? 'text-danger/85' : 'text-muted']">{{ detail }}</p>
  </div>
</template>
