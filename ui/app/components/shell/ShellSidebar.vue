<script setup lang="ts">
import { NAV } from '~/nav'
import { SETTINGS_HUB } from '~/nav'
import { SHORTCUTS, navShortcut, shortcutLabel } from '~/composables/useShortcuts'

const route = useRoute()
const conn = useConnection()
const collapsed = useLocalStorage('moltis-sidebar-collapsed', false)
const onChat = computed(() => route.path === '/' || route.path.startsWith('/c/'))
const main = NAV.filter((n) => !['/memory', '/skills', '/routines', '/projects'].includes(n.to))
const bottom = ['/memory', '/projects', '/routines'].map((p) => NAV.find((n) => n.to === p)!).filter(Boolean)
const memory = NAV.find((n) => n.to === '/memory')!

function isActive(to: string) {
  if (to === '/') return onChat.value
  return route.path === to || route.path.startsWith(`${to}/`)
}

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
  const move = (ev: PointerEvent) => setSplit(startH + (ev.clientY - startY))
  const up = () => {
    dragging.value = false
    window.removeEventListener('pointermove', move)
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

    <div class="shrink-0 px-3 pb-2">
      <UiTooltip v-if="collapsed" :text="`New chat · ${shortcutLabel(SHORTCUTS.newChat)}`" side="right">
        <UiIconButton icon="lucide:square-pen" label="New chat" variant="solid" to="/" class="mx-auto" />
      </UiTooltip>
      <UiTooltip v-else :text="`New chat · ${shortcutLabel(SHORTCUTS.newChat)}`" side="bottom">
        <UiButton variant="solid" icon="lucide:square-pen" to="/" block :title="shortcutLabel(SHORTCUTS.newChat)">New chat</UiButton>
      </UiTooltip>
    </div>

    <div ref="navWrap" :style="navStyle" :class="['flex shrink-0 flex-col overflow-hidden', split && 'scroll-y']">
      <nav class="flex flex-col gap-0.5 px-3 pt-1">
        <ShellNavLink
          v-for="n in main"
          :key="n.to"
          :item="n"
          :active="isActive(n.to)"
          :collapsed="collapsed"
          :kbd="navShortcut(n.to) ? shortcutLabel(navShortcut(n.to)!) : null"
        />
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

    <div class="shrink-0 border-t border-line pt-2">
      <!-- Your stuff: memory, projects, routines as icons; hover reveals the name. -->
      <div :class="['flex items-center gap-1 px-2 pb-1.5', collapsed ? 'flex-col' : 'justify-center']">
        <UiTooltip v-for="n in bottom" :key="n.to" :text="n.label" side="top">
          <UiIconButton
            :icon="n.icon"
            :label="n.label"
            variant="ghost"
            size="sm"
            :to="n.to"
            :class="isActive(n.to) ? 'bg-accent-soft text-accent' : 'text-muted'"
          />
        </UiTooltip>
      </div>
      <div :class="['flex items-center gap-1 border-t border-line/70 pb-safe', collapsed ? 'justify-center p-2' : 'p-2']">
        <ShellUserMenu :compact="collapsed" class="min-w-0 flex-1" />
        <UiTooltip :text="`Settings · ${shortcutLabel(SHORTCUTS.settings)}`" side="top">
          <UiIconButton icon="lucide:settings-2" label="Settings" variant="ghost" size="sm" to="/settings" />
        </UiTooltip>
      </div>
    </div>
  </aside>
</template>
