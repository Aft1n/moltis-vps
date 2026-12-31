<script setup lang="ts">
import { useShortcuts } from '~/composables/useShortcuts'

const route = useRoute()
// Restore and drain the offline outbox for the whole app, not only while a chat page is mounted.
useOutbox()
useApprovalAlerts()
useHandoffAlerts()
useShortcuts({ toggleSidebar: () => window.dispatchEvent(new CustomEvent('moltis:toggle-sidebar')) })
// The conversation view owns the bottom of the screen (composer), so the tab bar steps aside there.
const showTabs = computed(() => !route.path.startsWith('/c/'))
</script>

<template>
  <div class="flex h-dvh overflow-hidden bg-bg pl-safe pr-safe">
    <ShellSidebar class="hidden lg:flex" />
    <div class="relative flex min-w-0 flex-1 flex-col bg-surface">
      <ShellTopBar class="lg:hidden" />
      <ShellConnectionBanner />
      <ShellApprovalBanner />
      <main class="relative min-h-0 flex-1">
        <slot />
      </main>
      <ShellTabBar v-if="showTabs" class="lg:hidden" />
    </div>
    <ShellInstallBanner />
    <ShellCommandPalette />
    <ShellQuickAsk />
  </div>
</template>
