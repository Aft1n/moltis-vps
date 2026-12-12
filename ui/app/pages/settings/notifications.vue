<script setup lang="ts">
import { useSettings } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const push = usePush()
const { pushStatus, pushLoading, refreshPushStatus, testPush, removePushSubscription } = useSettings()

onMounted(() => { void refreshPushStatus(); void push.refreshDevice() })
const { on } = useMoltis()
on('push.subscriptions', () => void refreshPushStatus())

const subscribed = computed(() => push.subscribed.value)
const supported = computed(() => push.supported === true)
const permission = computed(() => push.permission.value)
const busy = computed(() => push.busy.value)

const needsInstall = computed(() => import.meta.client && !window.matchMedia('(display-mode: standalone)').matches
  && /Safari/.test(navigator.userAgent) && !/Chrome|CriOS|Edg/.test(navigator.userAgent))

const testMessage = ref<string | null>(null)
const testing = ref(false)

async function toggle(value: boolean) {
  try {
    if (value) await push.enable()
    else await push.disable()
    await refreshPushStatus()
    await push.refreshDevice()
    toast.success(value ? 'Notifications enabled' : 'Notifications disabled')
  } catch {
    // enable() already stored and toasted the exact error; nothing else to say.
    await push.refreshDevice()
  }
}

/** Exact browser-side state — the phone that never registered shows why here. */
const platform = computed(() => {
  if (!import.meta.client) return 'desktop'
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iOS'
  if (/Android/i.test(ua)) return 'Android'
  return 'desktop'
})
const installed = computed(() => import.meta.client
  && (window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true))
const endpointHost = computed(() => {
  const ep = push.endpoint.value
  if (!ep) return ''
  try { return new URL(ep).host } catch { return ep.slice(0, 40) }
})
const pushService = computed(() => {
  const host = endpointHost.value
  if (!host) return ''
  return host.includes('fcm.googleapis') || host.includes('android.googleapis') ? 'FCM'
    : host.includes('push.apple') ? 'Apple' : 'other'
})
const swReady = computed(() => push.registration.value?.ready === true)
const swUrl = computed(() => push.registration.value?.scriptURL ?? '')
type Tone = 'neutral' | 'success' | 'warning' | 'danger'
const deviceRows = computed<{ k: string; v: string; tone: Tone }[]>(() => [
  { k: 'Permission', v: permission.value, tone: permission.value === 'granted' ? 'success' : permission.value === 'denied' ? 'danger' : 'warning' },
  { k: 'Platform', v: platform.value, tone: 'neutral' },
  { k: 'Installed', v: installed.value ? 'yes (standalone)' : 'no (browser tab)', tone: installed.value ? 'success' : 'neutral' },
  { k: 'Service worker', v: swReady.value ? `ready · ${swUrl.value.includes('?v=') ? 'versioned' : 'no ?v='}` : 'not ready', tone: swReady.value ? 'success' : 'warning' },
  { k: 'Push subscription', v: push.endpoint.value ? `${pushService.value} · ${endpointHost.value}` : 'none', tone: push.subscribed.value ? 'success' : 'warning' },
  { k: 'Recovery', v: push.recovered.value ? 'Re-registered this device' : 'none needed', tone: push.recovered.value ? 'success' : 'neutral' },
  { k: 'Last error', v: push.lastError.value || 'none', tone: push.lastError.value ? 'danger' : 'success' },
])

async function sendTest() {
  testing.value = true
  testMessage.value = null
  try {
    const result = await testPush()
    const sent = result?.sent ?? 0
    const targeted = result?.targeted ?? pushStatus.value?.subscription_count ?? 0
    const failed = result?.failed ?? Math.max(0, targeted - sent)
    testMessage.value = result?.error
      ? `${result.error}${sent ? ` (${sent} accepted)` : ''}`
      : `${sent} sent, ${failed} failed of ${targeted} targeted.`
  } catch (e) { testMessage.value = errMsg(e) } finally { testing.value = false }
}

async function refreshAll() {
  await Promise.all([refreshPushStatus(), push.refreshDevice()])
}

async function remove(endpoint: string) {
  if (!await confirm({ title: 'Remove this device?', text: 'It will stop receiving push notifications.', confirmLabel: 'Remove', danger: true })) return
  try { await removePushSubscription(endpoint) } catch (e) { toast.error("Couldn't remove device", errMsg(e)) }
}
</script>

<template>
  <div class="flex animate-fade-up flex-col gap-6">
    <UiSection title="This device" description="Get a notification when a reply finishes, a run needs approval, or something breaks.">
      <UiCard>
        <div v-if="!supported" class="flex items-start gap-3">
          <Icon name="lucide:bell-off" class="mt-0.5 size-5 shrink-0 text-faint" aria-hidden="true" />
          <div>
            <p class="text-sm font-medium text-fg">Push notifications aren't supported here</p>
            <p class="mt-1 text-[13px] leading-relaxed text-muted">Try Safari, Chrome or Firefox on a device that supports web push.</p>
          </div>
        </div>
        <div v-else class="flex flex-col gap-4">
          <UiSwitch
            :model-value="subscribed"
            :disabled="busy || permission === 'denied' || needsInstall"
            label="Push notifications"
            :description="needsInstall ? 'Add Moltis to your Dock to enable notifications.'
              : subscribed ? 'You will receive notifications on this device.'
              : permission === 'denied' ? 'Notifications are blocked in browser settings.'
              : 'Enable to receive notifications on this device.'"
            @update:model-value="toggle"
          />
          <div v-if="permission === 'denied' && !needsInstall" class="rounded-2xl border border-danger/40 bg-danger-soft/20 p-3">
            <p class="text-[13px] leading-relaxed text-muted">Notifications are blocked. Update your browser's site settings to allow them for this origin.</p>
          </div>
          <div v-if="needsInstall" class="rounded-2xl border border-line bg-surface-2 p-3">
            <p class="text-[13px] leading-relaxed text-muted">On Safari, push notifications require an installed app. Use <strong class="text-fg">File → Add to Dock</strong> (or Share → Add to Dock on iOS), then open Moltis from there.</p>
          </div>
          <div v-if="!needsInstall" class="flex flex-wrap items-center gap-3">
            <UiButton icon="lucide:bell-plus" :disabled="subscribed || permission === 'denied' || busy" :loading="busy && !subscribed" @click="toggle(true)">Enable on this device</UiButton>
            <UiButton icon="lucide:send" :loading="testing" @click="sendTest">Send test notification</UiButton>
            <span v-if="testMessage" class="text-[13px] text-muted">{{ testMessage }}</span>
          </div>
        </div>
      </UiCard>
    </UiSection>

    <UiSection title="Device status" description="Live values from this browser — the exact reason a phone did or did not register.">
      <UiCard>
        <div class="flex items-center justify-between gap-3 pb-3">
          <p class="text-[13px] text-muted">Diagnostics</p>
          <UiButton size="sm" variant="soft" icon="lucide:refresh-cw" @click="refreshAll">Refresh</UiButton>
        </div>
        <div class="divide-y divide-line">
          <div v-for="row in deviceRows" :key="row.k" class="flex items-center justify-between gap-3 py-2.5">
            <span class="text-[13px] text-muted">{{ row.k }}</span>
            <span class="flex min-w-0 items-center gap-2">
              <span class="truncate text-[13px] text-fg">{{ row.v }}</span>
              <UiBadge :tone="row.tone" dot>{{ row.tone === 'success' ? 'ok' : row.tone === 'danger' ? 'problem' : 'check' }}</UiBadge>
            </span>
          </div>
        </div>
      </UiCard>
    </UiSection>

    <UiSection title="Server" description="Push status from the gateway — this tells you whether the phone really registered.">
      <UiCard :padded="false">
        <div class="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <span class="flex items-center gap-2 text-[13px] text-muted">
            <UiBadge :tone="pushStatus?.enabled === false ? 'warning' : 'success'" dot>{{ pushStatus?.enabled === false ? 'Disabled' : 'Enabled' }}</UiBadge>
            {{ pushStatus?.subscription_count || 0 }} device{{ (pushStatus?.subscription_count || 0) === 1 ? '' : 's' }}
          </span>
          <UiButton size="sm" variant="soft" icon="lucide:refresh-cw" :loading="pushLoading" @click="refreshPushStatus">Refresh</UiButton>
        </div>
        <div v-if="pushLoading && !pushStatus" class="flex flex-col gap-3 p-4"><UiSkeleton class="h-14" /><UiSkeleton class="h-14" /></div>
        <UiEmpty v-else-if="!pushStatus" icon="lucide:bell-off" title="Push isn't configured on the server" text="The server was built without push notifications, or the status endpoint is unavailable." />
        <UiEmpty v-else-if="!pushStatus.subscriptions?.length" icon="lucide:smartphone" title="No devices subscribed" text="Enable notifications on a device to see it here." />
        <div v-else class="divide-y divide-line">
          <UiListItem
            v-for="sub in pushStatus.subscriptions"
            :key="sub.endpoint"
            :title="sub.device || 'Subscribed device'"
            :subtitle="[sub.ip, sub.created_at ? new Date(sub.created_at).toLocaleString() : ''].filter(Boolean).join(' · ')"
            icon="lucide:smartphone"
          >
            <template #trailing><UiButton size="sm" variant="danger" @click="remove(sub.endpoint)">Remove</UiButton></template>
          </UiListItem>
        </div>
      </UiCard>
    </UiSection>

    <p class="text-[13px] leading-relaxed text-faint">Notifications are grouped per chat, so a busy conversation produces one notification rather than a stack.</p>
  </div>
</template>
