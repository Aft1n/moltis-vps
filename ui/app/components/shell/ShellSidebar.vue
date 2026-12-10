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
// ⌘B toggles the sidebar from anywhere (layout broadcasts).
onMounted(() => window.addEventListener('moltis:toggle-sidebar', () => { collapsed.value = !collapsed.value }))
onScopeDispose(() => window.removeEventListener('moltis:toggle-sidebar', () => { collapsed.value = !collapsed.value }))
</script>

<template>
  <aside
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

    <nav class="flex shrink-0 flex-col gap-0.5 px-3 pt-1">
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

    <div v-if="onChat && !collapsed" class="mt-3 flex min-h-0 flex-1 flex-col border-t border-line pt-2">
      <ChatSessionList class="min-h-0 flex-1" />
    </div>
    <div v-else class="flex-1" />

    <div :class="['shrink-0 border-t border-line pb-safe', collapsed ? 'flex justify-center p-2' : 'p-2']">
      <ShellUserMenu :compact="collapsed" />
    </div>
  </aside>
</template>
