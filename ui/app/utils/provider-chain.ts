// Provider chain: order (primary → fallbacks), model mapping and failover decisions.
// The chain lives in localStorage and drives client-side failover; Moltis also has server-side
// [failover] config (enabled/exact_model/fallback_models) that can be synced from it.

export const CHAIN_KEY = 'moltis:provider-chain'
export const MAX_FALLBACKS = 2

export interface ChainEntry {
  provider: string
  model: string | null
}

/** Minimal model shape from `/api/bootstrap` or `models.list_all`. */
export interface ModelRef {
  id: string
  provider?: string
  displayName?: string
  disabled?: boolean
}

export interface ErrorLike {
  type?: string
  title?: string
  detail?: string
}

const REASONING_SEP = '@reasoning-'

/** `provider::name@reasoning-x` → provider, raw name, reasoning-free name. */
export function modelParts(id: string) {
  const sep = id.indexOf('::')
  const provider = sep >= 0 ? id.slice(0, sep) : ''
  let name = sep >= 0 ? id.slice(sep + 2) : id
  const r = name.lastIndexOf(REASONING_SEP)
  if (r >= 0) name = name.slice(0, r)
  return { provider, name, baseId: provider ? `${provider}::${name}` : name }
}

/** Coarse model family: `deepseek-v4.1-pro` → `deepseek`, `gpt-6-luna` → `gpt`. */
export function modelFamily(id: string) {
  return modelParts(id).name.toLowerCase().split(/[-_.]/)[0] ?? ''
}

export function readChain(): ChainEntry[] {
  try {
    const raw = localStorage.getItem(CHAIN_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const provider = Reflect.get(item, 'provider')
      const model = Reflect.get(item, 'model')
      if (typeof provider !== 'string' || !provider) return []
      return [{ provider, model: typeof model === 'string' && model ? model : null }]
    })
  } catch {
    return []
  }
}

export function writeChain(entries: ChainEntry[]): void {
  try {
    localStorage.setItem(CHAIN_KEY, JSON.stringify(entries.map(({ provider, model }) => ({ provider, model }))))
  } catch { /* private mode: order stays for this visit only */ }
}

export const modelRefs = (models: ModelRef[]): ModelRef[] => models.filter((m) => !m.disabled)

/** Stored order first (known providers only), then every remaining provider in server order. */
export function orderChain(stored: ChainEntry[], providers: { name: string; model?: string | null }[]): ChainEntry[] {
  const known = new Map(providers.map((p) => [p.name, p]))
  const out: ChainEntry[] = []
  for (const entry of stored) {
    const provider = known.get(entry.provider)
    if (!provider) continue
    out.push({ provider: entry.provider, model: entry.model ?? provider.model ?? null })
  }
  for (const provider of providers) {
    if (!out.some((e) => e.provider === provider.name)) out.push({ provider: provider.name, model: provider.model ?? null })
  }
  return out
}

/** First usable model for a provider: exact name, then same family, then the provider's first model. */
export function pickModel(provider: string, preferred: string | null | undefined, models: ModelRef[], failedId?: string): string | null {
  const own = modelRefs(models).filter((m) => m.provider === provider && m.id)
  if (!own.length) return null
  if (preferred) {
    const hit = own.find((m) => m.id === preferred || modelParts(m.id).name === modelParts(preferred).name
      || (m.displayName && m.displayName === preferred))
    if (hit) return hit.id
  }
  if (failedId) {
    const wanted = modelParts(failedId).name
    const twin = own.find((m) => modelParts(m.id).name === wanted)
    if (twin) return twin.id
    const family = modelFamily(failedId)
    const kin = own.find((m) => modelFamily(m.id) === family)
    if (kin) return kin.id
  }
  return own[0]!.id
}

/** Error types that are about the request, not the provider: no failover. */
const NON_RETRYABLE_TYPES: Record<string, true> = {
  max_iterations_reached: true,
  aborted: true,
  cancelled: true,
  invalid_request: true,
  validation_error: true,
  content_policy: true,
}
const NON_RETRYABLE_TEXT = /(aborted by user|operation cancelled|invalid request|validation error|content policy|safety filter|too large)/i

export function isRetryable(error: ErrorLike): boolean {
  if (error.type && NON_RETRYABLE_TYPES[error.type]) return false
  return !NON_RETRYABLE_TEXT.test(`${error.title ?? ''} ${error.detail ?? ''}`)
}

export interface FallbackTarget { entry: ChainEntry; model: string }

/**
 * Failover state machine, one per sent run. `onError` returns the next provider/model once,
 * never the same provider twice, at most `maxFallbacks` switches; `start` marks the first attempt.
 */
export class ChainFailover {
  readonly chain: ChainEntry[]
  private models: ModelRef[]
  private used = 0
  private from: string | null = null
  private failedModel: string | null = null
  readonly maxFallbacks: number

  constructor(opts: { chain: ChainEntry[]; models: ModelRef[]; maxFallbacks?: number }) {
    this.chain = opts.chain
    this.models = opts.models
    this.maxFallbacks = opts.maxFallbacks ?? MAX_FALLBACKS
  }

  get attempts() { return this.used }
  get failedFrom() { return this.from }

  start(provider: string, model: string | null) {
    this.from = provider
    this.failedModel = model
  }

  onError(error: ErrorLike): FallbackTarget | null {
    if (!this.from || !isRetryable(error) || this.used >= this.maxFallbacks) return null
    const index = this.chain.findIndex((e) => e.provider === this.from)
    for (let i = index + 1; i < this.chain.length; i++) {
      const entry = this.chain[i]!
      if (entry.provider === this.from) continue
      const model = pickModel(entry.provider, entry.model, this.models, this.failedModel ?? undefined)
      if (!model) continue
      this.used++
      this.from = entry.provider
      this.failedModel = model
      return { entry, model }
    }
    return null
  }
}

/**
 * One failover step: ask the state machine, announce the switch, re-send.
 * Returns true when the retry was accepted; callers surface the error on false.
 */
export async function retryThroughChain(opts: {
  failover: ChainFailover
  error: ErrorLike
  /** Already decided by the caller (keeps `onError` to one call per failure). */
  target?: FallbackTarget
  /** The provider that just failed, when `target` was decided by the caller. */
  from?: string | null
  resend: (target: FallbackTarget) => Promise<boolean>
  note: (msg: string) => void
  label?: (provider: string) => string
}): Promise<boolean> {
  const from = opts.from ?? opts.failover.failedFrom
  const target = opts.target ?? opts.failover.onError(opts.error)
  if (!target) return false
  const label = opts.label ?? ((p: string) => p)
  opts.note(`${label(from ?? '')} unavailable — switched to ${label(target.entry.provider)}`)
  return opts.resend(target).catch(() => false)
}


export interface FailoverConfigView {
  enabled: boolean
  exactModel: boolean
  fallbackModels: string[]
}

/** Ordered fallback model ids for the server `[failover] fallback_models` (primary excluded). */
export function fallbackModelsForChain(rows: readonly { model?: string | null }[]): string[] {
  const ids: string[] = []
  for (let i = 1; i < rows.length; i++) {
    const id = rows[i]?.model
    if (typeof id === 'string' && id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/** Normalize `config.get` payloads (whole config, section, or wrapped value) to the failover view. */
export function parseFailoverConfig(payload: unknown): FailoverConfigView | null {
  const seen = new Set<unknown>()
  const find = (value: unknown, depth: number): Record<string, unknown> | null => {
    if (!value || typeof value !== 'object' || depth > 4 || seen.has(value)) return null
    seen.add(value)
    const obj = value as Record<string, unknown>
    if ('fallback_models' in obj || 'fallbackModels' in obj) return obj
    for (const key of ['failover', 'config', 'system', 'value', 'data', 'result']) {
      if (key in obj) {
        const hit = find(obj[key], depth + 1)
        if (hit) return hit
      }
    }
    return null
  }
  const obj = find(payload, 0)
  if (!obj) return null
  const raw = obj.fallback_models ?? obj.fallbackModels
  return {
    enabled: obj.enabled !== false,
    exactModel: obj.exact_model === true || obj.exactModel === true,
    fallbackModels: Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && !!x) : [],
  }
}

/** Read `[failover]` from the raw TOML `/api/config` returns (fallback when config.get differs). */
export function parseFailoverToml(toml: string): FailoverConfigView | null {
  const lines = toml.split('\n')
  const start = lines.findIndex((l) => l.trim() === '[failover]')
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*\[/.test(lines[i] ?? '')) { end = i; break }
  }
  const section = lines.slice(start + 1, end).join('\n')
  const bool = (key: string, fallback: boolean) => {
    const m = new RegExp(`^\\s*${key}\\s*=\\s*(true|false)`, 'm').exec(section)
    return m ? m[1] === 'true' : fallback
  }
  const arr = /fallback_models\s*=\s*\[([\s\S]*?)\]/.exec(section)
  const fallbackModels = arr ? [...(arr[1] ?? '').matchAll(/"([^"]+)"|'([^']+)'/g)].map((m) => m[1] ?? m[2] ?? '').filter(Boolean) : []
  return {
    enabled: bool('enabled', true),
    exactModel: bool('exact_model', false),
    fallbackModels,
  }
}
