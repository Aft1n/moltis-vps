<script setup lang="ts">
withDefaults(defineProps<{ compact?: boolean; align?: 'start' | 'end' }>(), { align: 'start' })
const conn = useConnection()
const { mode, cycle } = useTheme()
const install = useInstall()
const userName = computed(() => (conn.identity as { user_name?: string }).user_name || 'You')
const themeLabel = computed(() => ({ system: 'Theme: match system', dark: 'Theme: dark', light: 'Theme: light' }[mode.value]))
const themeIcon = computed(() => ({ system: 'lucide:sun-moon', dark: 'lucide:moon', light: 'lucide:sun' }[mode.value]))

async function logout() {
  await conn.logout()
  await navigateTo('/login')
}

const items = computed(() => [
  { label: themeLabel.value, icon: themeIcon.value, onSelect: cycle },
  ...(install.canInstall.value ? [{ label: 'Install app', icon: 'lucide:download', onSelect: () => install.install() }] : []),
  { label: 'Settings', icon: 'lucide:settings-2', onSelect: () => navigateTo('/settings') },
  { label: 'Take the tour', icon: 'lucide:map', onSelect: () => navigateTo('/welcome') },
  ...(conn.auth?.auth_disabled ? [] : ['divider' as const, { label: 'Sign out', icon: 'lucide:log-out', danger: true, onSelect: logout }]),
])
</script>

<template>
  <UiMenu :items="items" :align="align" label="Account">
    <template #trigger>
      <button
        type="button"
        :class="['press flex min-h-11 items-center gap-2.5 rounded-2xl text-left hover:bg-surface-2', compact ? 'p-1' : 'w-full px-2 py-1.5']"
        aria-label="Account menu"
      >
        <span class="relative">
          <UiAvatar :name="userName" :size="34" />
          <ShellConnectionDot class="absolute -right-0.5 -bottom-0.5" />
        </span>
        <span v-if="!compact" class="min-w-0 flex-1">
          <span class="block truncate text-sm font-medium text-fg">{{ userName }}</span>
          <span class="block truncate text-xs text-faint">{{ conn.serverVersion ? `Moltis ${conn.serverVersion}` : 'Moltis' }}</span>
        </span>
        <Icon v-if="!compact" name="lucide:chevrons-up-down" class="size-4 text-faint" aria-hidden="true" />
      </button>
    </template>
  </UiMenu>
</template>
