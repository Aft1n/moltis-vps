<script setup lang="ts">
import { useSettings } from '~/api/settings'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const push = usePush()
const { pushStatus, pushLoading, refreshPushStatus, testPush, removePushSubscription } = useSettings()

onMounted(() => refreshPushStatus())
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
    toast.success(value ? 'Notifications enabled' : 'Notifications disabled')
  } catch (e) {
    toast.error("Couldn't update notifications", errMsg(e))
  }
}

async function sendTest() {
  testing.value = true
  testMessage.value = null
  try {
    const result = await testPush()
    if (result?.error) testMessage.value = `${result.error}${result.sent ? ` ${result.sent} accepted.` : ''}`
    else testMessage.value = result?.sent ? `Sent to ${result.sent} device${result.sent === 1 ? '' : 's'}.` : 'No devices accepted the notification.'
  } catch (e) { testMessage.value = errMsg(e) } finally { testing.value = false }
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
        </div>
      </UiCard>
    </UiSection>

    <UiSection v-if="supported && pushStatus && (pushStatus.subscription_count || 0) > 0" title="Test delivery" description="Send a notification to every subscribed device.">
      <UiCard>
        <div class="flex flex-wrap items-center gap-3">
          <UiButton icon="lucide:send" :loading="testing" @click="sendTest">Send test notification</UiButton>
          <span v-if="testMessage" class="text-[13px] text-muted">{{ testMessage }}</span>
        </div>
      </UiCard>
    </UiSection>

    <UiSection :title="`Subscribed devices (${pushStatus?.subscription_count || 0})`" description="Notifications skip the device you're actively reading on.">
      <UiCard :padded="false">
        <div v-if="pushLoading && !pushStatus" class="flex flex-col gap-3 p-4"><UiSkeleton class="h-14" /><UiSkeleton class="h-14" /></div>
        <UiEmpty v-else-if="!pushStatus" icon="lucide:bell-off" title="Push isn't configured on the server" text="The server was built without push notifications, or the status endpoint is unavailable." />
        <UiEmpty v-else-if="!pushStatus.subscriptions?.length" icon="lucide:smartphone" title="No devices subscribed" text="Enable notifications on a device to see it here." />
        <div v-else class="divide-y divide-line">
          <UiListItem
            v-for="sub in pushStatus.subscriptions"
            :key="sub.endpoint"
            :title="sub.device || 'Subscribed device'"
            :subtitle="[sub.ip, sub.created_at ? new Date(sub.created_at).toLocaleDateString() : ''].filter(Boolean).join(' · ')"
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
