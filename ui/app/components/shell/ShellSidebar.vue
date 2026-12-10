<script setup lang="ts">
import { NAV } from '~/nav'
import { SHORTCUTS, navShortcut, shortcutLabel } from '~/composables/useShortcuts'

const route = useRoute()
const conn = useConnection()
const collapsed = useLocalStorage('moltis-sidebar-collapsed', false)
const manageOpen = useLocalStorage('moltis-sidebar-manage', false)
const onChat = computed(() => route.path === '/' || route.path.startsWith('/c/'))
const main = NAV.filter((n) => n.group === 'main')
const manage = NAV.filter((n) => n.group !== 'main')
const manageActive = computed(() => manage.some((n) => isActive(n.to)))

function isActive(to: string) {
  if (to === '/') return onChat.value
  return route.path === to || route.path.startsWith(`${to}/`)
}
watch(manageActive, (a) => { if (a) manageOpen.value = true }, { immediate: true })

// Resizable split between the nav links and the chat list: drag the grip, double-click to reset.
const aside = useTemplateRef<HTMLElement>('aside')
const navWrap = useTemplateRef<HTMLElement>('navWrap')
const split = useLocalStorage<number | null>('moltis-sidebar-split', null)
const dragging = ref(false)
const navStyle = computed(() => (split.value ? { height: `${split.value}px` } : {}))
const MIN_NAV = 140
function maxNav() {
  const h = aside.value?.offsetHeight ?? 600
  return Math.max(MIN_NAV, h - 220)
}
function setSplit(px: number) {
  split.value = Math.round(Math.min(maxNav(), Math.max(MIN_NAV, px)))
}
function startDrag(e: PointerEvent) {
  if (!navWrap.value) return
  dragging.value = true
  const startY = e.clientY
  const startH = navWrap.value.offsetHeight
  const target = e.currentTarget as HTMLElement
  target.setPointerCapture?.(e.pointerId)
  const move = (ev: PointerEvent) => setSplit(startH + (ev.clientY - startY))
  const up = () => {
    dragging.value = false
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up, { once: true })
}
function nudgeSplit(dy: number) {
  const h = navWrap.value?.offsetHeight ?? 300
  setSplit(h + dy)
}
// ⌘B toggles the sidebar from anywhere (layout broadcasts).
onMounted(() => window.addEventListener('moltis:toggle-sidebar', () => { collapsed.value = !collapsed.value }))
onScopeDispose(() => window.removeEventListener('moltis:toggle-sidebar', () => { collapsed.value = !collapsed.value }))
</script>

<template>
  <aside
    ref="aside"
    :class="[
      'relative z-20 h-full shrink-0 flex-col border-r border-line bg-surface/60 pt-safe transition-[width] duration-500 ease-[var(--ease-spring)]',
      collapsed ? 'w-[76px]' : 'w-[284px]',
    ]"
    aria-label="Main navigation"
  >
    <div :class="['flex h-16 shrink-0 items-center gap-2.5', collapsed ? 'justify-center px-2' : 'px-4']">
      <NuxtLink to="/" class="press flex min-w-0 items-center gap-2.5 rounded-2xl" aria-label="Home">
        <ShellOrb :size="38" />
        <span v-if="!collapsed" class="truncate text-lg font-semibold tracking-tight text-fg">{{ conn.identity.name || 'Moltis' }}</span>
      </NuxtLink>
      <UiIconButton
        v-if="!collapsed"
        icon="lucide:panel-left-close"
        label="Collapse sidebar"
        size="sm"
        class="ml-auto"
        @click="collapsed = true"
      />
    </div>
    <UiIconButton v-if="collapsed" icon="lucide:panel-left-open" label="Expand sidebar" size="sm" class="mx-auto mb-1" @click="collapsed = false" />

    <div :class="['shrink-0 pb-2', collapsed ? 'px-3' : 'px-3']">
      <UiTooltip v-if="collapsed" :text="`New chat · ${shortcutLabel(SHORTCUTS.newChat)}`" side="right">
        <UiIconButton icon="lucide:square-pen" label="New chat" variant="solid" to="/" class="mx-auto" />
      </UiTooltip>
      <UiTooltip v-else :text="`New chat · ${shortcutLabel(SHORTCUTS.newChat)}`" side="bottom">
        <UiButton variant="solid" icon="lucide:square-pen" to="/" block :title="shortcutLabel(SHORTCUTS.newChat)">New chat</UiButton>
      </UiTooltip>
    </div>

    <div ref="navWrap" :style="navStyle" :class="['flex shrink-0 flex-col overflow-hidden', split && 'scroll-y']">
    <nav class="flex flex-col gap-0.5 px-3 pt-1">
      <ShellNavLink v-for="n in main" :key="n.to" :item="n" :active="isActive(n.to)" :collapsed="collapsed" :kbd="navShortcut(n.to) ? shortcutLabel(navShortcut(n.to)!) : null" />
      <button
        v-if="!collapsed"
        type="button"
        :aria-expanded="manageOpen"
        class="press mt-2 flex h-9 items-center gap-2 rounded-xl px-3 text-[12px] font-semibold tracking-[0.06em] text-faint uppercase hover:text-muted"
        @click="manageOpen = !manageOpen"
      >
        Manage
        <Icon name="lucide:chevron-down" :class="['size-3.5 transition-transform duration-300', manageOpen && 'rotate-180']" aria-hidden="true" />
      </button>
      <div v-else class="mx-auto my-2 h-px w-8 bg-line" />
      <div :class="['grid transition-[grid-template-rows] duration-400 ease-[var(--ease-out)]', manageOpen || collapsed ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]']">
        <div class="flex min-h-0 flex-col gap-0.5 overflow-hidden">
          <ShellNavLink v-for="n in manage" :key="n.to" :item="n" :active="isActive(n.to)" :collapsed="collapsed" :kbd="navShortcut(n.to) ? shortcutLabel(navShortcut(n.to)!) : null" />
        </div>
      </div>
    </nav>
    </div>

    <!-- Drag to resize the nav/chat split; double-click resets, arrow keys nudge. -->
    <div
      v-if="onChat && !collapsed"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize chat list"
      :aria-valuemin="MIN_NAV"
      :aria-valuemax="maxNav()"
      :aria-valuenow="navWrap?.offsetHeight ?? undefined"
      tabindex="0"
      :class="['group relative mx-3 flex h-2 shrink-0 cursor-row-resize items-center justify-center rounded-pill outline-none focus-visible:bg-accent/15', dragging && 'bg-accent/15']"
      @pointerdown.prevent="startDrag"
      @dblclick="split = null"
      @keydown.up.prevent="nudgeSplit(-24)"
      @keydown.down.prevent="nudgeSplit(24)"
    >
      <span :class="['h-px w-full rounded-pill bg-line transition-colors group-hover:bg-accent/70', dragging && 'bg-accent']" />
    <span :class="['absolute -bottom-1.5 h-1 w-24 rounded-pill bg-accent/40 opacity-0 transition-opacity', dragging && 'opacity-100']" />
    </div>

    <div v-if="onChat && !collapsed" class="flex min-h-0 flex-1 flex-col pt-1">
      <ChatSessionList class="min-h-0 flex-1" />
    </div>
    <div v-else class="flex-1" />

    <div :class="['shrink-0 border-t border-line pb-safe', collapsed ? 'flex justify-center p-2' : 'p-2']">
      <ShellUserMenu :compact="collapsed" />
    </div>
  </aside>
</template>
