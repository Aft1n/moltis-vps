<script setup lang="ts">
import { NAV } from '~/nav'
import { useBotFilter } from '~/composables/useBotFilter'
import { useCommandPalette } from '~/composables/useCommandPalette'
import { useNeedsInbox } from '~/composables/useNeedsInbox'
import { SHORTCUTS, shortcutLabel } from '~/composables/useShortcuts'
import ShellBotPicker from '~/components/shell/ShellBotPicker.vue'

const route = useRoute()
const conn = useConnection()
const drawer = ref(false)
const { openPalette } = useCommandPalette()
const { count: needsCount, openInbox } = useNeedsInbox()
const onChat = computed(() => route.path === '/' || route.path.startsWith('/c/'))
const section = computed(() => NAV.find((n) => n.to !== '/' && (route.path === n.to || route.path.startsWith(`${n.to}/`)))?.label)
// The side panel lives in the chat page; it mirrors its open state here and listens for the toggle.
const canvasOpen = useState('moltis-canvas-open', () => false)
const onChatPage = computed(() => route.path.startsWith('/c/'))
const crew = useCrew()
const { botId } = useBotFilter()
const bot = computed(() => crew.byId(botId.value))
const newChatLabel = computed(() => (bot.value ? `New chat with ${bot.value.name}` : 'New chat'))
const newChatTo = computed(() => (bot.value ? `/?agent=${encodeURIComponent(bot.value.id)}` : '/'))
const toggleCanvas = () => window.dispatchEvent(new CustomEvent('moltis:toggle-canvas'))
watch(() => route.fullPath, () => (drawer.value = false))
function searchFromDrawer() {
  drawer.value = false
  openPalette()
}
</script>

<template>
  <header ref="header" class="glass relative z-30 shrink-0 border-x-0 border-t-0 pt-safe">
    <div class="flex h-14 items-center gap-1.5 px-2">
      <UiIconButton v-if="onChat" icon="lucide:menu" label="Your chats" @click="drawer = true" />
      <NuxtLink v-else to="/" class="press grid size-11 place-items-center rounded-pill" aria-label="Home">
        <ShellOrb :size="30" />
      </NuxtLink>
      <div class="flex min-w-0 flex-1 items-center justify-center gap-2">
        <ShellOrb v-if="onChat" :size="26" />
        <span class="truncate text-[17px] font-semibold tracking-tight text-fg">{{ onChat ? conn.identity.name || 'Moltis' : section || 'Moltis' }}</span>
      </div>
      <span class="relative shrink-0">
        <UiIconButton icon="lucide:inbox" :label="needsCount ? `Needs you, ${needsCount} waiting` : 'Needs you'" @click="openInbox" />
        <span
          v-if="needsCount"
          class="pointer-events-none absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-pill bg-accent px-1 text-[10px] leading-none font-bold text-accent-fg tabular-nums"
          aria-hidden="true"
        >{{ needsCount > 9 ? '9+' : needsCount }}</span>
      </span>
      <UiIconButton icon="lucide:search" :label="`Search or run a command · ${shortcutLabel(SHORTCUTS.search)}`" @click="openPalette" />
      <UiIconButton v-if="onChatPage" icon="lucide:panel-right" label="Side panel" aria-controls="canvas-dock" :aria-expanded="canvasOpen" :active="canvasOpen" @click="toggleCanvas" />
      <ShellUserMenu v-else-if="!onChat" compact align="end" />
    </div>
    <UiSheet v-model:open="drawer" side="left" width="22rem">
      <template #header>
        <div class="flex items-center gap-2.5">
          <ShellOrb :size="34" />
          <span class="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight">{{ conn.identity.name || 'Moltis' }}</span>
          <ShellBotPicker />
        </div>
      </template>
      <div class="-mx-3 flex h-full flex-col">
        <div class="flex shrink-0 items-center gap-2 px-3 pb-2">
          <UiButton variant="solid" icon="lucide:square-pen" :to="newChatTo" block class="min-w-0">{{ newChatLabel }}</UiButton>
          <UiIconButton icon="lucide:search" label="Search or run a command" variant="soft" @click="searchFromDrawer" />
        </div>
        <ChatSessionList class="min-h-0 flex-1" @navigate="drawer = false" />
      </div>
      <template #footer>
        <ShellUserMenu class="mr-auto" />
      </template>
    </UiSheet>
  </header>
</template>
