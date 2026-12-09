// Tools domain: MCP servers (channels of external capability) + connectors (Gmail, CalDAV, email, channel history).
// Server RPCs: mcp.list/add/update/remove/enable/disable/restart/reauth/tools/config.get/config.update,
// connectors.available/accounts.*/channel_sources.list/datasets.*/runs.list/items.query. Live: `mcp.status`.
import { ref } from 'vue'
import { createSharedComposable, errMsg } from './shared'
import { useMoltis } from '~/composables/useMoltis'

export interface McpTool { name: string; description?: string }

export interface McpServer {
  name: string
  display_name?: string
  state?: string
  enabled?: boolean
  transport?: string
  command?: string
  args?: string[]
  env_names?: string[]
  envNames?: string[]
  url?: string
  headers?: Record<string, string>
  header_names?: string[]
  headerNames?: string[]
  header_count?: number
  headerCount?: number
  tool_count?: number
  auth_state?: string
  request_timeout_secs?: number | null
  configured_request_timeout_secs?: number
}

export type ConnectorKind = 'caldav' | 'channel_history' | 'gmail' | 'himalaya'
export type HimalayaBackend = 'imap' | 'jmap' | 'gmail' | 'msgraph' | 'maildir' | 'm2dir'
export type ChannelType = 'slack' | 'discord' | 'matrix' | 'msteams'

export interface ConnectorDescriptor { kind: ConnectorKind; displayName: string }

interface ConnectorAccountBase {
  id: string
  name: string
  managed: boolean
  enabled: boolean
  createdAt: string
  updatedAt: string
}
export interface CalDavConnectorAccount extends ConnectorAccountBase {
  kind: 'caldav'
  serverUrl: string
  username: string
  timeoutSeconds: number
  allowInsecureHttp: boolean
  allowPrivateNetwork: boolean
  hasPassword: boolean
}
export interface ChannelHistoryConnectorAccount extends ConnectorAccountBase {
  kind: 'channel_history'
  channelType: ChannelType
  channelAccountId: string
}
export interface GmailConnectorAccount extends ConnectorAccountBase { kind: 'gmail'; credentialSource: 'google_workspace' }
export interface HimalayaConnectorAccount extends ConnectorAccountBase {
  kind: 'himalaya'
  himalayaAccountName: string
  himalayaBackend: HimalayaBackend
  credentialSource: 'himalaya'
}
export type ConnectorAccount =
  | CalDavConnectorAccount | ChannelHistoryConnectorAccount | GmailConnectorAccount | HimalayaConnectorAccount

export interface ConnectorChannelSource { channelType: ChannelType; accountId: string; displayName: string }

export interface ConnectorDataset {
  id: string
  accountId: string
  kind: ConnectorKind
  name: string
  instruction?: string
  scheduleMinutes?: number | null
  projections: { jsonl: boolean; markdown: boolean }
  enabled: boolean
  lastSyncAt?: string
  nextSyncAt?: string
  lastError?: string
  itemCount: number
  projectionPath?: string
  needsSync: boolean
  createdAt: string
  updatedAt: string
  config: Record<string, unknown>
}

export interface ConnectorDatasetDraft {
  name: string
  config: Record<string, unknown>
  scheduleMinutes?: number | null
  projections: { jsonl: boolean; markdown: boolean }
  enabled: boolean
}

export interface ConnectorRun {
  id: string
  datasetId: string
  status: 'running' | 'succeeded' | 'failed'
  startedAt: string
  finishedAt?: string
  upserted: number
  deleted: number
  active: number
  error?: string
}

export interface ConnectorCompileResult { draft: ConnectorDatasetDraft; summary: string; warnings: string[] }

export const CONNECTOR_META: Record<ConnectorKind, { label: string; icon: string; blurb: string }> = {
  caldav: { label: 'Calendar (CalDAV)', icon: 'lucide:calendar', blurb: 'Nextcloud, Fastmail, Home Assistant and other CalDAV servers.' },
  gmail: { label: 'Gmail', icon: 'lucide:mail', blurb: 'Read-only Gmail sync using your existing Google Workspace login.' },
  himalaya: { label: 'Email (Himalaya)', icon: 'lucide:inbox', blurb: 'IMAP/JMAP/Maildir through an existing Himalaya v2 account.' },
  channel_history: { label: 'Channel history', icon: 'lucide:messages-square', blurb: 'Reuse a Slack, Discord, Matrix or Teams account to archive messages.' },
}

const LONG_TIMEOUTS: Record<string, number> = {
  'connectors.accounts.test': 300_000,
  'connectors.datasets.compile': 90_000,
  'connectors.datasets.sync': 300_000,
}

/** `servers` arrives as a bare array from both `mcp.list` and the `mcp.status` event. */
export const useTools = createSharedComposable(() => {
  const { rpc, on, onReady } = useMoltis()

  const servers = ref<McpServer[]>([])
  const mcpLoading = ref(false)
  const mcpError = ref<string | null>(null)
  const requestTimeoutSecs = ref<number | null>(null)

  async function refreshMcp() {
    mcpLoading.value = true
    try {
      const p = await rpc<McpServer[]>('mcp.list', {})
      servers.value = Array.isArray(p) ? p : []
      mcpError.value = null
    } catch (e) {
      mcpError.value = errMsg(e)
    } finally {
      mcpLoading.value = false
    }
  }

  function syncStatus(payload: unknown) {
    if (Array.isArray(payload)) servers.value = payload as McpServer[]
  }
  on('mcp.status', syncStatus)
  onReady(() => { refreshMcp(); refreshMcpConfig() })

  async function refreshMcpConfig() {
    try {
      const p = await rpc<{ request_timeout_secs?: number }>('mcp.config.get', {})
      requestTimeoutSecs.value = p?.request_timeout_secs ?? null
    } catch { /* config is optional */ }
  }

  async function saveMcpTimeout(secs: number) {
    const p = await rpc<{ request_timeout_secs?: number }>('mcp.config.update', { request_timeout_secs: secs })
    requestTimeoutSecs.value = p?.request_timeout_secs ?? secs
  }

  async function mcpAdd(payload: Record<string, unknown>) {
    const p = await rpc<Record<string, unknown>>('mcp.add', payload)
    await refreshMcp()
    return p ?? {}
  }
  async function mcpUpdate(payload: Record<string, unknown>) {
    await rpc('mcp.update', payload)
    await refreshMcp()
  }
  async function mcpEnable(name: string) {
    const p = await rpc<Record<string, unknown>>('mcp.enable', { name, redirectUri: `${location.origin}/auth/callback` })
    await refreshMcp()
    return p ?? {}
  }
  async function mcpDisable(name: string) {
    await rpc('mcp.disable', { name })
    await refreshMcp()
  }
  async function mcpRestart(name: string) {
    await rpc('mcp.restart', { name })
    await refreshMcp()
  }
  async function mcpReauth(name: string): Promise<string | null> {
    const p = await rpc<{ authUrl?: string }>('mcp.reauth', { name, redirectUri: `${location.origin}/auth/callback` })
    await refreshMcp()
    return p?.authUrl ?? null
  }
  async function mcpRemove(name: string) {
    await rpc('mcp.remove', { name })
    await refreshMcp()
  }
  async function mcpTools(name: string): Promise<McpTool[]> {
    const p = await rpc<McpTool[]>('mcp.tools', { name })
    return Array.isArray(p) ? p : []
  }

  // ── Connectors ─────────────────────────────────────────────
  const available = ref<ConnectorDescriptor[]>([])
  const accounts = ref<ConnectorAccount[]>([])
  const datasets = ref<ConnectorDataset[]>([])
  const channelSources = ref<ConnectorChannelSource[]>([])
  const connectorsLoading = ref(false)
  const connectorsError = ref<string | null>(null)

  async function refreshConnectors() {
    connectorsLoading.value = true
    try {
      const [av, ac, ds, src] = await Promise.all([
        rpc<{ connectors?: ConnectorDescriptor[] }>('connectors.available', {}),
        rpc<{ accounts?: ConnectorAccount[] }>('connectors.accounts.list', {}),
        rpc<{ datasets?: ConnectorDataset[] }>('connectors.datasets.list', {}),
        rpc<{ sources?: ConnectorChannelSource[] }>('connectors.channel_sources.list', {}),
      ])
      available.value = av?.connectors ?? []
      accounts.value = ac?.accounts ?? []
      datasets.value = ds?.datasets ?? []
      channelSources.value = src?.sources ?? []
      connectorsError.value = null
    } catch (e) {
      connectorsError.value = errMsg(e)
    } finally {
      connectorsLoading.value = false
    }
  }
  onReady(refreshConnectors)

  async function addAccount(payload: Record<string, unknown>) {
    await rpc('connectors.accounts.add', payload)
    await refreshConnectors()
  }
  async function updateAccount(payload: Record<string, unknown>) {
    await rpc('connectors.accounts.update', payload)
    await refreshConnectors()
  }
  async function removeAccount(id: string) {
    await rpc('connectors.accounts.remove', { id })
    await refreshConnectors()
  }
  async function testAccount(id: string): Promise<Record<string, unknown>> {
    return (await rpc<Record<string, unknown>>('connectors.accounts.test', { id }, LONG_TIMEOUTS['connectors.accounts.test'])) ?? {}
  }
  async function compileDataset(opts: { accountId: string; datasetId?: string; instruction: string }) {
    return rpc<ConnectorCompileResult & Record<string, unknown>>(
      'connectors.datasets.compile',
      { accountId: opts.accountId, datasetId: opts.datasetId, instruction: opts.instruction },
      LONG_TIMEOUTS['connectors.datasets.compile'],
    )
  }
  async function addDataset(accountId: string, instruction: string, draft: ConnectorDatasetDraft) {
    await rpc('connectors.datasets.add', { accountId, instruction, ...draft })
    await refreshConnectors()
  }
  async function updateDataset(dataset: ConnectorDataset) {
    await rpc('connectors.datasets.update', {
      id: dataset.id, name: dataset.name, instruction: dataset.instruction ?? '',
      config: dataset.config, scheduleMinutes: dataset.scheduleMinutes ?? null,
      projections: dataset.projections, enabled: dataset.enabled,
    })
    await refreshConnectors()
  }
  async function removeDataset(id: string) {
    await rpc('connectors.datasets.remove', { id })
    await refreshConnectors()
  }
  async function syncDataset(id: string) {
    const run = await rpc<ConnectorRun>('connectors.datasets.sync', { id }, LONG_TIMEOUTS['connectors.datasets.sync'])
    await refreshConnectors()
    return run
  }
  async function listRuns(datasetId: string, limit = 20): Promise<ConnectorRun[]> {
    const p = await rpc<{ runs?: ConnectorRun[] }>('connectors.runs.list', { datasetId, limit })
    return p?.runs ?? []
  }

  return {
    // MCP
    servers, mcpLoading, mcpError, requestTimeoutSecs,
    refreshMcp, refreshMcpConfig, saveMcpTimeout,
    mcpAdd, mcpUpdate, mcpEnable, mcpDisable, mcpRestart, mcpReauth, mcpRemove, mcpTools,
    // Connectors
    available, accounts, datasets, channelSources, connectorsLoading, connectorsError, refreshConnectors,
    addAccount, updateAccount, removeAccount, testAccount,
    compileDataset, addDataset, updateDataset, removeDataset, syncDataset, listRuns,
  }
})
