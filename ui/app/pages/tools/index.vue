<script setup lang="ts">
import { CONNECTOR_META, useTools, type ConnectorAccount, type ConnectorDataset, type McpServer, type McpTool } from '~/api/tools'
import { errMsg } from '~/api/shared'

useHead({ title: 'Tools' })
const toast = useToast()
const { confirm } = useConfirm()
const {
  servers, mcpLoading, mcpError, requestTimeoutSecs, refreshMcp, saveMcpTimeout,
  mcpEnable, mcpDisable, mcpRestart, mcpReauth, mcpRemove, mcpTools,
  accounts, datasets, connectorsLoading, connectorsError, refreshConnectors,
  removeAccount, updateAccount, testAccount, removeDataset, syncDataset, listRuns,
} = useTools()

const tab = ref('mcp')
const connectorTab = ref('connections')
const serverSheet = ref(false)
const editingServer = ref<McpServer | null>(null)
const serverSheetOpen = computed({ get: () => serverSheet.value, set: (v) => { serverSheet.value = v; if (!v) editingServer.value = null } })

const accountSheet = ref(false)
const editingAccount = ref<ConnectorAccount | null>(null)
const accountSheetOpen = computed({ get: () => accountSheet.value, set: (v) => { accountSheet.value = v; if (!v) editingAccount.value = null } })
const datasetSheet = ref(false)
const editingDataset = ref<ConnectorDataset | null>(null)
const datasetSheetOpen = computed({ get: () => datasetSheet.value, set: (v) => { datasetSheet.value = v; if (!v) editingDataset.value = null } })

const expanded = ref<Record<string, boolean>>({})
const toolsByServer = ref<Record<string, McpTool[]>>({})
const toolsLoading = ref<Record<string, boolean>>({})
const toolsError = ref<Record<string, string | null>>({})
const busyServer = ref<string | null>(null)
const timeoutDraft = ref('')
const syncing = ref<string | null>(null)
const historyOpen = ref(false)
const historyDataset = ref<ConnectorDataset | null>(null)
const historyRuns = ref<Awaited<ReturnType<typeof listRuns>>>([])
const historyLoading = ref(false)
const historyError = ref<string | null>(null)

watch(requestTimeoutSecs, (v) => { if (v != null && !timeoutDraft.value) timeoutDraft.value = String(v) }, { immediate: true })

const accountName = (id: string) => accounts.value.find((a) => a.id === id)?.name ?? id

function addServer() {
  editingServer.value = null
  serverSheet.value = true
}
function editServer(s: McpServer) {
  editingServer.value = s
  serverSheet.value = true
}

async function toggleTools(s: McpServer) {
  expanded.value[s.name] = !expanded.value[s.name]
  if (!expanded.value[s.name] || toolsByServer.value[s.name] || toolsLoading.value[s.name]) return
  toolsLoading.value[s.name] = true
  try {
    toolsByServer.value[s.name] = await mcpTools(s.name)
    toolsError.value[s.name] = null
  } catch (e) {
    toolsError.value[s.name] = errMsg(e)
  } finally {
    toolsLoading.value[s.name] = false
  }
}

function openAuth(p: Record<string, unknown>) {
  if (p.oauthPending && typeof p.authUrl === 'string') window.open(p.authUrl, '_blank', 'noopener')
}

async function toggleServer(s: McpServer) {
  busyServer.value = s.name
  try {
    if (s.enabled) {
      await mcpDisable(s.name)
      toast.success(`Disabled “${s.display_name || s.name}”`)
    } else {
      const p = await mcpEnable(s.name)
      openAuth(p)
      toast.success(p.oauthPending ? 'Sign in to finish enabling' : `Enabled “${s.display_name || s.name}”`)
    }
  } catch (e) {
    toast.error("Couldn't change server", errMsg(e))
  } finally {
    busyServer.value = null
  }
}

async function restartServer(s: McpServer) {
  busyServer.value = s.name
  try {
    await mcpRestart(s.name)
    toast.success(`Restarted “${s.display_name || s.name}”`)
  } catch (e) {
    toast.error("Couldn't restart", errMsg(e))
  } finally {
    busyServer.value = null
  }
}

async function reauthServer(s: McpServer) {
  busyServer.value = s.name
  try {
    const url = await mcpReauth(s.name)
    if (url) window.open(url, '_blank', 'noopener')
    toast.success('Sign-in started in your browser')
  } catch (e) {
    toast.error("Couldn't start sign-in", errMsg(e))
  } finally {
    busyServer.value = null
  }
}

async function removeServer(s: McpServer) {
  if (!await confirm({ title: `Remove “${s.display_name || s.name}”?`, text: 'Its tools stop being available to your assistant.', confirmLabel: 'Remove', danger: true })) return
  try {
    await mcpRemove(s.name)
    toast.success('Server removed')
  } catch (e) {
    toast.error("Couldn't remove server", errMsg(e))
  }
}

function serverMenu(s: McpServer) {
  const items: Array<{ label: string; icon: string; danger?: boolean; onSelect: () => void } | 'divider'> = [
    { label: 'Edit', icon: 'lucide:pencil', onSelect: () => editServer(s) },
    { label: s.enabled ? 'Disable' : 'Enable', icon: s.enabled ? 'lucide:pause' : 'lucide:play', onSelect: () => toggleServer(s) },
    { label: 'Restart', icon: 'lucide:rotate-cw', onSelect: () => restartServer(s) },
  ]
  if (s.auth_state === 'awaiting_browser' || s.auth_state === 'failed') items.push({ label: 'Sign in again', icon: 'lucide:key-round', onSelect: () => reauthServer(s) })
  items.push('divider', { label: 'Remove', icon: 'lucide:trash-2', danger: true, onSelect: () => removeServer(s) })
  return items
}

async function saveTimeout() {
  const n = Number.parseInt(timeoutDraft.value, 10)
  if (!Number.isFinite(n) || n <= 0) { toast.error('Timeout must be a positive number'); return }
  try {
    await saveMcpTimeout(n)
    toast.success('Saved — restart servers to apply')
  } catch (e) {
    toast.error("Couldn't save timeout", errMsg(e))
  }
}

function addAccount() {
  editingAccount.value = null
  accountSheet.value = true
}
function editAccount(a: ConnectorAccount) {
  editingAccount.value = a
  accountSheet.value = true
}

function accountMenu(a: ConnectorAccount) {
  const items: Array<{ label: string; icon: string; danger?: boolean; onSelect: () => void } | 'divider'> = [
    { label: 'Test connection', icon: 'lucide:plug-zap', onSelect: () => runTest(a) },
    { label: a.enabled ? 'Disable' : 'Enable', icon: a.enabled ? 'lucide:pause' : 'lucide:play', onSelect: () => toggleAccount(a) },
    { label: 'Edit', icon: 'lucide:pencil', onSelect: () => editAccount(a) },
  ]
  if (!a.managed) items.push('divider', { label: 'Remove', icon: 'lucide:trash-2', danger: true, onSelect: () => deleteAccount(a) })
  return items
}

async function toggleAccount(a: ConnectorAccount) {
  try {
    await updateAccount({ id: a.id, name: a.name, enabled: !a.enabled })
  } catch (e) {
    toast.error("Couldn't update connection", errMsg(e))
  }
}

async function runTest(a: ConnectorAccount) {
  try {
    const r = await testAccount(a.id)
    const calendars = r.calendars as Array<unknown> | undefined
    const ready = r.channelReady ?? r.emailReady
    const email = typeof r.emailAddress === 'string' ? ` for ${r.emailAddress}` : ''
    toast.success(calendars ? `Found ${calendars.length} calendar${calendars.length === 1 ? '' : 's'}` : ready ? `Connection works${email}` : 'Connection works')
  } catch (e) {
    toast.error('Connection test failed', errMsg(e))
  }
}

async function deleteAccount(a: ConnectorAccount) {
  if (!await confirm({ title: `Remove “${a.name}”?`, text: 'Future syncs stop. Datasets already created from it are kept.', confirmLabel: 'Remove', danger: true })) return
  try {
    await removeAccount(a.id)
    toast.success('Connection removed')
  } catch (e) {
    toast.error("Couldn't remove connection", errMsg(e))
  }
}

function newDataset() {
  editingDataset.value = null
  datasetSheet.value = true
}
function editDataset(d: ConnectorDataset) {
  editingDataset.value = d
  datasetSheet.value = true
}

async function openHistory(d: ConnectorDataset) {
  historyDataset.value = d
  historyRuns.value = []
  historyError.value = null
  historyOpen.value = true
  historyLoading.value = true
  try {
    historyRuns.value = await listRuns(d.id, 20)
  } catch (e) {
    historyError.value = errMsg(e)
  } finally {
    historyLoading.value = false
  }
}

async function runSync(d: ConnectorDataset) {
  syncing.value = d.id
  try {
    const run = await syncDataset(d.id)
    if (run?.status === 'failed') toast.error('Sync failed', run.error || 'The provider returned an error.')
    else toast.success(`Synced — ${run?.active ?? d.itemCount} items`)
  } catch (e) {
    toast.error("Couldn't sync dataset", errMsg(e))
  } finally {
    syncing.value = null
  }
}

async function deleteDataset(d: ConnectorDataset) {
  if (!await confirm({ title: `Delete “${d.name}”?`, text: 'The local snapshot and its export files are removed for good.', confirmLabel: 'Delete', danger: true })) return
  try {
    await removeDataset(d.id)
    toast.success('Dataset deleted')
  } catch (e) {
    toast.error("Couldn't delete dataset", errMsg(e))
  }
}

function datasetMenu(d: ConnectorDataset) {
  return [
    { label: 'Sync now', icon: 'lucide:refresh-cw', onSelect: () => runSync(d) },
    { label: 'Recent runs', icon: 'lucide:history', onSelect: () => openHistory(d) },
    { label: 'Edit', icon: 'lucide:pencil', onSelect: () => editDataset(d) },
    'divider' as const,
    { label: 'Delete', icon: 'lucide:trash-2', danger: true, onSelect: () => deleteDataset(d) },
  ]
}

function relative(iso?: string) {
  if (!iso) return 'never'
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return iso
  const diff = Date.now() - ms
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`
  return new Date(ms).toLocaleDateString()
}

function kindLabel(k: string) { return CONNECTOR_META[k as keyof typeof CONNECTOR_META]?.label ?? k }

onMounted(() => {
  if (!servers.value.length) refreshMcp()
  if (!accounts.value.length) refreshConnectors()
})
</script>

<template>
  <UiPage title="Tools" subtitle="Give your assistant new abilities through MCP servers and app connectors." icon="lucide:plug-zap">
    <template #tabs>
      <UiTabs v-model="tab" :tabs="[{ value: 'mcp', label: 'MCP servers', icon: 'lucide:blocks', count: servers.length }, { value: 'connectors', label: 'Connectors', icon: 'lucide:cable', count: accounts.length }]" />
    </template>

    <template v-if="tab === 'mcp'">
      <UiSection title="MCP servers" description="Model Context Protocol servers add tools your assistant can call.">
        <template #actions>
          <UiButton size="sm" icon="lucide:plus" @click="addServer">Add server</UiButton>
          <UiIconButton icon="lucide:refresh-cw" label="Refresh servers" size="sm" @click="refreshMcp()" />
        </template>

        <div v-if="mcpLoading && !servers.length" class="flex flex-col gap-3">
          <UiSkeleton v-for="i in 3" :key="i" class="h-20" />
        </div>
        <UiEmpty v-else-if="mcpError" icon="lucide:cloud-off" title="Couldn't load MCP servers" :text="mcpError">
          <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshMcp()">Try again</UiButton></template>
        </UiEmpty>
        <UiEmpty v-else-if="!servers.length" icon="lucide:blocks" title="No MCP servers yet" text="Add a local process or a remote server to extend what your assistant can do.">
          <template #action><UiButton variant="solid" icon="lucide:plus" @click="addServer">Add a server</UiButton></template>
        </UiEmpty>

        <UiCard v-else :padded="false" class="divide-y divide-line">
          <div v-for="s in servers" :key="s.name" class="p-4">
            <div class="flex items-start gap-3">
              <button type="button" class="press mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted ring-1 ring-line" :aria-expanded="!!expanded[s.name]" :aria-label="`Show tools for ${s.display_name || s.name}`" @click="toggleTools(s)">
                <Icon :name="expanded[s.name] ? 'lucide:chevron-down' : 'lucide:chevron-right'" class="size-4" />
              </button>
              <div class="min-w-0 flex-1" @click="toggleTools(s)">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-[15px] font-medium text-fg">{{ s.display_name || s.name }}</span>
                  <UiBadge v-if="s.display_name && s.display_name !== s.name" tone="neutral">{{ s.name }}</UiBadge>
                  <UiBadge :tone="s.state === 'running' ? 'success' : s.state === 'dead' ? 'danger' : s.state === 'connecting' ? 'warning' : 'neutral'" dot>{{ s.state || 'stopped' }}</UiBadge>
                  <UiBadge tone="info">{{ s.transport === 'streamable-http' ? 'HTTP' : s.transport === 'sse' ? 'SSE' : 'Local' }}</UiBadge>
                  <UiBadge v-if="s.auth_state === 'awaiting_browser'" tone="warning" icon="lucide:key-round">OAuth required</UiBadge>
                  <UiBadge v-else-if="s.auth_state === 'failed'" tone="danger" icon="lucide:circle-x">Auth failed</UiBadge>
                </div>
                <p class="mt-0.5 truncate font-mono text-[12px] text-muted">
                  <template v-if="s.transport === 'sse' || s.transport === 'streamable-http'">{{ s.url || '(URL hidden)' }}</template>
                  <template v-else>{{ s.command }} {{ (s.args || []).join(' ') }}</template>
                </p>
                <p class="text-[12px] text-faint">{{ s.tool_count ?? 0 }} tool{{ (s.tool_count ?? 0) === 1 ? '' : 's' }}<template v-if="s.request_timeout_secs"> · {{ s.request_timeout_secs }}s timeout</template></p>
              </div>
              <div class="flex shrink-0 items-center gap-1">
                <UiButton v-if="s.auth_state === 'awaiting_browser' || s.auth_state === 'failed'" size="sm" icon="lucide:key-round" :loading="busyServer === s.name" @click="reauthServer(s)">Sign in</UiButton>
                <UiButton size="sm" variant="ghost" :loading="busyServer === s.name" @click="toggleServer(s)">{{ s.enabled ? 'Disable' : 'Enable' }}</UiButton>
                <UiMenu :items="serverMenu(s)" />
              </div>
            </div>

            <div v-if="expanded[s.name]" class="mt-3 rounded-2xl border border-line bg-surface-2/40 p-3">
              <div class="mb-2 flex flex-wrap gap-3 text-[12px] text-muted">
                <span v-if="s.transport !== 'sse' && s.transport !== 'streamable-http'">Env: {{ (s.env_names || s.envNames || []).join(', ') || 'none' }}</span>
                <span v-else>Headers: {{ (s.header_names || s.headerNames || []).join(', ') || (s.header_count ?? s.headerCount ?? 0) || 'none' }}</span>
              </div>
              <UiSpinner v-if="toolsLoading[s.name]" />
              <p v-else-if="toolsError[s.name]" class="text-[13px] text-danger">{{ toolsError[s.name] }}</p>
              <p v-else-if="toolsByServer[s.name]?.length === 0" class="text-[13px] text-muted">No tools exposed by this server.</p>
              <ul v-else class="flex flex-col divide-y divide-line">
                <li v-for="t in toolsByServer[s.name] || []" :key="t.name" class="flex flex-col gap-0.5 py-2">
                  <span class="font-mono text-[13px] font-medium text-fg">{{ t.name }}</span>
                  <span v-if="t.description" class="text-[12px] leading-snug text-muted">{{ t.description }}</span>
                </li>
              </ul>
            </div>
          </div>
        </UiCard>
      </UiSection>

      <UiSection title="Request timeout" description="How long Moltis waits for an MCP server to answer before giving up.">
        <div class="flex flex-wrap items-end gap-3">
          <UiField label="Seconds">
            <UiInput v-model="timeoutDraft" type="number" min="1" placeholder="30" class="w-32" />
          </UiField>
          <UiButton icon="lucide:save" @click="saveTimeout">Save</UiButton>
        </div>
      </UiSection>

      <p class="text-[13px] leading-snug text-faint">Local stdio servers run with your full system privileges. Remote servers receive your tool inputs — only connect hosts you trust.</p>
    </template>

    <template v-else>
      <UiSection title="Connections" description="Copy bounded snapshots from apps into local datasets. Credentials stay with the original app.">
        <template #actions>
          <UiButton size="sm" icon="lucide:plus" @click="addAccount">Add connection</UiButton>
          <UiIconButton icon="lucide:refresh-cw" label="Refresh connections" size="sm" @click="refreshConnectors()" />
        </template>

        <div v-if="connectorsLoading && !accounts.length" class="flex flex-col gap-3">
          <UiSkeleton v-for="i in 2" :key="i" class="h-20" />
        </div>
        <UiEmpty v-else-if="connectorsError" icon="lucide:cloud-off" title="Couldn't load connectors" :text="connectorsError">
          <template #action><UiButton icon="lucide:rotate-ccw" @click="refreshConnectors()">Try again</UiButton></template>
        </UiEmpty>
        <UiEmpty v-else-if="!accounts.length" icon="lucide:cable" title="No connections yet" text="Connect Gmail, a CalDAV calendar or an existing channel account to give your assistant local, searchable data.">
          <template #action><UiButton variant="solid" icon="lucide:plus" @click="addAccount">Add a connection</UiButton></template>
        </UiEmpty>

        <UiCard v-else :padded="false" class="divide-y divide-line">
          <div v-for="a in accounts" :key="a.id" class="flex flex-wrap items-center gap-3 p-4">
            <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent ring-1 ring-line">
              <Icon :name="CONNECTOR_META[a.kind].icon" class="size-5" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[15px] font-medium text-fg">{{ a.name }}</span>
                <UiBadge tone="neutral">{{ kindLabel(a.kind) }}</UiBadge>
                <UiBadge :tone="a.enabled ? 'success' : 'neutral'" dot>{{ a.enabled ? 'On' : 'Off' }}</UiBadge>
                <UiBadge v-if="a.managed" tone="info" icon="lucide:lock">Managed</UiBadge>
              </div>
              <p v-if="a.kind === 'caldav'" class="mt-0.5 truncate text-[13px] text-muted">{{ a.serverUrl }}</p>
              <p v-else-if="a.kind === 'himalaya'" class="mt-0.5 text-[13px] text-muted">{{ a.himalayaAccountName }} · {{ a.himalayaBackend }}</p>
              <p v-else-if="a.kind === 'channel_history'" class="mt-0.5 text-[13px] text-muted">{{ a.channelType }} · {{ a.channelAccountId }}</p>
            </div>
            <UiMenu :items="accountMenu(a)" />
          </div>
        </UiCard>
      </UiSection>

      <UiSection title="Datasets" description="Searchable local snapshots. Sync now or refresh on a schedule.">
        <template #actions>
          <UiButton size="sm" icon="lucide:plus" :disabled="!accounts.length" @click="newDataset">New dataset</UiButton>
        </template>

        <UiEmpty v-if="!datasets.length" icon="lucide:database" title="No datasets yet" text="Create one from an account above: choose what to sync, preview it, then save.">
          <template #action><UiButton variant="solid" icon="lucide:plus" :disabled="!accounts.length" @click="newDataset">Create a dataset</UiButton></template>
        </UiEmpty>
        <UiCard v-else :padded="false" class="divide-y divide-line">
          <div v-for="d in datasets" :key="d.id" class="flex flex-wrap items-center gap-3 p-4">
            <span class="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent ring-1 ring-line">
              <Icon :name="CONNECTOR_META[d.kind].icon" class="size-5" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-[15px] font-medium text-fg">{{ d.name }}</span>
                <UiBadge :tone="d.lastError ? 'danger' : d.enabled ? 'success' : 'neutral'" dot>{{ d.lastError ? 'Error' : d.enabled ? 'On' : 'Off' }}</UiBadge>
                <UiBadge v-if="d.needsSync" tone="warning">Needs sync</UiBadge>
              </div>
              <p class="mt-0.5 text-[13px] text-muted">{{ accountName(d.accountId) }} · {{ d.itemCount }} item{{ d.itemCount === 1 ? '' : 's' }} · synced {{ relative(d.lastSyncAt) }}<template v-if="d.scheduleMinutes"> · every {{ d.scheduleMinutes }}m</template></p>
              <p v-if="d.lastError" class="mt-0.5 text-[12px] text-danger">{{ d.lastError }}</p>
            </div>
            <UiButton size="sm" icon="lucide:refresh-cw" :loading="syncing === d.id" @click="runSync(d)">Sync</UiButton>
            <UiMenu :items="datasetMenu(d)" />
          </div>
        </UiCard>
      </UiSection>

      <p class="text-[13px] leading-snug text-faint">Connector content is untrusted external data and is stored in plaintext locally. Remove datasets you no longer need.</p>
    </template>

    <McpServerSheet v-model:open="serverSheetOpen" :server="editingServer" />
    <ConnectorAccountSheet v-model:open="accountSheetOpen" :account="editingAccount" />
    <ConnectorDatasetSheet v-model:open="datasetSheetOpen" :dataset="editingDataset" />

    <UiDialog v-model:open="historyOpen" :title="`Runs · ${historyDataset?.name || ''}`" description="Each sync atomically replaces the dataset's snapshot.">
      <div v-if="historyLoading" class="flex flex-col gap-2"><UiSkeleton v-for="i in 3" :key="i" class="h-12" /></div>
      <p v-else-if="historyError" class="text-[13px] text-danger">{{ historyError }}</p>
      <UiEmpty v-else-if="!historyRuns.length" icon="lucide:history" title="No runs yet" text="Sync this dataset to see run history." />
      <UiCard v-else :padded="false" class="divide-y divide-line">
        <div v-for="r in historyRuns" :key="r.id" class="flex items-center justify-between gap-3 px-3 py-2.5">
          <div class="min-w-0">
            <UiBadge :tone="r.status === 'succeeded' ? 'success' : r.status === 'failed' ? 'danger' : 'warning'" dot>{{ r.status }}</UiBadge>
            <p class="mt-1 text-[12px] text-muted">{{ relative(r.startedAt) }} · +{{ r.upserted }} / -{{ r.deleted }} · {{ r.active }} active</p>
            <p v-if="r.error" class="text-[12px] text-danger">{{ r.error }}</p>
          </div>
        </div>
      </UiCard>
      <template #footer><UiButton variant="ghost" @click="historyOpen = false">Close</UiButton></template>
    </UiDialog>
  </UiPage>
</template>
