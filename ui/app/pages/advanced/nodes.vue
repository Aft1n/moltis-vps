<script setup lang="ts">
import { useAdvancedNodes, formatBytes, type NodeInfo, type DoctorTestResult } from '~/api/advanced'
import { errMsg } from '~/api/shared'

const toast = useToast()
const { confirm } = useConfirm()
const {
  nodes, pendingPairs, pairedDevices, pairingEnabled, doctor, doctorError, loading, error,
  refresh, setPairing, approve, reject, revoke, testRoute, pinRoute, clearPin,
} = useAdvancedNodes()

const tab = ref('connected')
const pairingBusy = ref(false)
const test = ref<DoctorTestResult | null>(null)
const testBusy = ref(false)
const pinBusy = ref(false)

const isSsh = (n: NodeInfo) => n.platform === 'ssh' || n.nodeId?.startsWith('ssh:')
const sshTarget = (n: NodeInfo) => n.nodeId?.startsWith('ssh:') ? n.nodeId.slice(4) : (n.displayName ?? '').replace(/^SSH:\s*/i, '')
const label = (n: NodeInfo) => isSsh(n) ? `SSH: ${sshTarget(n) || n.nodeId}` : n.displayName || n.nodeId
const sshNodes = computed(() => nodes.value.filter(isSsh))
const connected = computed(() => nodes.value.filter((n) => !isSsh(n)))
const wsUrl = computed(() => `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`)
const addCommand = computed(() => `moltis node add --host ${wsUrl.value}`)
const enableCommand = computed(() => `moltis node pairing enable --host ${location.origin}`)
const route = computed(() => doctor.value?.active_route)

const memPct = (t?: { memTotal?: number; memAvailable?: number }) =>
  t?.memTotal && t.memAvailable != null ? Math.min(100, ((t.memTotal - t.memAvailable) / t.memTotal) * 100) : null
const cpuPct = (t?: { cpuUsage?: number }) => t?.cpuUsage != null ? Math.min(100, t.cpuUsage) : null
const barTone = (pct: number | null) => pct == null ? 'success' : pct > 80 ? 'danger' : pct > 60 ? 'warning' : 'success'
const upTime = (s?: number) => {
  if (s == null) return ''
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600)
  return d ? `up ${d}d ${h}h` : `up ${h}h`
}

async function copy(text: string, label: string) {
  try { await navigator.clipboard.writeText(text); toast.success(`${label} copied`) } catch { toast.error('Clipboard unavailable') }
}
async function togglePairing() {
  pairingBusy.value = true
  try {
    await setPairing(!pairingEnabled.value)
    toast.success(pairingEnabled.value ? 'Pairing enabled' : 'Pairing disabled')
  } catch (e) {
    toast.error("Couldn't update pairing", errMsg(e))
  } finally {
    pairingBusy.value = false
  }
}
async function doApprove(id: string) {
  try { await approve(id); toast.success('Pairing approved') } catch (e) { toast.error("Couldn't approve", errMsg(e)) }
}
async function doReject(id: string) {
  try { await reject(id); toast.success('Pairing rejected') } catch (e) { toast.error("Couldn't reject", errMsg(e)) }
}
async function doRevoke(deviceId: string) {
  if (!(await confirm({ title: 'Revoke this device?', text: 'Its token is invalidated and it must pair again.', confirmLabel: 'Revoke', danger: true }))) return
  try { await revoke(deviceId); toast.success('Device revoked') } catch (e) { toast.error("Couldn't revoke", errMsg(e)) }
}
async function runTest() {
  testBusy.value = true
  try {
    test.value = await testRoute()
    toast.success(test.value.reachable ? 'Active route is reachable' : test.value.failure_hint || 'Route check failed')
  } catch (e) {
    toast.error("Couldn't test route", errMsg(e))
  } finally {
    testBusy.value = false
  }
}
async function pin() {
  pinBusy.value = true
  try {
    await pinRoute()
    toast.success('Host key pinned')
  } catch (e) {
    toast.error("Couldn't pin host key", errMsg(e))
  } finally {
    pinBusy.value = false
  }
}
async function unpin() {
  pinBusy.value = true
  try {
    await clearPin()
    toast.success('Host key pin cleared')
  } catch (e) {
    toast.error("Couldn't clear pin", errMsg(e))
  } finally {
    pinBusy.value = false
  }
}
const checkTone = (level: string) => level === 'error' ? 'danger' : level === 'warn' ? 'warning' : 'success'
</script>

<template>
  <UiPage title="Nodes" subtitle="Remote machines that run commands for your assistant." icon="lucide:network" back="/advanced" wide>
    <template #actions>
      <UiButton icon="lucide:refresh-cw" :loading="loading" @click="refresh()">Refresh</UiButton>
    </template>
    <template #tabs>
      <UiTabs v-model="tab" :tabs="[
        { value: 'connected', label: 'Connected', count: nodes.length },
        { value: 'paired', label: 'Paired', count: pairedDevices.length },
        { value: 'pending', label: 'Pending', count: pendingPairs.length },
      ]" />
    </template>

    <UiEmpty v-if="error" icon="lucide:cloud-off" title="Couldn't load nodes" :text="error">
      <template #action><UiButton icon="lucide:rotate-ccw" @click="refresh()">Try again</UiButton></template>
    </UiEmpty>
    <UiCard v-else class="flex flex-col gap-3">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="text-sm font-semibold text-fg">Remote exec status</h3>
          <p class="mt-1 text-xs text-muted">
            Commands run through <strong class="text-fg">{{ doctor?.exec_host || 'local' }}</strong>
            <template v-if="route?.label"> using <code class="font-mono">{{ route.label }}</code></template>.
            <template v-if="route"> {{ route.host_pinned ? 'Host key is pinned.' : 'Using the global known_hosts policy.' }}</template>
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UiButton size="sm" icon="lucide:activity" :loading="testBusy" @click="runTest">Test route</UiButton>
          <UiButton v-if="route?.target_id" size="sm" icon="lucide:lock" :loading="pinBusy" @click="pin">{{ route.host_pinned ? 'Refresh pin' : 'Pin route' }}</UiButton>
          <UiButton v-if="route?.host_pinned && route?.target_id" size="sm" variant="ghost" icon="lucide:lock-open" :loading="pinBusy" @click="unpin">Clear pin</UiButton>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div class="rounded-xl border border-line bg-surface-2/60 px-3 py-2">
          <div class="text-[10px] tracking-wide text-faint uppercase">Backend</div>
          <div class="mt-1 text-sm font-medium text-fg">{{ doctor?.exec_host || 'local' }}</div>
        </div>
        <div class="rounded-xl border border-line bg-surface-2/60 px-3 py-2">
          <div class="text-[10px] tracking-wide text-faint uppercase">Paired nodes</div>
          <div class="mt-1 text-sm font-medium text-fg">{{ doctor?.paired_node_count ?? 0 }}</div>
        </div>
        <div class="rounded-xl border border-line bg-surface-2/60 px-3 py-2">
          <div class="text-[10px] tracking-wide text-faint uppercase">Targets</div>
          <div class="mt-1 text-sm font-medium text-fg">{{ doctor?.managed_target_count ?? 0 }}<span v-if="doctor?.pinned_target_count" class="text-xs text-muted"> ({{ doctor.pinned_target_count }} pinned)</span></div>
        </div>
        <div class="rounded-xl border border-line bg-surface-2/60 px-3 py-2">
          <div class="text-[10px] tracking-wide text-faint uppercase">Keys</div>
          <div class="mt-1 text-sm font-medium text-fg">{{ doctor?.managed_key_count ?? 0 }}<span v-if="doctor?.encrypted_key_count" class="text-xs text-muted"> ({{ doctor.encrypted_key_count }} encrypted)</span></div>
        </div>
      </div>
      <div v-if="doctorError" class="text-xs text-danger">{{ doctorError }}</div>
      <div v-if="test" class="rounded-xl border border-line bg-surface-2/60 px-3 py-2 text-xs">
        <div class="font-medium text-fg">{{ test.route_label || 'Active SSH route' }}</div>
        <div :class="['mt-1', test.reachable ? 'text-success' : 'text-danger']">{{ test.reachable ? 'Reachable' : 'Unreachable' }}<template v-if="test.exit_code != null"> (exit {{ test.exit_code }})</template></div>
        <div v-if="test.failure_hint" class="mt-1 text-faint">Hint: {{ test.failure_hint }}</div>
        <pre v-if="test.stderr" class="mt-2 max-h-40 overflow-auto break-all whitespace-pre-wrap font-mono text-[11px] text-faint">{{ test.stderr }}</pre>
      </div>
      <div v-if="doctor?.checks?.length" class="flex flex-col gap-2">
        <div v-for="c in doctor.checks" :key="c.title" class="rounded-xl border border-line bg-surface-2/60 px-3 py-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm text-fg">{{ c.title }}</span>
            <UiBadge :tone="checkTone(c.level)">{{ c.level }}</UiBadge>
          </div>
          <div class="mt-1 text-xs text-muted">{{ c.message }}</div>
          <div v-if="c.hint" class="mt-1 text-xs text-faint">Hint: {{ c.hint }}</div>
        </div>
      </div>
    </UiCard>

    <template v-if="tab === 'connected'">
      <UiCard class="flex flex-col gap-3">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 class="text-sm font-semibold text-fg">Connect a remote node</h3>
            <p class="mt-1 text-xs text-muted">
              Pairing is
              <span :class="pairingEnabled ? 'text-success' : 'text-warning'">{{ pairingEnabled ? 'enabled' : 'disabled' }}</span>.
              Turn it on only while adding a machine.
            </p>
          </div>
          <UiButton size="sm" :variant="pairingEnabled ? 'soft' : 'solid'" :loading="pairingBusy" @click="togglePairing">
            {{ pairingEnabled ? 'Disable pairing' : 'Enable pairing' }}
          </UiButton>
        </div>
        <div class="flex items-center gap-2 rounded-xl border border-line bg-surface-2/70 px-3 py-2">
          <code class="min-w-0 flex-1 truncate font-mono text-xs text-fg">{{ addCommand }}</code>
          <UiIconButton icon="lucide:copy" label="Copy command" size="sm" @click="copy(addCommand, 'Command')" />
        </div>
        <div v-if="!pairingEnabled" class="flex items-center gap-2 rounded-xl border border-line bg-surface-2/70 px-3 py-2">
          <code class="min-w-0 flex-1 truncate font-mono text-xs text-fg">{{ enableCommand }}</code>
          <UiIconButton icon="lucide:copy" label="Copy enable command" size="sm" @click="copy(enableCommand, 'Command')" />
        </div>
        <p class="text-xs text-faint">
          Run it on the remote machine, then approve its fingerprint in the
          <button type="button" class="text-accent hover:underline" @click="tab = 'pending'">Pending</button> tab.
        </p>
      </UiCard>

      <UiSection v-if="sshNodes.length" title="Configured SSH targets">
        <div class="flex flex-col gap-2">
          <UiCard v-for="n in sshNodes" :key="n.nodeId" class="flex items-start gap-3">
            <span class="mt-1 size-2 shrink-0 rounded-pill bg-info" aria-hidden="true" />
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-medium text-fg">{{ label(n) }}</span>
                <UiBadge tone="info">ssh</UiBadge>
                <UiBadge tone="neutral">configured</UiBadge>
              </div>
              <p class="mt-1 break-all font-mono text-xs text-muted">{{ sshTarget(n) }}</p>
              <p class="mt-2 text-xs text-faint">Routes commands through your local OpenSSH config. No telemetry or presence.</p>
            </div>
          </UiCard>
        </div>
      </UiSection>

      <UiSection title="Connected paired nodes" :description="connected.length ? undefined : 'Nothing paired right now.'">
        <div v-if="connected.length" class="flex flex-col gap-2">
          <UiCard v-for="n in connected" :key="n.nodeId" class="flex items-start gap-3">
            <span class="mt-1.5 size-2 shrink-0 rounded-pill bg-success" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-medium text-fg">{{ label(n) }}</span>
                <UiBadge v-if="n.telemetry?.stale" tone="warning">stale</UiBadge>
              </div>
              <p class="mt-0.5 text-xs text-muted">{{ n.platform || 'unknown' }} · v{{ n.version || '?' }}<template v-if="n.remoteIp"> · {{ n.remoteIp }}</template></p>
              <p v-if="n.capabilities?.length" class="mt-1 text-xs text-faint">caps: {{ n.capabilities.join(', ') }}</p>
              <div v-if="n.telemetry" class="mt-2 flex flex-col gap-1.5">
                <div v-if="cpuPct(n.telemetry) != null" class="flex items-center gap-2 text-xs text-muted">
                  <span class="w-8 shrink-0">CPU</span>
                  <UiProgress :value="cpuPct(n.telemetry) ?? 0" :tone="barTone(cpuPct(n.telemetry))" class="flex-1" />
                  <span class="w-10 shrink-0 text-right tabular-nums">{{ Math.round(cpuPct(n.telemetry) ?? 0) }}%</span>
                </div>
                <div v-if="memPct(n.telemetry) != null" class="flex items-center gap-2 text-xs text-muted">
                  <span class="w-8 shrink-0">MEM</span>
                  <UiProgress :value="memPct(n.telemetry) ?? 0" :tone="barTone(memPct(n.telemetry))" class="flex-1" />
                  <span class="w-10 shrink-0 text-right tabular-nums">{{ Math.round(memPct(n.telemetry) ?? 0) }}%</span>
                </div>
                <div class="flex flex-wrap gap-x-3 text-xs text-faint">
                  <span v-if="n.telemetry.cpuCount != null">{{ n.telemetry.cpuCount }} cores</span>
                  <span v-if="n.telemetry.memTotal != null">{{ formatBytes(n.telemetry.memTotal) }} RAM</span>
                  <span v-if="n.telemetry.uptimeSecs != null">{{ upTime(n.telemetry.uptimeSecs) }}</span>
                </div>
              </div>
            </div>
          </UiCard>
        </div>
      </UiSection>
    </template>

    <template v-else-if="tab === 'paired'">
      <UiEmpty v-if="!pairedDevices.length" icon="lucide:smartphone" title="No paired devices" text="Devices show up here after a pairing request is approved." />
      <UiCard v-else :padded="false" class="animate-fade-up divide-y divide-line">
        <div v-for="d in pairedDevices" :key="d.deviceId" class="flex flex-wrap items-center gap-3 px-4 py-3">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-medium text-fg">{{ d.displayName || d.deviceId }}</span>
              <UiBadge :tone="d.publicKey ? 'success' : 'warning'">{{ d.publicKey ? 'key-verified' : 'token' }}</UiBadge>
            </div>
            <p class="mt-0.5 text-xs text-muted">{{ d.platform || 'unknown' }}<template v-if="d.createdAt"> · paired {{ d.createdAt }}</template></p>
            <p v-if="d.fingerprint" class="mt-1 break-all font-mono text-[11px] text-faint">{{ d.fingerprint }}</p>
          </div>
          <UiButton size="sm" variant="danger" icon="lucide:trash-2" @click="doRevoke(d.deviceId)">Revoke</UiButton>
        </div>
      </UiCard>
    </template>

    <template v-else>
      <UiEmpty v-if="!pendingPairs.length" icon="lucide:clock" title="No pending requests" text="When a node asks to pair while pairing is enabled, it lands here.">
        <template #action><UiButton v-if="!pairingEnabled" icon="lucide:play" :loading="pairingBusy" @click="togglePairing">Enable pairing</UiButton></template>
      </UiEmpty>
      <UiCard v-else :padded="false" class="animate-fade-up divide-y divide-line">
        <div v-for="p in pendingPairs" :key="p.id" class="flex flex-wrap items-center gap-3 px-4 py-3">
          <div class="min-w-0 flex-1">
            <div class="text-sm font-medium text-fg">{{ p.displayName || p.deviceId }}</div>
            <p class="mt-0.5 text-xs text-muted">{{ p.platform || 'unknown' }}</p>
            <p v-if="p.fingerprint" class="mt-1 break-all font-mono text-[11px] text-faint">{{ p.fingerprint }}</p>
          </div>
          <div class="flex gap-2">
            <UiButton size="sm" variant="solid" icon="lucide:check" @click="doApprove(p.id)">Approve</UiButton>
            <UiButton size="sm" variant="ghost" icon="lucide:x" @click="doReject(p.id)">Reject</UiButton>
          </div>
        </div>
      </UiCard>
    </template>
  </UiPage>
</template>
