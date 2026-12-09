// Advanced domain: logs, usage metrics, hooks, webhooks, nodes/devices, network audit and sandboxes.
// Sources: docs/moltis-ref/native-src/pages/{LogsPage,MetricsPage,HooksPage,WebhooksPage,NodesPage,NetworkAuditPage,ImagesPage}.tsx
import { computed, reactive, ref, shallowRef } from 'vue'
import { api } from '~/core/api'
import { asArray, errMsg, subscribeExtra, useGon } from './shared'
import { useMoltis } from '~/composables/useMoltis'

// ── Logs ────────────────────────────────────────────────────

export interface LogEntry {
  ts: string
  level: string
  target: string
  message: string
  fields?: Record<string, unknown>
}

export interface LogsStatus { enabled_levels?: Record<string, boolean> }

export const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error'] as const
export type LogLevel = (typeof LOG_LEVELS)[number]

/** A live level passes when its severity is >= the selected minimum level. */
export const levelAtLeast = (level: string, min: string) =>
  !min || LOG_LEVELS.indexOf(level.toLowerCase() as LogLevel) >= LOG_LEVELS.indexOf(min as LogLevel)

function formatLogLine(e: LogEntry): string {
  const time = new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const fields = e.fields && Object.keys(e.fields).length ? ' ' + Object.entries(e.fields).map(([k, v]) => `${k}=${v}`).join(' ') : ''
  return `${time} ${e.level.toUpperCase().padEnd(5)} ${e.target}  ${e.message}${fields}`
}

/** Recent history plus live `logs.entry` entries; renders and filters per call. */
export function useAdvancedLogs() {
  const { rpc, on, onReady } = useMoltis()
  const entries = shallowRef<LogEntry[]>([])
  const status = ref<LogsStatus>({})
  const loading = ref(false)
  const error = ref<string | null>(null)
  const paused = ref(false)
  const filters = reactive({ level: '', target: '', search: '' })

  async function refresh() {
    loading.value = true
    error.value = null
    try {
      const payload = await rpc('logs.list', {
        level: filters.level || undefined,
        target: filters.target.trim() || undefined,
        search: filters.search.trim() || undefined,
        limit: 500,
      })
      entries.value = asArray<LogEntry>(payload, 'entries')
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  function matches(e: LogEntry): boolean {
    if (!levelAtLeast(e.level, filters.level)) return false
    if (filters.target.trim() && !e.target.includes(filters.target.trim())) return false
    const q = filters.search.trim().toLowerCase()
    return !q || e.message.toLowerCase().includes(q) || e.target.toLowerCase().includes(q)
  }

  on('logs.entry', (entry: LogEntry) => {
    if (paused.value || !entry || !matches(entry)) return
    const next = entries.value.concat(entry)
    entries.value = next.length > 2000 ? next.slice(next.length - 2000) : next
  })

  onReady(async () => {
    await refresh()
    try { status.value = await rpc<LogsStatus>('logs.status', {}) } catch { /* level list is cosmetic */ }
  })

  return {
    entries, status, loading, error, paused, filters, refresh,
    clear: () => { entries.value = [] },
    asText: () => entries.value.map(formatLogLine).join('\n'),
  }
}

// ── Network audit ───────────────────────────────────────────

export interface NetworkAuditEntry {
  timestamp: string
  protocol: string
  action: string
  domain: string
  port: number
  method?: string
  url?: string
  bytes_sent: number
  bytes_received: number
  duration_ms: number
  error?: string
}

export const formatBytes = (n: number | null | undefined): string => {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(1)} GB`
}

export function useAdvancedNetworkAudit() {
  const { rpc, on, onReady } = useMoltis()
  const entries = shallowRef<NetworkAuditEntry[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const paused = ref(false)
  const filters = reactive({ domain: '', protocol: '', action: '' })

  async function refresh() {
    loading.value = true
    error.value = null
    try {
      const payload = await rpc('network.audit.list', {
        domain: filters.domain.trim() || undefined,
        protocol: filters.protocol || undefined,
        action: filters.action || undefined,
        limit: 500,
      })
      entries.value = asArray<NetworkAuditEntry>(payload, 'entries')
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  function matches(e: NetworkAuditEntry): boolean {
    if (filters.domain.trim() && !e.domain.toLowerCase().includes(filters.domain.trim().toLowerCase())) return false
    return !(filters.protocol && e.protocol !== filters.protocol) && !(filters.action && e.action !== filters.action)
  }

  on('network.audit.entry', (entry: NetworkAuditEntry) => {
    if (paused.value || !entry || !matches(entry)) return
    const next = entries.value.concat(entry)
    entries.value = next.length > 2000 ? next.slice(next.length - 2000) : next
  })
  onReady(refresh)

  return { entries, loading, error, paused, filters, refresh, clear: () => { entries.value = [] } }
}

// ── Usage metrics (REST `/api/metrics*`, live via `metrics.update`) ──

export interface ProviderStats { completions?: number; input_tokens?: number; output_tokens?: number; errors?: number }
export interface MetricsCategories {
  llm?: {
    completions_total?: number; input_tokens?: number; output_tokens?: number
    cache_read_tokens?: number; cache_write_tokens?: number; errors?: number
    by_provider?: Record<string, ProviderStats>
  }
  http?: { total?: number }
  tools?: { total?: number; errors?: number; active?: number }
  mcp?: { total?: number; errors?: number; active?: number }
  system?: { uptime_seconds?: number; connected_clients?: number; active_sessions?: number }
}
export interface MetricsSnapshot { categories?: MetricsCategories }
export interface HistoryPoint {
  timestamp: number
  llm_input_tokens?: number; llm_output_tokens?: number
  http_requests?: number; llm_completions?: number
  ws_active?: number; active_sessions?: number
  tool_executions?: number; mcp_calls?: number
  process_memory_bytes?: number; local_llama_cpp_bytes?: number
  by_provider?: Record<string, { input_tokens?: number; output_tokens?: number }>
  [k: string]: unknown
}
export interface MetricsInsights {
  days: number; completions: number; input_tokens: number; output_tokens: number; total_tokens: number
  errors: number; tool_executions: number; tool_errors: number
  by_provider: Record<string, { input_tokens: number; output_tokens: number; completions: number }>
  data_points: number; span_hours: number
}

export function useAdvancedMetrics() {
  const { on, onReady } = useMoltis()
  const snapshot = shallowRef<MetricsSnapshot | null>(null)
  const points = shallowRef<HistoryPoint[]>([])
  const insights = shallowRef<MetricsInsights | null>(null)
  const insightsLoading = ref(false)
  const loading = ref(true)
  const error = ref<string | null>(null)
  const live = ref(false)

  async function refresh() {
    loading.value = true
    error.value = null
    try {
      snapshot.value = await api<MetricsSnapshot>(`/api/metrics?_=${Date.now()}`)
    } catch (e) {
      const status = e && typeof e === 'object' && 'status' in e && typeof e.status === 'number' ? e.status : 0
      error.value = status === 503 ? 'Usage metrics are disabled on this server.' : errMsg(e, "Couldn't load usage")
    } finally {
      loading.value = false
    }
    try {
      const data = await api<{ points?: HistoryPoint[] }>(`/api/metrics/history?_=${Date.now()}`)
      points.value = data?.points ?? []
    } catch { /* history is optional */ }
  }

  async function loadInsights(days: number) {
    insightsLoading.value = true
    try {
      insights.value = await api<MetricsInsights>(`/api/metrics/insights?days=${days}`)
    } catch { insights.value = null } finally { insightsLoading.value = false }
  }

  // Fallback freshness: the gateway ticks every second; refetch at most every 15s while visible.
  let lastTick = 0
  on('tick', () => {
    if (document.hidden || error.value || Date.now() - lastTick < 15_000) return
    lastTick = Date.now()
    refresh()
  })
  on('metrics.update', (p: { snapshot?: MetricsSnapshot; point?: HistoryPoint }) => {
    live.value = true
    loading.value = false
    if (p?.snapshot) snapshot.value = p.snapshot
    if (p?.point) {
      const next = points.value.concat(p.point)
      points.value = next.length > 2016 ? next.slice(next.length - 2016) : next
    }
    error.value = null
  })
  onReady(refresh)

  return { snapshot, points, insights, insightsLoading, loading, error, live, refresh, loadInsights }
}

// ── Hooks ───────────────────────────────────────────────────

export interface Hook {
  name: string
  description?: string
  emoji?: string
  enabled: boolean
  eligible: boolean
  source: string
  source_path: string
  events: string[]
  command?: string
  priority: number
  timeout: number
  body: string
  body_html?: string
  call_count: number
  failure_count: number
  avg_latency_ms: number
  missing_os: boolean
  missing_bins: string[]
  missing_env: string[]
}

export function useAdvancedHooks() {
  const { rpc, on, onReady } = useMoltis()
  const hooks = shallowRef<Hook[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function refresh() {
    loading.value = true
    error.value = null
    try {
      const data = await api<{ hooks?: Hook[] }>('/api/hooks')
      hooks.value = data?.hooks ?? []
    } catch {
      try {
        hooks.value = asArray<Hook>(await rpc('hooks.list', {}), 'hooks')
      } catch (e) {
        error.value = errMsg(e)
      }
    } finally {
      loading.value = false
    }
  }

  async function save(name: string, content: string) {
    await rpc('hooks.save', { name, content })
    await refresh()
  }
  async function toggle(hook: Hook) {
    await rpc(hook.enabled ? 'hooks.disable' : 'hooks.enable', { name: hook.name })
    await refresh()
  }
  async function reload() {
    await rpc('hooks.reload', {})
    await refresh()
  }

  on('hooks.status', (p: { hooks?: Hook[] }) => {
    if (p?.hooks) hooks.value = p.hooks
    else refresh()
  })
  onReady(refresh)

  return { hooks, loading, error, refresh, save, toggle, reload }
}

// ── Webhooks ────────────────────────────────────────────────

export interface Webhook {
  id: string
  publicId: string
  name: string
  description?: string
  enabled: boolean
  sourceProfile?: string
  agentId?: string
  model?: string
  authMode?: string
  sessionMode?: string
  systemPromptSuffix?: string
  deliveryCount?: number
}
export interface WebhookProfile { id: string; displayName: string; defaultAuthMode?: string }
export interface WebhookDelivery {
  id: string; status: string; eventType?: string; receivedAt?: string; durationMs?: number; sessionKey?: string
}

export const WEBHOOK_AUTH_MODES = [
  { value: 'none', label: 'None (testing only)' },
  { value: 'static_header', label: 'Static header' },
  { value: 'bearer', label: 'Bearer token' },
  { value: 'github_hmac_sha256', label: 'GitHub HMAC-SHA256' },
  { value: 'gitlab_token', label: 'GitLab token' },
  { value: 'stripe_webhook_signature', label: 'Stripe signature' },
  { value: 'linear_webhook_signature', label: 'Linear signature' },
  { value: 'pagerduty_v2_signature', label: 'PagerDuty v2 signature' },
  { value: 'sentry_webhook_signature', label: 'Sentry signature' },
]
export const WEBHOOK_SESSION_MODES = [
  { value: 'per_delivery', label: 'New session per delivery' },
  { value: 'per_entity', label: 'Group by entity (PR, issue…)' },
  { value: 'named_session', label: 'Named session (accumulative)' },
]

export function useAdvancedWebhooks() {
  const { rpc, onReady } = useMoltis()
  const { gon } = useGon()
  const webhooks = shallowRef<Webhook[]>([])
  const deliveries = shallowRef<WebhookDelivery[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const profiles = computed<WebhookProfile[]>(() => {
    const raw: unknown = gon.value?.webhook_profiles // /api/gon JSON, server-typed
    return Array.isArray(raw) ? raw as WebhookProfile[] : []
  })

  async function refresh() {
    loading.value = true
    error.value = null
    try {
      webhooks.value = asArray<Webhook>(await rpc('webhooks.list', {}), 'webhooks')
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  async function loadDeliveries(webhookId: string) {
    deliveries.value = asArray<WebhookDelivery>(await rpc('webhooks.deliveries', { webhookId, limit: 50, offset: 0 }), 'deliveries')
  }
  async function create(payload: Record<string, unknown>) {
    await rpc('webhooks.create', payload)
    await refresh()
  }
  async function update(id: string, patch: Record<string, unknown>) {
    await rpc('webhooks.update', { id, patch })
    await refresh()
  }
  async function remove(id: string) {
    await rpc('webhooks.delete', { id })
    await refresh()
  }

  onReady(refresh)

  return { webhooks, deliveries, loading, error, profiles, refresh, loadDeliveries, create, update, remove }
}

// ── Nodes, paired devices, SSH doctor ───────────────────────

export interface NodeTelemetry {
  cpuCount?: number; cpuUsage?: number; memTotal?: number; memAvailable?: number
  uptimeSecs?: number; services?: unknown[]; stale?: boolean
}
export interface NodeInfo {
  nodeId: string; displayName?: string; platform?: string; version?: string
  remoteIp?: string; capabilities?: string[]; telemetry?: NodeTelemetry
}
export interface PendingPair { id: string; deviceId: string; displayName?: string; platform?: string; fingerprint?: string }
export interface PairedDevice {
  deviceId: string; displayName?: string; platform?: string
  publicKey?: string; fingerprint?: string; createdAt?: string
}
export interface DoctorCheck { title: string; level: string; message: string; hint?: string }
export interface DoctorSnapshot {
  exec_host?: string
  active_route?: { label?: string; target?: string; target_id?: string; port?: number; host_pinned?: boolean }
  checks?: DoctorCheck[]; paired_node_count?: number; managed_target_count?: number
  pinned_target_count?: number; managed_key_count?: number; encrypted_key_count?: number
}
export interface DoctorTestResult { route_label?: string; reachable: boolean; exit_code?: number; failure_hint?: string; stderr?: string }

export function useAdvancedNodes() {
  const { rpc, on, onReady } = useMoltis()
  const nodes = shallowRef<NodeInfo[]>([])
  const pendingPairs = shallowRef<PendingPair[]>([])
  const pairedDevices = shallowRef<PairedDevice[]>([])
  const pairingEnabled = ref(false)
  const doctor = shallowRef<DoctorSnapshot | null>(null)
  const doctorError = ref('')
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function refreshNodes() {
    try {
      nodes.value = asArray<NodeInfo>(await rpc('node.list', {}))
      error.value = null
    } catch (e) {
      error.value = errMsg(e)
    }
  }
  async function refreshPending() {
    try { pendingPairs.value = asArray<PendingPair>(await rpc('node.pair.list', {})) } catch { /* */ }
  }
  async function refreshPaired() {
    try { pairedDevices.value = asArray<PairedDevice>(await rpc('device.pair.list', {})) } catch { /* */ }
  }
  async function refreshPairing() {
    try { pairingEnabled.value = Boolean((await rpc<{ enabled?: boolean }>('node.pairing.status', {}))?.enabled) } catch { /* */ }
  }
  async function refreshDoctor() {
    doctorError.value = ''
    try { doctor.value = await api<DoctorSnapshot>('/api/ssh/doctor') } catch (e) { doctorError.value = errMsg(e) }
  }
  async function refresh() {
    loading.value = true
    error.value = null
    try {
      await Promise.all([refreshNodes(), refreshPending(), refreshPaired(), refreshPairing(), refreshDoctor()])
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }
  async function setPairing(enabled: boolean) {
    const payload = await rpc<{ enabled?: boolean }>(enabled ? 'node.pairing.enable' : 'node.pairing.disable', {})
    pairingEnabled.value = Boolean(payload?.enabled ?? enabled)
  }
  async function approve(id: string) { await rpc('node.pair.approve', { id }); await refresh() }
  async function reject(id: string) { await rpc('node.pair.reject', { id }); await refresh() }
  async function revoke(deviceId: string) { await rpc('device.token.revoke', { deviceId }); await refresh() }
  async function testRoute() {
    const data = await api<DoctorTestResult>('/api/ssh/doctor/test-active', { method: 'POST' })
    return data
  }
  async function pinRoute() {
    const route = doctor.value?.active_route
    if (!route?.target_id) throw new Error('The active SSH route cannot be managed here')
    const scan = await api<{ known_host: string }>('/api/ssh/host-key/scan', { method: 'POST', body: { target: route.target, port: route.port ?? null } })
    await api(`/api/ssh/targets/${route.target_id}/pin`, { method: 'POST', body: { known_host: scan.known_host } })
    await refreshDoctor()
  }
  async function clearPin() {
    const route = doctor.value?.active_route
    if (!route?.target_id) throw new Error('The active SSH route cannot be managed here')
    await api(`/api/ssh/targets/${route.target_id}/pin`, { method: 'DELETE' })
    await refreshDoctor()
  }

  subscribeExtra(['device.pair.requested'])
  on('presence', refreshNodes)
  on('node.pair.requested', refreshPending)
  on('device.pair.requested', refreshPending)
  on('node.pair.resolved', refresh)
  on('device.pair.resolved', refresh)
  on('node.telemetry', (payload: Record<string, unknown>) => {
    const nodeId = typeof payload?.nodeId === 'string' ? payload.nodeId : ''
    if (!nodeId) return
    const raw = payload.mem
    const memTotal = raw && typeof raw === 'object' && 'total' in raw && typeof raw.total === 'number' ? raw.total : undefined
    const memAvailable = raw && typeof raw === 'object' && 'available' in raw && typeof raw.available === 'number' ? raw.available : undefined
    const num = (v: unknown) => typeof v === 'number' ? v : undefined
    nodes.value = nodes.value.map((n) => n.nodeId !== nodeId ? n : {
      ...n,
      telemetry: {
        memTotal: memTotal ?? n.telemetry?.memTotal,
        memAvailable: memAvailable ?? n.telemetry?.memAvailable,
        cpuCount: num(payload.cpuCount) ?? n.telemetry?.cpuCount,
        cpuUsage: num(payload.cpuUsage) ?? n.telemetry?.cpuUsage,
        uptimeSecs: num(payload.uptime) ?? n.telemetry?.uptimeSecs,
        services: Array.isArray(payload.services) ? payload.services : n.telemetry?.services ?? [],
        stale: false,
      },
    })
  })
  onReady(refresh)

  return {
    nodes, pendingPairs, pairedDevices, pairingEnabled, doctor, doctorError, loading, error,
    refresh, setPairing, approve, reject, revoke, testRoute, pinRoute, clearPin,
  }
}

// ── Sandbox images & containers ─────────────────────────────

export interface CachedImage { tag: string; size: string; created: string; kind: string }
export interface SandboxContainer {
  name: string; state: string; backend: string; image: string; cpus?: number; memory_mb?: number
}
export interface DiskUsage {
  containers_total: number; containers_active: number; containers_size_bytes: number
  containers_reclaimable_bytes: number; images_total: number; images_active: number; images_size_bytes: number
}
export interface SandboxGon {
  backend?: string; os?: string; default_image?: string; shared_home_enabled?: boolean; shared_home_dir?: string
}
export interface AvailableBackend {
  id: string; label: string; kind: string; available: boolean; installHint?: string; installCommand?: string
}

export function useAdvancedSandbox() {
  const { on, onReady } = useMoltis()
  const { gon } = useGon()
  const images = shallowRef<CachedImage[]>([])
  const containers = shallowRef<SandboxContainer[]>([])
  const disk = shallowRef<DiskUsage | null>(null)
  const backends = shallowRef<AvailableBackend[]>([])
  const defaultBackend = ref('auto')
  const loading = ref(false)
  const error = ref<string | null>(null)
  const message = ref('')
  // /api/gon JSON is external but server-typed; keep one named cast rather than member asserts.
  const info = computed<SandboxGon>(() => {
    const raw = gon.value?.sandbox
    return raw && typeof raw === 'object' ? raw as SandboxGon : {}
  })

  async function refresh() {
    loading.value = true
    error.value = null
    try {
      const [img, ctr, du] = await Promise.all([
        api<{ images?: CachedImage[] }>('/api/images/cached'),
        api<{ containers?: SandboxContainer[] }>('/api/sandbox/containers').catch(() => ({ containers: [] })),
        api<{ usage?: DiskUsage | null }>('/api/sandbox/disk-usage').catch(() => ({ usage: null })),
      ])
      images.value = img?.images ?? []
      containers.value = ctr?.containers ?? []
      disk.value = du?.usage ?? null
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  async function refreshBackends() {
    try {
      const data = await api<{ backends?: AvailableBackend[]; default?: string }>('/api/sandbox/available-backends')
      backends.value = data?.backends ?? []
      defaultBackend.value = data?.default ?? 'auto'
    } catch { /* optional */ }
  }

  async function build(name: string, base: string, packages: string[]) {
    const data = await api<{ tag?: string; error?: string }>('/api/images/build', { method: 'POST', body: { name, base, packages } })
    if (data?.error) throw new Error(data.error)
    await refresh()
    return data?.tag ?? ''
  }
  async function removeImage(tag: string) {
    await api(`/api/images/cached/${encodeURIComponent(tag)}`, { method: 'DELETE' })
    await refresh()
  }
  async function prune() {
    await api('/api/images/cached', { method: 'DELETE' })
    await refresh()
  }
  async function stopContainer(name: string) {
    await api(`/api/sandbox/containers/${encodeURIComponent(name)}/stop`, { method: 'POST' })
    await refresh()
  }
  async function removeContainer(name: string) {
    await api(`/api/sandbox/containers/${encodeURIComponent(name)}`, { method: 'DELETE' })
    await refresh()
  }
  async function cleanContainers() {
    await api('/api/sandbox/containers/clean', { method: 'POST' })
    await refresh()
  }
  async function restartDaemon() {
    await api('/api/sandbox/daemon/restart', { method: 'POST' })
    await refresh()
  }
  async function saveDefaultImage(image: string) {
    const data = await api<{ image?: string }>('/api/images/default', { method: 'PUT', body: { image: image.trim() || null } })
    const raw = gon.value?.sandbox
    if (gon.value && raw && typeof raw === 'object') {
      gon.value = { ...gon.value, sandbox: { ...raw, default_image: data?.image ?? '' } }
    }
    return data?.image ?? ''
  }
  async function setDefaultBackend(id: string) {
    await api('/api/sandbox/remote-backends', { method: 'PUT', body: { backend: '_global', config: { backend: id } } })
    defaultBackend.value = id
  }

  const SANDBOX_EVENTS = ['sandbox.prepare', 'sandbox.image.build', 'sandbox.image.provision', 'sandbox.host.provision', 'browser.image.pull']
  let timer: number | undefined
  let clearTimer: number | undefined
  for (const ev of SANDBOX_EVENTS) {
    on(ev, (payload: Record<string, unknown>) => {
      const label = ev === 'browser.image.pull' ? 'Pulling browser image…' : ev === 'sandbox.image.build' ? 'Building image…' : 'Preparing sandbox…'
      message.value = typeof payload?.message === 'string' ? payload.message : label
      clearTimeout(timer)
      clearTimeout(clearTimer)
      timer = window.setTimeout(() => { refresh(); refreshBackends() }, 400)
      clearTimer = window.setTimeout(() => { message.value = '' }, 3000)
    })
  }
  onReady(() => { refresh(); refreshBackends() })

  return {
    images, containers, disk, backends, defaultBackend, loading, error, message, info,
    refresh, refreshBackends, build, removeImage, prune, stopContainer, removeContainer,
    cleanContainers, restartDaemon, saveDefaultImage, setDefaultBackend,
  }
}
