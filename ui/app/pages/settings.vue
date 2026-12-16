<script setup lang="ts">
const route = useRoute()
const motion = useLocalStorage<'full' | 'reduced'>('moltis-motion', 'full')

interface SettingsGroup {
  group: string
  collapsible?: boolean
  items: { to: string; label: string; icon: string }[]
}

// Five groups, defaults first; Advanced is collapsed until asked for (or when a deep link lands in it).
const sections: SettingsGroup[] = [
  { group: 'Assistant', items: [
    { to: '/models', label: 'Models & providers', icon: 'lucide:cpu' },
    { to: '/skills', label: 'Skills', icon: 'lucide:sparkles' },
    { to: '/routines', label: 'Routines', icon: 'lucide:alarm-clock' },
    { to: '/memory', label: 'Memory', icon: 'lucide:brain' },
  ] },
  { group: 'Personalization', items: [
    { to: '/settings/profile', label: 'Profile', icon: 'lucide:user-round' },
    { to: '/settings/appearance', label: 'Appearance', icon: 'lucide:palette' },
    { to: '/settings/voice', label: 'Voice', icon: 'lucide:mic' },
    { to: '/settings/notifications', label: 'Notifications', icon: 'lucide:bell' },
  ] },
  { group: 'Connected apps', items: [
    { to: '/channels', label: 'Channels', icon: 'lucide:messages-square' },
    { to: '/tools', label: 'Tools & MCP', icon: 'lucide:plug-zap' },
  ] },
  { group: 'Security', items: [
    { to: '/settings/security', label: 'Authentication', icon: 'lucide:key-round' },
    { to: '/settings/vault', label: 'Encryption', icon: 'lucide:lock' },
    { to: '/settings/sandbox', label: 'Tools & sandbox', icon: 'lucide:box' },
    { to: '/settings/data', label: 'Backup & restore', icon: 'lucide:database' },
  ] },
  { group: 'Advanced', collapsible: true, items: [
    { to: '/settings/browser', label: 'Browser', icon: 'lucide:globe' },
    { to: '/settings/plugins', label: 'Plugins & add-ons', icon: 'lucide:puzzle' },
    { to: '/settings/ssh', label: 'SSH', icon: 'lucide:terminal' },
    { to: '/settings/remote', label: 'Remote access', icon: 'lucide:globe' },
    { to: '/settings/config', label: 'Configuration', icon: 'lucide:file-cog' },
    { to: '/settings/instrumentation', label: 'Instrumentation', icon: 'lucide:activity' },
    { to: '/settings/files', label: 'Files', icon: 'lucide:folder' },
    { to: '/settings/import', label: 'Imports', icon: 'lucide:download' },
    { to: '/settings/about', label: 'About', icon: 'lucide:info' },
    { to: '/advanced', label: 'Advanced tools', icon: 'lucide:wrench' },
  ] },
]

const advancedOpen = ref(false)
const advancedPaths = sections.find((s) => s.collapsible)?.items.map((i) => i.to) ?? []
watch(
  () => route.path,
  (path) => {
    if (advancedPaths.some((to) => path === to || path.startsWith(`${to}/`))) advancedOpen.value = true
  },
  { immediate: true },
)

const active = (to: string) => route.path === to || (to !== '/settings/profile' && route.path.startsWith(`${to}/`))

watchEffect(() => {
  if (route.path === '/settings' || route.path === '/settings/') navigateTo('/settings/profile', { replace: true })
})
watchEffect(() => {
  if (import.meta.client) document.documentElement.classList.toggle('reduce-motion', motion.value === 'reduced')
})
useHead({
  style: [{
    key: 'moltis-motion-pref',
    innerHTML: 'html.reduce-motion *, html.reduce-motion *::before, html.reduce-motion *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }',
  }],
})
</script>

<template>
  <UiPage title="Settings" subtitle="Your profile, your machine, your rules." icon="lucide:settings-2" back="/" wide>
    <div class="flex flex-col gap-5 lg:flex-row lg:gap-10">
      <nav class="lg:sticky lg:top-8 lg:w-56 lg:shrink-0 lg:self-start" aria-label="Settings sections">
        <div class="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-col lg:gap-5 lg:overflow-visible lg:px-0">
          <div v-for="group in sections" :key="group.group" class="contents lg:block">
            <button
              v-if="group.collapsible"
              type="button"
              :aria-expanded="advancedOpen"
              aria-controls="settings-group-advanced"
              class="press flex shrink-0 items-center gap-1.5 rounded-pill px-3.5 py-2 text-sm font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg lg:w-full lg:justify-between lg:rounded-xl lg:px-3 lg:py-2 lg:text-[12px] lg:font-medium lg:text-faint"
              @click="advancedOpen = !advancedOpen"
            >
              <span>{{ group.group }}</span>
              <Icon name="lucide:chevron-down" :class="['size-4 shrink-0 transition-transform', advancedOpen && 'rotate-180']" aria-hidden="true" />
            </button>
            <p v-else class="hidden px-3 pb-1.5 text-[12px] font-medium text-faint lg:block">{{ group.group }}</p>
            <div
              :id="group.collapsible ? 'settings-group-advanced' : undefined"
              :class="[group.collapsible && !advancedOpen ? 'hidden' : 'contents lg:flex lg:flex-col lg:gap-0.5']"
            >
              <NuxtLink
                v-for="s in group.items"
                :key="s.to"
                :to="s.to"
                :aria-current="active(s.to) ? 'page' : undefined"
                :class="[
                  'press relative flex shrink-0 items-center gap-2.5 rounded-pill px-3.5 py-2 text-sm font-medium whitespace-nowrap transition-colors lg:rounded-xl lg:py-2.5 lg:pl-4',
                  active(s.to) ? 'bg-surface-2 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
                ]"
              >
                <span v-if="active(s.to)" class="absolute top-1/2 left-0 hidden h-5 w-0.5 -translate-y-1/2 rounded-pill bg-accent lg:block" aria-hidden="true" />
                <Icon :name="s.icon" class="size-4 shrink-0" :class="active(s.to) ? 'text-fg' : ''" aria-hidden="true" />
                {{ s.label }}
              </NuxtLink>
            </div>
          </div>
        </div>
      </nav>

      <div class="min-w-0 flex-1">
        <NuxtPage />
      </div>
    </div>
  </UiPage>
</template>
