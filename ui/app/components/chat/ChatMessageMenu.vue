<script setup lang="ts">
// Right-click / long-press menu for a chat message. Positioned at the pointer and dismissed by
// click-outside, Esc or scroll; items are simple { label, icon, danger?, onSelect } entries.
export interface MenuAction { label: string; icon: string; danger?: boolean; primary?: boolean; hint?: string; onSelect: () => void }
const props = defineProps<{ x: number; y: number; actions: MenuAction[] }>()
const emit = defineEmits<{ close: [] }>()
const el = useTemplateRef<HTMLElement>('el')
const style = computed(() => ({
  left: `${Math.min(props.x, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 240)}px`,
  top: `${Math.min(props.y, (typeof window !== 'undefined' ? window.innerHeight : 800) - 8 - props.actions.length * 38)}px`,
}))
function run(a: MenuAction) { emit('close'); a.onSelect() }
function onDoc(e: Event) {
  if (e instanceof KeyboardEvent && e.key === 'Escape') return emit('close')
  if (e.type === 'scroll') return emit('close')
  const t = e.target as Node | null
  if (el.value && t && !el.value.contains(t)) emit('close')
}
onMounted(() => {
  document.addEventListener('pointerdown', onDoc, true)
  document.addEventListener('keydown', onDoc)
  window.addEventListener('scroll', onDoc, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDoc, true)
  document.removeEventListener('keydown', onDoc)
  window.removeEventListener('scroll', onDoc, true)
})
</script>

<template>
  <Teleport to="body">
    <div ref="el" class="glass fixed z-[var(--z-menu)] w-56 rounded-2xl p-1.5 shadow-lift" :style="style" role="menu" aria-label="Message actions">
      <button
        v-for="a in actions"
        :key="a.label"
        type="button"
        role="menuitem"
        :class="['flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13.5px] transition-colors', a.danger ? 'text-danger hover:bg-danger-soft' : a.primary ? 'bg-accent-soft font-medium text-accent hover:bg-accent-soft/80' : 'text-fg hover:bg-surface-2']"
        @click="run(a)"
      >
        <Icon :name="a.icon" class="size-4 shrink-0" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate">{{ a.label }}</span>
        <span v-if="a.hint" class="text-[11px] text-faint">{{ a.hint }}</span>
      </button>
    </div>
  </Teleport>
</template>
