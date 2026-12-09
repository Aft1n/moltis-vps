<script setup lang="ts">
const conn = useConnection()
const online = useOnline()
const show = computed(() => !online.value || conn.status === 'reconnecting' || conn.status === 'unauthorized')
async function signIn() {
  await conn.refreshAuth().catch(() => {})
  await navigateTo('/login')
}
</script>

<template>
  <Transition name="banner">
    <div v-if="show" class="relative z-30 overflow-hidden" role="status" aria-live="polite">
      <div
        :class="[
          'flex items-center justify-center gap-2.5 px-4 py-2 text-[13px] font-medium',
          conn.status === 'unauthorized' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning',
        ]"
      >
        <template v-if="!online">
          <Icon name="lucide:wifi-off" class="size-4" aria-hidden="true" />
          You're offline. Messages will wait until you're back.
        </template>
        <template v-else-if="conn.status === 'unauthorized'">
          <Icon name="lucide:lock-keyhole" class="size-4" aria-hidden="true" />
          Your session ended.
          <button type="button" class="press rounded-pill bg-danger px-3 py-1 text-xs font-semibold text-bg" @click="signIn">Sign in</button>
        </template>
        <template v-else>
          <UiDots label="Reconnecting" />
          Reconnecting to your assistant…
        </template>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.banner-enter-active, .banner-leave-active { transition: grid-template-rows 0.4s var(--ease-out), opacity 0.3s; display: grid; }
.banner-enter-from, .banner-leave-to { grid-template-rows: 0fr; opacity: 0; }
.banner-enter-to, .banner-leave-from { grid-template-rows: 1fr; }
.banner-enter-active > div, .banner-leave-active > div { min-height: 0; }
</style>
