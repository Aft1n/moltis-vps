<script setup lang="ts">
interface MenuItem { label: string; icon?: string; danger?: boolean; disabled?: boolean; hint?: string; description?: string; onSelect: () => void }
const props = withDefaults(defineProps<{ items: (MenuItem | 'divider')[]; align?: 'start' | 'end' | 'center'; label?: string }>(), { align: 'end', label: 'Menu' })
const open = ref(false)
const trigger = useTemplateRef<HTMLElement>('trigger')
const menu = useTemplateRef<HTMLElement>('menu')
const pos = reactive({ top: 0, left: 0, up: false })
const menuId = useId()

function place() {
  const r = trigger.value?.getBoundingClientRect()
  if (!r) return
  const w = 240
  const estH = props.items.reduce<number>((h, item) => h + (item === 'divider' ? 9 : 44 + (item.description ? 18 : 0)), 16)
  pos.up = r.bottom + estH > window.innerHeight - 8 && r.top > estH
  pos.top = pos.up ? r.top - 6 : r.bottom + 6
  const left = props.align === 'end' ? r.right - w : props.align === 'center' ? r.left + r.width / 2 - w / 2 : r.left
  pos.left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
}
async function toggle() {
  if (open.value) return close()
  place()
  open.value = true
  await nextTick()
  menuItems()[0]?.focus()
}
function close(refocus = true) {
  open.value = false
  if (refocus) trigger.value?.querySelector<HTMLElement>('button,a,[tabindex]')?.focus()
}
function menuItems() {
  return [...(menu.value?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [])]
}
function onKey(e: KeyboardEvent) {
  const list = menuItems()
  const i = list.indexOf(document.activeElement as HTMLElement)
  if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus() }
  else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus() }
  else if (e.key === 'Home') { e.preventDefault(); list[0]?.focus() }
  else if (e.key === 'End') { e.preventDefault(); list[list.length - 1]?.focus() }
  else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close() }
}
function select(item: MenuItem) {
  close(false)
  item.onSelect()
}
onClickOutside(menu, () => { if (open.value) close(false) }, { ignore: [trigger] })
useEventListener('resize', () => { if (open.value) close(false) })
useEventListener('scroll', () => { if (open.value) close(false) }, { capture: true, passive: true })
defineExpose({ open: toggle, close })
</script>

<template>
  <span ref="trigger" class="inline-flex" :aria-expanded="open" :aria-controls="open ? menuId : undefined" aria-haspopup="menu" @click.stop="toggle">
    <slot name="trigger" :open="open">
      <UiIconButton icon="lucide:ellipsis" :label="label" size="sm" />
    </slot>
  </span>
  <Teleport to="body">
    <Transition name="pop">
      <div
        v-if="open"
        :id="menuId"
        ref="menu"
        role="menu"
        :aria-label="label"
        class="fixed z-[var(--z-menu)] w-60 rounded-xl bg-surface p-1.5 shadow-lift"
        :style="{ top: `${pos.top}px`, left: `${pos.left}px`, translate: pos.up ? '0 -100%' : undefined, transformOrigin: pos.up ? 'bottom right' : 'top right' }"
        @keydown="onKey"
      >
        <template v-for="(item, i) in items" :key="i">
          <div v-if="item === 'divider'" class="mx-2 my-1 h-px bg-line" role="separator" />
          <button
            v-else
            type="button"
            role="menuitem"
            :disabled="item.disabled"
            :class="[
              'flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] transition-colors focus:outline-none disabled:opacity-40',
              item.danger ? 'text-danger hover:bg-danger-soft focus:bg-danger-soft' : 'text-fg hover:bg-surface-3 focus:bg-surface-3',
            ]"
            @click="select(item)"
          >
            <Icon v-if="item.icon" :name="item.icon" class="size-[18px] shrink-0 opacity-80" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block truncate">{{ item.label }}</span>
              <span v-if="item.description" class="mt-0.5 block text-[11.5px] leading-snug text-faint">{{ item.description }}</span>
            </span>
            <span v-if="item.hint" class="text-xs text-faint">{{ item.hint }}</span>
          </button>
        </template>
      </div>
    </Transition>
  </Teleport>
</template>
