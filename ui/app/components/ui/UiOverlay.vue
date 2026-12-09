<script setup lang="ts">
// Shared modal plumbing for UiSheet/UiDialog: teleport, scrim, Escape, focus trap + restore.
const props = withDefaults(defineProps<{ open: boolean; z?: number; scrimClass?: string }>(), { z: 50 })
const emit = defineEmits<{ close: [] }>()
const panel = useTemplateRef<HTMLElement>('panel')
let restore: HTMLElement | null = null

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

watch(() => props.open, async (open) => {
  if (open) {
    restore = document.activeElement as HTMLElement | null
    await nextTick()
    const el = panel.value
    const target = el?.querySelector<HTMLElement>('[autofocus]') ?? el?.querySelector<HTMLElement>(FOCUSABLE)
    ;(target ?? el)?.focus({ preventScroll: true })
  } else if (restore) {
    restore.focus?.({ preventScroll: true })
    restore = null
  }
}, { immediate: true })

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.stopPropagation()
    emit('close')
    return
  }
  if (e.key !== 'Tab' || !panel.value) return
  const items = [...panel.value.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null)
  if (!items.length) return
  const first = items[0]!
  const last = items[items.length - 1]!
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="open" :class="['fixed inset-0 bg-scrim backdrop-blur-[2px]', scrimClass]" :style="{ zIndex: z }" aria-hidden="true" @click="emit('close')" />
    </Transition>
    <div ref="panel" tabindex="-1" class="pointer-events-none fixed inset-0 outline-none" :style="{ zIndex: z }" @keydown="onKey">
      <slot />
    </div>
  </Teleport>
</template>
