<script setup lang="ts">
import { NAV } from '~/nav'
import { useBotFilter } from '~/composables/useBotFilter'
import { SETTINGS_HUB } from '~/nav'
import { SHORTCUTS, navShortcut, shortcutLabel } from '~/composables/useShortcuts'
import ShellBots from '~/components/shell/ShellBots.vue'
import ShellBotPicker from '~/components/shell/ShellBotPicker.vue'

const route = useRoute()
const conn = useConnection()
const userName = computed(() => (conn.identity as { user_name?: string }).user_name || 'You')
const collapsed = useLocalStorage('moltis-sidebar-collapsed', false)
const onChat = computed(() => route.path === '/' || route.path.startsWith('/c/'))
const bottomItems = ['/agents', '/memory', '/projects', '/routines']
const crew = useCrew()
const { botId } = useBotFilter()
const bot = computed(() => crew.byId(botId.value))
const newChatLabel = computed(() => (bot.value ? `New chat with ${bot.value.name}` : 'New chat'))
const newChatTo = computed(() => (bot.value ? `/?agent=${encodeURIComponent(bot.value.id)}` : '/'))
// The chat search field lives in the list and shows only while searching.
const searching = ref(false)
function openSearch() {
  collapsed.value = false
  searching.value = true
}
// ⌘K on a folded sidebar unfolds it first (the list handles the event itself when it is mounted).
useEventListener(window, 'moltis:focus-search', () => { if (aside.value?.offsetWidth && collapsed.value) openSearch() })
const bottom = bottomItems.map((p) => NAV.find((n) => n.to === p)!).filter(Boolean)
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
      'relative z-20 h-full shrink-0 flex-col bg-bg pt-safe transition-[width] duration-[var(--dur-calm)] ease-[var(--ease-out)]',
      collapsed ? 'w-[76px]' : 'w-[284px]',
    ]"
    aria-label="Main navigation"
  >
    <div :class="['flex h-14 shrink-0 items-center', collapsed ? 'justify-center px-0' : 'gap-2.5 px-4']">
      <UiTooltip text="Home" side="right" :disabled="!collapsed">
        <NuxtLink to="/" class="press flex min-w-0 items-center gap-2.5 rounded-2xl" aria-label="Home">
          <ShellOrb :size="38" />
          <span v-if="!collapsed" class="truncate text-lg font-semibold tracking-tight text-fg">{{ conn.identity.name || 'Moltis' }}</span>
        </NuxtLink>
      </UiTooltip>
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
      <div v-if="!collapsed" class="flex items-center gap-2">
        <UiButton variant="solid" icon="lucide:square-pen" :to="newChatTo" block class="min-w-0" :title="`${newChatLabel} · ${shortcutLabel(SHORTCUTS.newChat)}`">{{ newChatLabel }}</UiButton>
        <UiTooltip :text="`Search chats · ${shortcutLabel(SHORTCUTS.search)}`" side="bottom">
          <UiIconButton icon="lucide:search" label="Search chats" variant="soft" :active="searching" @click="searching = !searching" />
        </UiTooltip>
      </div>
      <div v-else class="flex flex-col items-center gap-2">
        <UiTooltip :text="`${newChatLabel} · ${shortcutLabel(SHORTCUTS.newChat)}`" side="right">
          <UiIconButton icon="lucide:square-pen" :label="newChatLabel" variant="solid" :to="newChatTo" />
        </UiTooltip>
        <ShellBotPicker />
        <UiTooltip :text="`Search chats · ${shortcutLabel(SHORTCUTS.search)}`" side="right">
          <UiIconButton icon="lucide:search" label="Search chats" @click="openSearch" />
        </UiTooltip>
      </div>
    </div>
    <ShellBots v-if="!collapsed" />

    <ChatSessionList v-if="!collapsed" v-model:searching="searching" class="flex min-h-0 flex-1 flex-col px-1 pt-1" />
    <ChatSessionRail v-else @navigate="() => {}" />

    <!-- account: a quiet row above the dock; avatar opens the account menu, name opens Profile -->
    <div :class="['shrink-0 pt-1', collapsed ? 'flex justify-center px-2 pb-1' : 'px-3 pb-1']">
      <ShellUserMenu v-if="collapsed" compact class="mx-auto" />
      <div v-else class="flex items-center gap-1.5 rounded-xl px-1">
        <ShellUserMenu compact />
        <NuxtLink
          to="/settings/profile"
          class="press min-w-0 flex-1 truncate rounded-lg px-1.5 py-2 text-[13px] font-medium text-fg hover:bg-surface-2 focus-visible:bg-surface-2"
        >{{ userName }}</NuxtLink>
      </div>
    </div>
    <!-- dock: the four workspace links plus settings, evenly spaced -->
    <div :class="['flex shrink-0 items-center pb-safe', collapsed ? 'flex-col gap-0.5 px-2 py-1' : 'justify-around gap-0.5 px-2 py-1']">
      <UiTooltip v-for="n in bottom" :key="n.to" :text="n.label" side="right" :disabled="!collapsed">
        <NuxtLink
          :to="n.to"
          :aria-label="n.label"
          :aria-current="isActive(n.to) ? 'page' : undefined"
          :class="[
            'press grid size-11 shrink-0 place-items-center rounded-pill transition-colors',
            isActive(n.to) ? 'bg-surface-2 text-accent' : 'text-muted hover:bg-surface-2 hover:text-fg',
          ]"
        >
          <Icon :name="n.icon" class="size-[18px]" aria-hidden="true" />
        </NuxtLink>
      </UiTooltip>
      <UiTooltip :text="`Settings · ${shortcutLabel(SHORTCUTS.settings)}`" side="top">
        <UiIconButton icon="lucide:settings-2" label="Settings" variant="ghost" size="sm" to="/settings" />
      </UiTooltip>
    </div>
  </aside>
</template>
