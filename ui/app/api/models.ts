// Models & providers: mirror of the native ProvidersPage + providers/* modules, one shared composable.
import { computed, reactive, ref, shallowRef } from 'vue'
import { useMoltis } from '~/composables/useMoltis'
import { asArray, createSharedComposable, errMsg, subscribeExtra, uuid } from './shared'

export const REASONING_SEP = '@reasoning-'
export const REASONING_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type ReasoningEffort = typeof REASONING_EFFORTS[number]

export interface ModelInfo {
  id: string
  provider: string
  displayName: string
  supportsTools?: boolean
  supportsVision?: boolean
  supportsReasoning?: boolean
  preferred?: boolean
  recommended?: boolean
  createdAt?: number | null
  disabled?: boolean
  unsupported?: boolean
  unsupportedReason?: string | null
}

export interface ProviderInfo {
  name: string
  displayName: string
  authType: 'api-key' | 'oauth' | 'local' | string
  configured?: boolean
  keyOptional?: boolean
  requiresModel?: boolean
  isCustom?: boolean
  baseUrl?: string | null
  defaultBaseUrl?: string | null
  model?: string | null
  models?: unknown[]
  uiOrder?: number
}

export interface ProviderGroup {
  provider: string
  displayName: string
  authType: string
  selectedModel: string | null
  models: ModelInfo[]
}

export interface DetectProgress { total: number; checked: number; supported: number; unsupported: number; errors: number }
export interface DetectSummary { total?: number; checked?: number; supported?: number; unsupported?: number; errors?: number; skipped?: boolean }
export interface LocalDownload { progress?: number; downloaded?: number; total?: number; complete?: boolean; error?: string }
export interface LocalBackend { id: string; name: string; description: string; available: boolean; installCommands?: string[] }
export interface SystemInfo {
  totalRamGb: number
  memoryTier: string
  hasGpu: boolean
  isAppleSilicon: boolean
  recommendedBackend: string
  availableBackends: LocalBackend[]
  backendNote?: string
}
export interface LocalModelInfo {
  id: string
  displayName: string
  backend: string
  minRamGb: number
  contextWindow: number
  suggested?: boolean
}
export interface HfSearchResult { id: string; displayName: string; downloads?: number; likes?: number; backend: string }
export interface ModelState { model_id: string; is_loaded: boolean; memory_bytes: number; last_activity: number; idle_timeout_secs: number | null }
export interface ValidatedModel { id: string; displayName: string; provider?: string; supportsTools?: boolean }

export interface OAuthStartResult {
  status: 'already' | 'browser' | 'device' | 'error'
  authUrl?: string
  verificationUrl?: string
  userCode?: string
  error?: string
}

/** `<provider>::<name>[@reasoning-<effort>]`. */
export function parseModelId(id: string) {
  const sep = id.indexOf('::')
  const provider = sep >= 0 ? id.slice(0, sep) : ''
  let name = sep >= 0 ? id.slice(sep + 2) : id
  let effort: string | null = null
  const r = name.lastIndexOf(REASONING_SEP)
  if (r >= 0) {
    effort = name.slice(r + REASONING_SEP.length)
    name = name.slice(0, r)
  }
  return { baseId: provider ? `${provider}::${name}` : name, effort, provider, name }
}

export function withReasoning(baseId: string, effort: ReasoningEffort | string): string {
  return effort ? `${baseId}${REASONING_SEP}${effort}` : baseId
}

export const isReasoningVariant = (id: string) => id.includes(REASONING_SEP)
export const modelLabel = (m: { displayName?: string; id: string }) => m.displayName || m.id

/** OpenAI-compatible providers that accept a custom endpoint. */
export const OPENAI_COMPATIBLE_PROVIDERS = ['openai', 'mistral', 'openrouter', 'cerebras', 'minimax', 'moonshot', 'venice', 'nearai', 'ollama']
const MODEL_SERVICE_NOT_CONFIGURED = 'model service not configured'
const COMPLETION_SUFFIXES = ['/chat/completions', '/responses']

/** Friendly message for a probe error (copied from native provider-validation). */
export function humanizeProbeError(error?: string | null): string {
  if (!error) return 'The model did not respond.'
  const lower = error.toLowerCase()
  if (lower.includes('401') || lower.includes('unauthorized') || lower.includes('invalid api key') || lower.includes('invalid x-api-key'))
    return 'Invalid API key. Please double-check and try again.'
  if (lower.includes('403') || lower.includes('forbidden')) return "Your API key doesn't have access. Check your account permissions."
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('too many requests')) return 'Rate limited by the provider. Wait a moment and try again.'
  if (lower.includes('timeout') || lower.includes('timed out')) return 'Connection timed out. Check your endpoint URL and try again.'
  if (lower.includes('connection refused') || lower.includes('econnrefused')) return 'Connection refused. Make sure the provider endpoint is running and reachable.'
  if (lower.includes('dns') || lower.includes('getaddrinfo') || lower.includes('name or service not known')) return 'Could not resolve the endpoint address. Check the URL and try again.'
  if (lower.includes('404') || lower.includes('not found')) return 'Model not found at this endpoint. Make sure it is installed and try again.'
  return error
}

/** Endpoint validation for custom providers: http(s) host required, completion paths rejected. */
export function providerBaseUrlError(baseUrl?: string | null): string | null {
  const trimmed = baseUrl?.trim().replace(/\/+$/, '') || ''
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (!((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname))
      return 'Endpoint URL must include an http:// or https:// scheme and a host.'
  } catch {
    return "Endpoint URL must be a valid HTTP(S) URL, such as 'https://api.example.com/v1'."
  }
  const lower = trimmed.toLowerCase()
  const suffix = COMPLETION_SUFFIXES.find((v) => lower.endsWith(v))
  if (!suffix) return null
  const suggested = trimmed.slice(0, -suffix.length) || trimmed
  return `Endpoint URL should be the API base URL, not the completion path. Use '${suggested}' instead.`
}

/** Strip a `provider::` prefix (what `providers.add_custom`/`save_models` expect). */
export const stripModelNamespace = (id: string) => parseModelId(id).name

function sortModels(models: ModelInfo[]): ModelInfo[] {
  return [...models].sort((a, b) => {
    if (!!a.preferred !== !!b.preferred) return a.preferred ? -1 : 1
    if (!!a.recommended !== !!b.recommended) return a.recommended ? -1 : 1
    if ((a.createdAt || 0) !== (b.createdAt || 0)) return (b.createdAt || 0) - (a.createdAt || 0)
    return modelLabel(a).localeCompare(modelLabel(b))
  })
}

function validationUpdate(p: any): { value: number; message: string } | null {
  if (!p?.phase) return null
  const strip = (id?: string) => (id ? stripModelNamespace(id) : '')
  if (p.phase === 'start') return { value: 8, message: p.message || 'Starting provider validation…' }
  if (p.phase === 'candidates_discovered')
    return { value: 24, message: p.modelCount == null ? 'Discovered candidate models.' : `Discovered ${p.modelCount} candidate models.` }
  if (p.phase === 'probe_started' || p.phase === 'probe_failed' || p.phase === 'probe_timeout') {
    const total = Math.max(1, p.totalAttempts || 1)
    const attempt = Math.min(Math.max(1, p.attempt || 1), total)
    const model = strip(p.modelId)
    return {
      value: 24 + (attempt / total) * 62,
      message: p.message || (model ? `Probing ${model} (${attempt}/${total})…` : `Probing model ${attempt}/${total}…`),
    }
  }
  if (p.phase === 'probe_succeeded') return { value: 94, message: p.message || 'Model probe succeeded.' }
  if (p.phase === 'complete') return { value: 100, message: p.message || 'Validation complete.' }
  if (p.phase === 'error') return { value: 98, message: p.message || 'Validation failed.' }
  return null
}

function sleep(ms: number) {
  const { promise, resolve } = Promise.withResolvers<void>()
  setTimeout(resolve, ms)
  return promise
}

/** Model catalog + provider management. Shared: one fetch/listener set for the whole app. */
export const useModels = createSharedComposable(() => {
  const { rpc, on, onReady } = useMoltis()
  subscribeExtra(['providers.validate.progress'])

  const models = shallowRef<ModelInfo[]>([])
  const allModels = shallowRef<ModelInfo[]>([])
  const providers = shallowRef<ProviderInfo[]>([])
  const loading = ref(false)
  const error = ref<string | null>(null)
  const detect = reactive<{ running: boolean; progress: DetectProgress | null; summary: DetectSummary | null; error: string }>({
    running: false, progress: null, summary: null, error: '',
  })
  const localDownloads = reactive<Record<string, LocalDownload>>({})
  const localStates = reactive<Record<string, boolean>>({})
  const validation = reactive<{ running: boolean; value: number; message: string }>({ running: false, value: 0, message: '' })

  const choices = computed(() => sortModels(models.value.filter((m) => !isReasoningVariant(m.id) && !m.disabled)))
  const configured = computed(() => providers.value.filter((p) => p.configured))
  const defaultModelId = computed(() => configured.value.find((p) => p.model)?.model ?? choices.value[0]?.id ?? null)

  const groups = computed<ProviderGroup[]>(() => {
    const source = allModels.value.length ? allModels.value : models.value
    const meta = new Map(providers.value.map((p) => [p.name, p]))
    const byProvider = new Map<string, ProviderGroup>()
    for (const m of source) {
      let g = byProvider.get(m.provider)
      if (!g) {
        const info = meta.get(m.provider)
        byProvider.set(m.provider, (g = {
          provider: m.provider,
          displayName: info?.displayName || m.provider,
          authType: info?.authType || 'api-key',
          selectedModel: info?.model ?? null,
          models: [],
        }))
      }
      g.models.push(m)
    }
    for (const p of configured.value) {
      if (!byProvider.has(p.name))
        byProvider.set(p.name, { provider: p.name, displayName: p.displayName, authType: p.authType, selectedModel: p.model ?? null, models: [] })
    }
    const out = [...byProvider.values()]
    out.sort((a, b) => {
      const ao = meta.get(a.provider)?.uiOrder
      const bo = meta.get(b.provider)?.uiOrder
      if (Number.isFinite(ao) && Number.isFinite(bo) && ao !== bo) return (ao as number) - (bo as number)
      if (Number.isFinite(ao) && !Number.isFinite(bo)) return -1
      if (!Number.isFinite(ao) && Number.isFinite(bo)) return 1
      return a.displayName.localeCompare(b.displayName)
    })
    for (const g of out) g.models = sortModels(g.models)
    return out
  })

  async function fetchProviders(): Promise<ProviderInfo[]> {
    const res = await rpc('providers.available', {})
    return asArray<ProviderInfo>(res, 'providers')
  }

  async function refresh() {
    loading.value = true
    try {
      const [list, provs] = await Promise.all([rpc('models.list', {}), fetchProviders()])
      models.value = asArray<ModelInfo>(list, 'models')
      providers.value = provs
      error.value = null
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  async function refreshAll() {
    loading.value = true
    try {
      const [all, list, provs] = await Promise.all([rpc('models.list_all', {}), rpc('models.list', {}), fetchProviders()])
      allModels.value = asArray<ModelInfo>(all, 'models')
      models.value = asArray<ModelInfo>(list, 'models')
      providers.value = provs
      error.value = null
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      loading.value = false
    }
  }

  let refreshTimer: ReturnType<typeof setTimeout> | null = null
  function scheduleRefresh() {
    clearTimeout(refreshTimer ?? undefined)
    refreshTimer = setTimeout(() => { refreshTimer = null; void refreshAll() }, 400)
  }

  on('models.updated', (p: any) => {
    if (p?.phase === 'start') {
      detect.running = true
      detect.error = ''
      detect.summary = null
      detect.progress = progress(p)
      return
    }
    if (p?.phase === 'progress') {
      detect.running = true
      detect.progress = progress(p)
      return
    }
    if (p?.phase === 'complete') {
      detect.running = false
      if (p.summary) { detect.summary = p.summary; detect.progress = progress(p.summary) }
      scheduleRefresh()
      return
    }
    if (p?.phase === 'cancelled') {
      detect.running = false
      detect.error = 'Detection cancelled.'
      if (p.summary) { detect.summary = p.summary; detect.progress = progress(p.summary) }
      return
    }
    if (p?.phase === 'error') {
      detect.running = false
      detect.error = p.error || 'Model detection failed.'
      return
    }
    scheduleRefresh() // plain "models changed" event
  })

  function progress(p: Partial<DetectProgress> | null | undefined): DetectProgress {
    return { total: p?.total || 0, checked: p?.checked || 0, supported: p?.supported || 0, unsupported: p?.unsupported || 0, errors: p?.errors || 0 }
  }

  on('local-llm.download', (p: any) => {
    const id = p?.modelId
    if (!id) return
    localDownloads[id] = {
      progress: p.progress ?? localDownloads[id]?.progress,
      downloaded: p.downloaded ?? localDownloads[id]?.downloaded,
      total: p.total ?? localDownloads[id]?.total,
      complete: p.complete === true,
      error: p.error || undefined,
    }
    if (p.complete || p.error) scheduleRefresh()
  })

  on('local-llm.lifecycle', (p: any) => {
    if (p?.modelId) localStates[p.modelId] = p.state === 'loaded'
  })

  const validationHooks = new Map<string, (u: { value: number; message: string }) => void>()
  on('providers.validate.progress', (p: any) => {
    const cb = validationHooks.get(p?.requestId)
    const update = validationUpdate(p)
    if (!cb || !update) return
    validation.running = true
    validation.value = update.value
    validation.message = update.message
    cb(update)
  })

  function enableModel(id: string) { return rpc('models.enable', { modelId: id }).then(() => refreshAll()) }
  function disableModel(id: string) { return rpc('models.disable', { modelId: id }).then(() => refreshAll()) }

  /** Real LLM call; retries while the local model service is still starting (as the native UI does). */
  async function testModel(id: string): Promise<{ ok: boolean; error?: string }> {
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        await rpc('models.test', { modelId: id }, 120_000)
        return { ok: true }
      } catch (e) {
        const message = errMsg(e)
        if (message.toLowerCase().includes(MODEL_SERVICE_NOT_CONFIGURED) && attempt < 39) {
          await sleep(250)
          continue
        }
        return { ok: false, error: humanizeProbeError(message) }
      }
    }
    return { ok: false, error: humanizeProbeError('Model test failed.') }
  }

  async function detectModels(provider?: string) {
    detect.running = true
    detect.error = ''
    detect.summary = null
    detect.progress = null
    try {
      const res = await rpc<DetectSummary>('models.detect_supported', provider ? { provider } : {}, 600_000)
      if (res && !res.skipped) {
        detect.summary = res
        detect.progress = progress(res)
      }
      await refreshAll()
    } catch (e) {
      detect.error = humanizeProbeError(errMsg(e))
    } finally {
      detect.running = false
    }
  }

  async function cancelDetect() {
    try { await rpc('models.cancel_detect', {}) } catch { /* best effort */ }
  }

  async function validateKey(
    input: { provider: string; apiKey: string; baseUrl?: string | null; model?: string | null },
    onProgress?: (u: { value: number; message: string }) => void,
  ): Promise<{ valid: boolean; models?: ValidatedModel[]; error?: string }> {
    const requestId = uuid()
    if (onProgress) validationHooks.set(requestId, onProgress)
    validation.running = true
    validation.value = 8
    validation.message = 'Starting provider validation…'
    try {
      const payload: Record<string, string> = { provider: input.provider, apiKey: input.apiKey, requestId }
      if (input.baseUrl) payload.baseUrl = input.baseUrl
      if (input.model) payload.model = input.model
      const res = await rpc<any>('providers.validate_key', payload, 180_000)
      const data = res || {}
      if (data.valid) {
        validation.value = 100
        validation.message = 'Validation complete.'
        return { valid: true, models: asArray<ValidatedModel>(data.models, 'models') }
      }
      return { valid: false, error: humanizeProbeError(data.error || 'Validation failed.') }
    } catch (e) {
      return { valid: false, error: humanizeProbeError(errMsg(e)) }
    } finally {
      validationHooks.delete(requestId)
      validation.running = false
    }
  }

  async function saveKey(input: { provider: string; apiKey: string; baseUrl?: string | null; model?: string | null }) {
    const payload: Record<string, string> = { provider: input.provider, apiKey: input.apiKey }
    if (input.baseUrl) payload.baseUrl = input.baseUrl
    if (input.model) payload.model = input.model
    await rpc('providers.save_key', payload)
  }

  async function removeProvider(provider: string) {
    await rpc('providers.remove_key', { provider })
    await refreshAll()
  }

  async function addCustom(input: { baseUrl: string; apiKey: string; model?: string | null }) {
    const payload: Record<string, string> = { baseUrl: input.baseUrl, apiKey: input.apiKey }
    if (input.model) payload.model = input.model
    const res = await rpc<{ providerName: string; displayName: string }>('providers.add_custom', payload)
    await refreshAll()
    return res
  }

  async function savePreferred(provider: string, modelIds: string[]) {
    await rpc('providers.save_models', { provider, models: modelIds })
    await refreshAll()
  }

  async function saveModel(provider: string, model: string) {
    await rpc('providers.save_model', { provider, model })
    await refreshAll()
  }

  async function oauthStart(provider: string): Promise<OAuthStartResult> {
    try {
      const res = await rpc<any>('providers.oauth.start', { provider, redirectUri: `${window.location.origin}/auth/callback` })
      if (res?.alreadyAuthenticated) return { status: 'already' }
      if (res?.authUrl) return { status: 'browser', authUrl: res.authUrl }
      if (res?.deviceFlow) {
        const verificationUrl = res.verificationUriComplete || res.verificationUri
        if (verificationUrl && res.userCode) return { status: 'device', verificationUrl, userCode: res.userCode }
        return { status: 'error', error: 'OAuth device flow response is missing verification data.' }
      }
      return { status: 'error', error: 'Failed to start OAuth.' }
    } catch (e) {
      return { status: 'error', error: errMsg(e) }
    }
  }

  async function oauthComplete(provider: string, callback: string) {
    await rpc('providers.oauth.complete', { provider, callback })
  }

  async function oauthStatus(provider: string): Promise<boolean> {
    try {
      const res = await rpc<any>('providers.oauth.status', { provider })
      return !!res?.authenticated
    } catch {
      return false
    }
  }

  /** Poll until authenticated (native: every 2 s, 60 attempts). */
  async function waitForOAuth(provider: string, timeoutMs = 120_000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      await sleep(2000)
      if (await oauthStatus(provider)) return true
    }
    return false
  }

  const local = {
    status: async () => {
      try { return await rpc<any>('providers.local.status', {}) } catch { return null }
    },
    systemInfo: () => rpc<SystemInfo & { recommendedBackend: string }>('providers.local.system_info', {}),
    models: async () => {
      const res = await rpc<any>('providers.local.models', {})
      return asArray<LocalModelInfo>(res?.recommended, 'recommended')
    },
    modelStates: () => rpc<ModelState[]>('providers.local.model_states', {}),
    searchHf: async (query: string, backend: string, limit = 15) => {
      const res = await rpc<any>('providers.local.search_hf', { query, backend, limit })
      return asArray<HfSearchResult>(res?.results, 'results')
    },
    configure: (modelId: string, backend: string) => rpc<{ modelId?: string }>('providers.local.configure', { modelId, backend }),
    configureCustom: (input: { hfRepo: string; backend: string; hfFilename?: string }) =>
      rpc<{ modelId: string }>('providers.local.configure_custom', { ...input }),
    load: (modelId: string) => rpc('providers.local.load', { modelId }),
    unload: (modelId: string) => rpc('providers.local.unload', { modelId }),
    remove: (modelId: string) => rpc('providers.local.remove_model', { modelId }).then(() => refreshAll()),
  }

  onReady(() => { void refresh() })

  return {
    models, allModels, choices, providers, configured, groups, loading, error, defaultModelId,
    detect, localDownloads, localStates, validation,
    refresh, refreshAll, enableModel, disableModel, testModel,
    detectModels, cancelDetect, validateKey,
    saveKey, removeProvider, addCustom, savePreferred, saveModel,
    oauthStart, oauthComplete, oauthStatus, waitForOAuth,
    local,
  }
})
