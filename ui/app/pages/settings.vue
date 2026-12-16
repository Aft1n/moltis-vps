<script setup lang="ts">
const route = useRoute()
const motion = useLocalStorage<'full' | 'reduced'>('moltis-motion', 'full')

const sections = [
  { group: 'Assistant', items: [
    { to: '/skills', label: 'Skills', icon: 'lucide:sparkles' },
    { to: '/routines', label: 'Routines', icon: 'lucide:alarm-clock' },
    { to: '/channels', label: 'Channels', icon: 'lucide:messages-square' },
    { to: '/tools', label: 'Tools & MCP', icon: 'lucide:plug-zap' },
    { to: '/settings/browser', label: 'Browser', icon: 'lucide:globe' },
    { to: '/settings/plugins', label: 'Plugins & add-ons', icon: 'lucide:puzzle' },
    { to: '/models', label: 'Models & providers', icon: 'lucide:cpu' },
    { to: '/advanced', label: 'Advanced', icon: 'lucide:wrench' },
  ] },
  { group: 'General', items: [
    { to: '/settings/profile', label: 'Profile', icon: 'lucide:user-round' },
    { to: '/settings/appearance', label: 'Appearance', icon: 'lucide:palette' },
    { to: '/settings/voice', label: 'Voice', icon: 'lucide:mic' },
    { to: '/settings/notifications', label: 'Notifications', icon: 'lucide:bell' },
  ] },
  { group: 'Security', items: [
    { to: '/settings/security', label: 'Authentication', icon: 'lucide:key-round' },
    { to: '/settings/vault', label: 'Encryption', icon: 'lucide:lock' },
    { to: '/settings/ssh', label: 'SSH', icon: 'lucide:terminal' },
    { to: '/settings/remote', label: 'Remote access', icon: 'lucide:globe' },
  ] },
  { group: 'Workspace', items: [
    { to: '/settings/sandbox', label: 'Tools & sandbox', icon: 'lucide:box' },
    { to: '/settings/files', label: 'Files', icon: 'lucide:folder' },
    { to: '/settings/import', label: 'Imports', icon: 'lucide:download' },
    { to: '/settings/data', label: 'Backup & restore', icon: 'lucide:database' },
  ] },
  { group: 'System', items: [
    { to: '/settings/config', label: 'Configuration', icon: 'lucide:file-cog' },
    { to: '/settings/instrumentation', label: 'Instrumentation', icon: 'lucide:activity' },
    { to: '/settings/about', label: 'About', icon: 'lucide:info' },
  ] },
]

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
            <p class="hidden px-3 pb-1.5 text-[12px] font-medium text-faint lg:block">{{ group.group }}</p>
            <div class="contents lg:flex lg:flex-col lg:gap-0.5">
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
