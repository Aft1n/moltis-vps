<script setup lang="ts">
const props = withDefaults(defineProps<{ value: string; label?: string; size?: 'sm' | 'md' }>(), { label: 'Copy', size: 'sm' })
const { copy, copied, isSupported } = useClipboard({ copiedDuring: 1600, legacy: true })
const toast = useToast()
async function run() {
  try {
    await copy(props.value)
  } catch {
    toast.error('Could not copy')
  }
}
</script>

<template>
  <button
    v-if="isSupported"
    type="button"
    :aria-label="copied ? 'Copied' : label"
    :title="copied ? 'Copied' : label"
    :class="['press inline-grid shrink-0 place-items-center rounded-pill text-faint hover:bg-surface-3 hover:text-fg', size === 'sm' ? 'size-11' : 'size-12', copied && 'text-success']"
    @click.stop="run"
  >
    <Transition name="pop" mode="out-in">
      <Icon v-if="copied" key="y" name="lucide:check" class="size-4" />
      <Icon v-else key="n" name="lucide:copy" class="size-4" />
    </Transition>
    <span class="sr-only" aria-live="polite">{{ copied ? 'Copied' : '' }}</span>
  </button>
</template>
