<script setup lang="ts">
import { channelMeta, channelLabel, useChannels, type Channel, type SenderEntry } from '~/api/channels'
import { errMsg, useGon } from '~/api/shared'

useHead({ title: 'Channels' })
const toast = useToast()
const { confirm } = useConfirm()
const { gon } = useGon()
const { channels, loading, error, refresh, remove, retryOwnership, listSenders, approveSender, denySender, lastEvent } = useChannels()

const tab = ref('channels')
const connecting = ref(false)
const editing = ref<Channel | null>(null)
const editOpen = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })

const offered = computed<string[]>(() => {
  const list = gon.value?.channels_offered
  return Array.isArray(list) && list.length ? list as string[] : ['telegram', 'whatsapp', 'discord', 'slack', 'matrix']
})

const senders = ref<SenderEntry[]>([])
const sendersLoading = ref(false)
const sendersError = ref<string | null>(null)
const senderAccount = ref('')
const approving = ref<SenderEntry | null>(null)
const approveOpen = computed({ get: () => !!approving.value, set: (v) => { if (!v) approving.value = null } })
const approveRole = ref<'guest' | 'operator'>('guest')
const approveBusy = ref(false)

const accountOptions = computed(() => channels.value.map((c) => ({ value: `${c.type}::${c.account_id}`, label: c.name || c.account_id, hint: channelLabel(c.type) })))
const selectedChannel = computed(() => channels.value.find((c) => `${c.type}::${c.account_id}` === senderAccount.value) ?? null)
const hasOperators = computed(() => (selectedChannel.value?.config?.operators?.length ?? 0) > 0)

function modeLabel(type: string) {
  const descs = gon.value?.channel_descriptors
  if (!Array.isArray(descs)) return ''
  const d = (descs as Array<{ channel_type?: string; capabilities?: { inbound_mode?: string } }>).find((x) => x.channel_type === type)
  const mode = d?.capabilities?.inbound_mode
  return ({ none: 'Send only', polling: 'Polling', gateway_loop: 'Gateway', socket_mode: 'Socket Mode', webhook: 'Webhook' } as Record<string, string>)[mode ?? ''] ?? ''
}

function sessionLine(c: Channel) {
  if (!c.sessions?.length) return ''
  const active = c.sessions.filter((s) => s.active)
  return active.length ? active.map((s) => `${s.label || s.key} · ${s.messageCount ?? 0} msgs`).join(', ') : 'No active session'
}

function lastSeen(ms?: number) { return ms ? new Date(ms * 1000).toLocaleString() : '—' }

async function loadSenders() {
  const ch = selectedChannel.value
  if (!ch) { senders.value = []; return }
  sendersLoading.value = true
  try {
    senders.value = await listSenders(ch.type, ch.account_id)
    sendersError.value = null
  } catch (e) {
    sendersError.value = errMsg(e)
  } finally {
    sendersLoading.value = false
  }
}

watch([tab, senderAccount], () => {
  if (tab.value !== 'senders') return
  if (!senderAccount.value && channels.value[0]) senderAccount.value = `${channels.value[0].type}::${channels.value[0].account_id}`
  if (senderAccount.value) loadSenders()
})

watch(channels, (list) => {
  if (tab.value === 'senders' && !senderAccount.value && list[0]) senderAccount.value = `${list[0].type}::${list[0].account_id}`
})

watch(lastEvent, (p) => {
  if (!p || tab.value !== 'senders') return
  const ch = selectedChannel.value
  if (!ch || p.account_id !== ch.account_id) return
  if (['inbound_message', 'otp_challenge', 'otp_resolved'].includes(p.kind)) loadSenders()
})

function openApproval(s: SenderEntry) {
  approving.value = s
  approveRole.value = hasOperators.value ? 'guest' : 'operator'
}

async function doApprove() {
  const s = approving.value
  const ch = selectedChannel.value
  if (!s || !ch) return
  approveBusy.value = true
  try {
    await approveSender({ type: ch.type, accountId: ch.account_id, identifier: s.username || s.peer_id, peerId: s.peer_id, role: approveRole.value })
    toast.success(approveRole.value === 'operator' ? 'Approved as operator' : 'Sender approved')
    approving.value = null
    await loadSenders()
  } catch (e) {
    toast.error("Couldn't approve", errMsg(e))
  } finally {
    approveBusy.value = false
  }
}

async function doDeny(s: SenderEntry) {
  const ch = selectedChannel.value
  if (!ch) return
  try {
    await denySender(ch.type, ch.account_id, s.username || s.peer_id)
    await loadSenders()
  } catch (e) {
    toast.error("Couldn't deny", errMsg(e))
  }
}

async function doRemove(c: Channel) {
  if (!await confirm({ title: `Remove ${c.name || c.account_id}?`, text: 'Messages from this account stop reaching your assistant. This cannot be undone.', confirmLabel: 'Remove', danger: true })) return
  try {
    await remove(c.type, c.account_id)
    toast.success('Channel removed')
  } catch (e) {
    toast.error("Couldn't remove", errMsg(e))
  }
}

async function doRetryOwnership(c: Channel) {
  try {
    await retryOwnership(c.type, c.account_id)
    toast.success('Retrying Matrix ownership setup')
  } catch (e) {
    toast.error("Couldn't retry ownership setup", errMsg(e))
  }
}

function approvalUrl(c: Channel) {
  const m = (c.extra?.matrix?.ownership_error ?? '').match(/https?:\/\/\S+/)
  return m ? m[0].replace(/[;),.]+$/, '') : ''
}

function openUrl(url: string) { if (url) window.open(url, '_blank', 'noopener') }

function copy(text: string) {
  navigator.clipboard?.writeText(text).then(() => toast.success('Copied'), () => toast.error("Couldn't copy"))
}

onMounted(() => { if (!channels.value.length) refresh() })
</script>

<template>
  <UiPage title="Channels" subtitle="Where your assistant can be reached — Telegram, Slack, WhatsApp and more." icon="lucide:messages-square">
    <template #actions>
      <UiButton variant="solid" icon="lucide:plus" @click="connecting = true">Connect</UiButton>
    </template>
    <template #tabs>
      <UiTabs v-model="tab" :tabs="[{ value: 'channels', label: 'Channels', count: channels.length }, { value: 'senders', label: 'Requests', icon: 'lucide:user-check' }]" />
    </template>

    <div v-if="loading && !channels.length" class="flex flex-col gap-3">
      <UiSkeleton v-for="i in 3" :key="i" class="h-24" />
    </div>
    <UiEmpty v-else-if="error" icon="lucide:cloud-off" title="Couldn't load channels" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>

    <template v-else-if="tab === 'channels'">
      <UiEmpty v-if="!channels.length" icon="lucide:messages-square" title="No channels yet" text="Connect Telegram, Slack or another messenger so you can talk to your assistant from your phone.">
        <template #action><UiButton variant="solid" icon="lucide:plus" @click="connecting = true">Connect a channel</UiButton></template>
      </UiEmpty>

      <UiSection v-else title="Connected accounts" description="Tap an account to change who it answers and where.">
        <template #actions><UiIconButton icon="lucide:refresh-cw" label="Refresh channels" size="sm" @click="refresh()" /></template>
        <UiCard :padded="false" class="divide-y divide-line">
          <div v-for="c in channels" :key="`${c.type}::${c.account_id}`" class="flex flex-col gap-3 p-4">
            <div class="flex items-start gap-3">
              <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent ring-1 ring-line">
                <Icon :name="channelMeta(c.type).icon" class="size-5" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="truncate text-[15px] font-medium text-fg">{{ c.name || c.account_id || channelLabel(c.type) }}</span>
                  <UiBadge :tone="c.status === 'connected' ? 'success' : 'warning'" dot>{{ c.status || 'unknown' }}</UiBadge>
                  <UiBadge v-if="modeLabel(c.type)" tone="neutral">{{ modeLabel(c.type) }}</UiBadge>
                </div>
                <p v-if="c.details" class="mt-0.5 text-[13px] text-muted">{{ c.details }}</p>
                <p v-if="sessionLine(c)" class="mt-0.5 text-[13px] text-faint">{{ sessionLine(c) }}</p>
                <a v-if="c.type === 'telegram'" :href="`https://t.me/${c.account_id}`" target="_blank" rel="noopener" class="mt-0.5 inline-block text-[13px] text-accent underline">t.me/{{ c.account_id }}</a>
              </div>
              <UiMenu :items="[
                { label: 'Settings', icon: 'lucide:sliders-horizontal', onSelect: () => (editing = c) },
                { label: 'Copy account ID', icon: 'lucide:copy', onSelect: () => copy(c.account_id) },
                'divider',
                { label: 'Remove channel', icon: 'lucide:trash-2', danger: true, onSelect: () => doRemove(c) },
              ]" />
            </div>

            <div v-if="c.extra?.matrix && (c.extra.matrix.ownership_error || c.extra.matrix.pending_verifications?.length)" class="rounded-2xl border border-warning/30 bg-warning-soft px-3.5 py-3 text-[13px] text-fg">
              <p class="font-medium">Matrix needs attention</p>
              <p v-if="c.extra.matrix.ownership_error" class="mt-1 text-muted">{{ c.extra.matrix.ownership_error }}</p>
              <p v-if="c.extra.matrix.pending_verifications?.length" class="mt-1 text-muted">
                Verification pending with {{ c.extra.matrix.pending_verifications.map((v) => v.other_user_id).join(', ') }} — send <code>verify yes</code>, <code>verify no</code>, <code>verify show</code> or <code>verify cancel</code> in that chat.
              </p>
              <div class="mt-2 flex flex-wrap gap-2">
                <UiButton v-if="approvalUrl(c)" size="sm" icon="lucide:external-link" @click="openUrl(approvalUrl(c))">Open approval page</UiButton>
                <UiButton size="sm" icon="lucide:refresh-cw" @click="doRetryOwnership(c)">Retry setup</UiButton>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 pl-[52px]">
              <UiButton size="sm" icon="lucide:sliders-horizontal" @click="editing = c">Settings</UiButton>
              <UiButton v-if="c.sessions?.find((s) => s.active)" size="sm" variant="ghost" icon="lucide:message-circle" :to="`/c/${encodeURIComponent(c.sessions.find((s) => s.active)!.key)}`">Open chat</UiButton>
              <UiButton size="sm" variant="ghost" icon="lucide:user-check" @click="tab = 'senders'; senderAccount = `${c.type}::${c.account_id}`">Requests</UiButton>
            </div>
          </div>
        </UiCard>
      </UiSection>
    </template>

    <template v-else>
      <UiEmpty v-if="!channels.length" icon="lucide:user-check" title="No accounts yet" text="Connect a channel first — then approve the people who message your assistant.">
        <template #action><UiButton variant="solid" icon="lucide:plus" @click="connecting = true">Connect a channel</UiButton></template>
      </UiEmpty>
      <template v-else>
        <UiField label="Account">
          <UiSelect v-model="senderAccount" :options="accountOptions" />
        </UiField>
        <div class="flex items-center justify-between px-1">
          <p class="text-[13px] text-muted">Unknown senders can request access or answer a PIN challenge here.</p>
          <UiIconButton icon="lucide:refresh-cw" label="Refresh requests" size="sm" :loading="sendersLoading" @click="loadSenders()" />
        </div>
        <div v-if="sendersLoading && !senders.length" class="flex flex-col gap-2">
          <UiSkeleton v-for="i in 3" :key="i" class="h-16" />
        </div>
        <UiEmpty v-else-if="sendersError" icon="lucide:cloud-off" title="Couldn't load senders" :text="sendersError">
          <template #action><UiButton icon="lucide:rotate-ccw" @click="loadSenders()">Try again</UiButton></template>
        </UiEmpty>
        <UiEmpty v-else-if="!senders.length" icon="lucide:user-check" title="No requests yet" text="People who message this account will show up here." />
        <UiCard v-else :padded="false" class="divide-y divide-line">
          <div v-for="s in senders" :key="s.peer_id" class="flex flex-wrap items-center gap-3 p-4">
            <UiAvatar :name="s.sender_name || s.peer_id" :size="40" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[15px] font-medium text-fg">{{ s.sender_name || s.peer_id }}</p>
              <p class="truncate text-[13px] text-muted">{{ s.username ? `@${String(s.username).replace(/^@/, '')}` : s.peer_id }}</p>
              <p class="text-[12px] text-faint">{{ s.message_count }} message{{ s.message_count === 1 ? '' : 's' }} · last seen {{ lastSeen(s.last_seen) }}</p>
            </div>
            <button v-if="s.otp_pending" type="button" class="press rounded-pill bg-warning-soft px-3 py-1.5 font-mono text-[13px] text-warning" @click="copy(s.otp_pending.code)">
              PIN {{ s.otp_pending.code }}
            </button>
            <UiBadge v-else :tone="s.allowed ? 'success' : 'neutral'" dot>{{ s.allowed ? 'Allowed' : 'Denied' }}</UiBadge>
            <div class="flex items-center gap-2">
              <UiButton v-if="!s.allowed" size="sm" variant="soft" icon="lucide:check" @click="openApproval(s)">Approve</UiButton>
              <UiButton v-else size="sm" variant="danger" @click="doDeny(s)">Deny</UiButton>
            </div>
          </div>
        </UiCard>
      </template>
    </template>

    <ChannelConnectSheet v-model:open="connecting" :offered="offered" />
    <ChannelEditSheet v-model:open="editOpen" :channel="editing" />

    <UiDialog v-model:open="approveOpen" :title="`Approve ${approving?.sender_name || approving?.peer_id || 'sender'}`" description="Choose what this person may do. Access and host privileges are separate decisions.">
      <div class="flex flex-col gap-3">
        <p class="font-mono text-[13px] text-muted">{{ approving?.username ? `@${String(approving.username).replace(/^@/, '')} · ` : '' }}{{ approving?.peer_id }}</p>
        <UiSegmented v-model="approveRole" :options="[{ value: 'guest', label: 'Guest', icon: 'lucide:user-round' }, { value: 'operator', label: 'Operator', icon: 'lucide:terminal' }]" block />
        <p class="text-[13px] leading-snug text-muted">
          <template v-if="approveRole === 'guest'">Guests can chat with your assistant. No access to this machine.</template>
          <template v-else>Operators can run <code>/sh</code>, read sessions and memory — the same as handing someone your terminal.</template>
        </p>
        <p v-if="!hasOperators" class="rounded-xl bg-warning-soft px-3 py-2 text-[13px] text-fg">This channel has no operators yet, so nobody can run privileged commands. Approve yourself as operator to enable them.</p>
      </div>
      <template #footer>
        <UiButton variant="ghost" @click="approving = null">Cancel</UiButton>
        <UiButton variant="solid" :loading="approveBusy" @click="doApprove">{{ approveRole === 'operator' ? 'Approve as operator' : 'Approve' }}</UiButton>
      </template>
    </UiDialog>
  </UiPage>
</template>
