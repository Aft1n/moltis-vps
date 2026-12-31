<script setup lang="ts">
import { errMsg, useGon } from '~/api/shared'
import { SHORTCUTS, shortcutLabel } from '~/composables/useShortcuts'

const conn = useConnection()
const install = useInstall()
const { gon, refresh } = useGon()
const shortcuts = [
  { label: 'New chat', keys: shortcutLabel(SHORTCUTS.newChat) },
  { label: 'Search chats', keys: shortcutLabel(SHORTCUTS.search) },
  { label: 'Quick ask', keys: shortcutLabel(SHORTCUTS.quickAsk) },
  { label: 'Settings', keys: shortcutLabel(SHORTCUTS.settings) },
  { label: 'Toggle sidebar', keys: shortcutLabel(SHORTCUTS.sidebar) },
  { label: 'Steer the reply', keys: shortcutLabel(SHORTCUTS.composer) },
]
function takeTour() { void navigateTo('/welcome') }
const toast = useToast()
const checking = ref(false)

onMounted(() => refresh())

const version = computed(() => conn.serverVersion || gon.value?.version || '')
const update = computed(() => gon.value?.update ?? null)
const links = [
  { label: 'Documentation', href: 'https://docs.moltis.org', icon: 'lucide:book-open' },
  { label: 'GitHub', href: 'https://github.com/moltis-org/moltis', icon: 'lucide:github' },
  { label: 'Changelog', href: 'https://github.com/moltis-org/moltis/blob/main/CHANGELOG.md', icon: 'lucide:history' },
  { label: 'Releases', href: 'https://github.com/moltis-org/moltis/releases', icon: 'lucide:tag' },
]

async function check() {
  checking.value = true
  try {
    await refresh()
    toast.success(update.value?.available ? `Update available: ${update.value.latest_version}` : 'You are up to date')
  } catch (e) { toast.error("Couldn't check for updates", errMsg(e)) } finally { checking.value = false }
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-8">
    <UiCard>
      <div class="flex flex-wrap items-center gap-4">
        <ShellOrb :size="64" />
        <div class="min-w-0 flex-1">
          <p class="text-lg font-semibold text-fg">Moltis</p>
          <p class="text-[13px] text-muted">Your personal AI assistant · server {{ version || 'unknown' }}</p>
        </div>
        <UiBadge :tone="conn.status === 'connected' ? 'success' : conn.status === 'unauthorized' ? 'danger' : 'warning'" dot>{{ conn.status }}</UiBadge>
      </div>
      <div v-if="update?.available" class="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-accent/40 bg-accent-soft/20 p-3">
        <Icon name="lucide:arrow-up-circle" class="size-5 shrink-0 text-accent" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-fg">Update available</p>
          <p class="text-[13px] text-muted">Version {{ update.latest_version }} is ready.</p>
        </div>
        <a v-if="update.release_url" :href="update.release_url" target="_blank" rel="noopener" class="press inline-flex h-9 items-center rounded-pill bg-accent px-3.5 text-sm font-medium text-accent-fg">Release notes</a>
      </div>
    </UiCard>

    <UiSection title="Updates" description="Checks the release manifest; installing is up to your deployment.">
      <UiCard>
        <div class="flex flex-wrap items-center gap-3">
          <UiButton icon="lucide:refresh-cw" :loading="checking" @click="check">Check for updates</UiButton>
          <span class="text-[13px] text-muted">{{ update?.available ? `Latest: ${update.latest_version}` : 'No newer release detected.' }}</span>
        </div>
      </UiCard>
    </UiSection>

    <UiSection title="Server" description="Runtime details reported by the gateway.">
      <UiCard>
        <div class="grid gap-3 sm:grid-cols-2">
          <UiStat label="Version" :value="version || 'unknown'" />
          <UiStat label="Connection" :value="conn.status" />
          <UiStat label="Platform" :value="String(gon?.deploy_platform || 'local')" />
          <UiStat label="Branch" :value="String(gon?.git_branch || 'release')" />
        </div>
      </UiCard>
    </UiSection>

    <UiSection title="Setup" description="Revisit what your assistant knows about you and your morning briefing.">
      <UiCard>
        <div class="flex flex-wrap items-center gap-3">
          <UiButton icon="lucide:sparkles" to="/welcome">Run setup again</UiButton>
          <span class="text-[13px] text-muted">Nothing changes until you finish; every step can be skipped.</span>
        </div>
      </UiCard>
    </UiSection>

    <UiSection title="Help" description="Take the tour, install the app and see keyboard shortcuts.">
      <UiCard :padded="false">
        <div class="divide-y divide-line">
          <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div class="min-w-0">
              <p class="text-[14px] font-medium text-fg">Take the tour</p>
              <p class="mt-0.5 text-[13px] text-muted">A short walkthrough of what Moltis can do.</p>
            </div>
            <UiButton variant="soft" icon="lucide:map" @click="takeTour">Take the tour</UiButton>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div class="min-w-0">
              <p class="text-[14px] font-medium text-fg">Install app</p>
              <p class="mt-0.5 text-[13px] text-muted">
                <template v-if="install.installed.value">Moltis is installed on this device.</template>
                <template v-else-if="install.isIOS.value">In your browser, use Share → “Add to Home Screen”.</template>
                <template v-else-if="install.canInstall.value">Keep Moltis on your home screen, with offline access and notifications.</template>
                <template v-else>Your browser will offer to install Moltis when it is available.</template>
              </p>
            </div>
            <UiButton v-if="install.canInstall.value && !install.isIOS.value" variant="soft" icon="lucide:download" @click="install.install()">Install app</UiButton>
          </div>
          <div class="px-4 py-3">
            <p class="text-[14px] font-medium text-fg">Keyboard shortcuts</p>
            <dl class="mt-2 grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-[auto_1fr]">
              <template v-for="s in shortcuts" :key="s.label">
                <dt class="text-muted">{{ s.label }}</dt>
                <dd class="text-fg tabular-nums sm:text-right"><UiKbd>{{ s.keys }}</UiKbd></dd>
              </template>
            </dl>
          </div>
        </div>
      </UiCard>
    </UiSection>

    <UiSection title="Links" description="Docs, source and release notes.">
      <UiCard :padded="false">
        <div class="divide-y divide-line">
          <UiListItem v-for="link in links" :key="link.href" :title="link.label" :icon="link.icon">
            <template #trailing>
              <a :href="link.href" target="_blank" rel="noopener" class="press inline-flex h-8 items-center gap-1.5 rounded-pill px-3 text-[13px] text-accent hover:bg-accent-soft">
                Open <Icon name="lucide:external-link" class="size-3.5" aria-hidden="true" />
              </a>
            </template>
          </UiListItem>
        </div>
      </UiCard>
    </UiSection>

    <p class="text-center text-xs text-faint">Moltis is open source. Secrets stay on your machine.</p>
  </div>
</template>
