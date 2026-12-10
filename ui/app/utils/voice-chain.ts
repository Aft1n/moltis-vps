// Voice provider chains: ordered server fallbacks + the implicit On-device engine.
// Moltis has no voice routing config, but tts.convert/stt.transcribe accept a per-call
// `provider`; the UI owns the order and failover. Persisted in localStorage only.

export const TTS_CHAIN_KEY = 'moltis:tts-chain'
export const STT_CHAIN_KEY = 'moltis:stt-chain'
/** Server fallbacks attempted after the primary, before On-device. */
export const MAX_SERVER_FALLBACKS = 2

export interface RawVoiceProvider {
  id?: string
  name?: string
  category?: string
  available?: boolean
  enabled?: boolean
  preferred?: boolean
  configured?: boolean
}

export interface VoiceProvider {
  /** Canonical RPC provider id (`openai-tts`, `groq`, ...); empty only for an implicit configured server. */
  id: string
  label: string
  configured: boolean
  /** Local sidecar/binary rather than a cloud API. */
  local: boolean
  enabled: boolean
  /** The server's currently pinned provider. */
  preferred: boolean
  /** The implicit, non-removable final entry. */
  device?: boolean
}

export type TtsProvider = VoiceProvider
export type SttProvider = VoiceProvider

export type VoiceKind = 'tts' | 'stt'

/** Last server-active ids seen (`voice.config.get`); lets runtime chains start active-first without another RPC. */
const activeIds: Record<VoiceKind, string | null> = { tts: null, stt: null }

/** Config ids use protocol names; the provider list uses engine ids (`openai-tts`, `elevenlabs-stt`). */
export function normalizeActiveVoiceId(kind: VoiceKind, id?: string | null): string | null {
  if (!id || !id.trim()) return null
  const raw = id.trim()
  if (kind === 'tts') return raw === 'openai' ? 'openai-tts' : raw === 'google' ? 'google-tts' : raw
  return raw === 'elevenlabs' ? 'elevenlabs-stt' : raw
}

/** Remember the provider the server considers active, so playback/STT defaults follow it. */
export function setVoiceActiveId(kind: VoiceKind, id?: string | null): void {
  activeIds[kind] = normalizeActiveVoiceId(kind, id)
}

export const ON_DEVICE: VoiceProvider = {
  id: 'device',
  label: 'On-device',
  configured: true,
  local: true,
  enabled: true,
  preferred: false,
  device: true,
}

/** The raw shape of `voice.providers.all` entries. */
export type VoiceProviderInfo = RawVoiceProvider

export function toVoiceProvider(raw: VoiceProviderInfo): VoiceProvider | null {
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null
  return {
    id: raw.id.trim(),
    label: (typeof raw.name === 'string' && raw.name.trim()) || raw.id,
    configured: raw.configured === true || raw.available === true,
    local: raw.category === 'local',
    enabled: raw.enabled !== false,
    preferred: raw.preferred === true,
  }
}

function readStored(key: string): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(raw)) return []
    return raw.filter((id): id is string => typeof id === 'string' && !!id.trim()).map((id) => id.trim())
  } catch {
    return []
  }
}

function writeStored(key: string, ids: string[]): void {
  const clean = [...new Set(ids.filter((id) => typeof id === 'string' && id.trim() && id !== ON_DEVICE.id))]
  try { localStorage.setItem(key, JSON.stringify(clean.slice(0, MAX_SERVER_FALLBACKS + 1))) } catch { /* private mode */ }
}

/**
 * Stored order first (known, selectable providers only), then remaining server providers,
 * capped at primary + MAX_SERVER_FALLBACKS, with On-device forced last.
 */
export function orderVoiceChain(
  providers: VoiceProvider[],
  stored: string[] = [],
  maxServerFallbacks = MAX_SERVER_FALLBACKS,
  /** Server-active provider id (already normalized) — first when there is no saved order. */
  activeId?: string | null,
): VoiceProvider[] {
  const usable = providers.filter((p) => !p.device && p.configured && p.enabled)
  const byId = new Map(usable.map((p) => [p.id, p]))
  const out: VoiceProvider[] = []
  for (const id of stored) {
    const p = byId.get(id)
    if (p && !out.includes(p)) out.push(p)
  }
  if (!out.length) {
    const active = activeId ? usable.find((p) => p.id === activeId) : undefined
    if (active) out.push(active)
    else {
      const preferred = usable.find((p) => p.preferred)
      if (preferred) out.push(preferred)
    }
  }
  for (const p of usable) if (!out.includes(p)) out.push(p)
  const primary = out.slice(0, maxServerFallbacks + 1)
  return [...primary, { ...ON_DEVICE }]
}

function chainFor(
  kind: VoiceKind,
  raw: VoiceProviderInfo[],
  stored: string[],
  maxServerFallbacks = MAX_SERVER_FALLBACKS,
  activeId?: string | null,
): VoiceProvider[] {
  const providers = raw.flatMap((p) => toVoiceProvider(p) ?? [])
  return orderVoiceChain(providers, stored, maxServerFallbacks, normalizeActiveVoiceId(kind, activeId) ?? activeIds[kind])
}

/** Ordered TTS attempts, from the current configured provider to On-device. */
export function readTtsChain(providers: VoiceProviderInfo[] = [], activeId?: string | null): TtsProvider[] {
  return chainFor('tts', providers, readStored(TTS_CHAIN_KEY), MAX_SERVER_FALLBACKS, activeId)
}

/** Ordered STT attempts, from the current configured provider to browser dictation. */
export function readSttChain(providers: VoiceProviderInfo[] = [], activeId?: string | null): SttProvider[] {
  return chainFor('stt', providers, readStored(STT_CHAIN_KEY), MAX_SERVER_FALLBACKS, activeId)
}

/** Convenience aliases: the exact attempt lists the playback/transcription loops consume. */
export const ttsAttempts = readTtsChain
export const sttAttempts = readSttChain

export function writeTtsChain(ids: string[]): void { writeStored(TTS_CHAIN_KEY, ids) }
export function writeSttChain(ids: string[]): void { writeStored(STT_CHAIN_KEY, ids) }

export type VoiceErrorLike = string | { message?: string; detail?: string; code?: string; status?: number } | null | undefined | Error

export function voiceErrorText(error: unknown): string {
  if (!error) return ''
  if (typeof error === 'string') return error
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error) {
    const e = error as { code?: unknown; status?: unknown; message?: unknown; detail?: unknown }
    return [e.code, e.status, e.message, e.detail].filter(Boolean).join(' ')
  }
  return String(error)
}

/** Request/bad-audio failures must not burn a fallback; provider/transport failures should. */
const NON_RETRYABLE = /(aborted|cancelled|canceled|no speech|no transcript|empty transcript|invalid audio|unsupported audio|bad audio|corrupt audio|missing audio|audio too|file too large)/i

export function isVoiceRetryable(error: unknown): boolean {
  const text = voiceErrorText(error)
  if (!text) return true
  return !NON_RETRYABLE.test(text)
}

/**
 * One failover cursor per utterance/reply. The primary is handed out by `start()`; each
 * `nextProvider(error)` advances at most MAX_SERVER_FALLBACKS server attempts, then On-device
 * once. Non-retryable errors return null, so the caller surfaces them unchanged.
 */
export class VoiceFailover {
  readonly chain: VoiceProvider[]
  readonly maxServerFallbacks: number
  private index = -1
  private serverFallbacks = 0
  private deviceUsed = false
  private used = 0

  constructor(chain: VoiceProvider[], opts: { maxServerFallbacks?: number } = {}) {
    this.chain = chain.length ? chain : [{ ...ON_DEVICE }]
    this.maxServerFallbacks = opts.maxServerFallbacks ?? MAX_SERVER_FALLBACKS
  }

  get current(): VoiceProvider | null {
    return this.index >= 0 ? (this.chain[this.index] ?? null) : null
  }

  get attempts(): number { return this.used }

  start(): VoiceProvider | null {
    this.index = -1
    return this.take(this.chain[0])
  }

  nextProvider(error?: unknown): VoiceProvider | null {
    if (error !== undefined && !isVoiceRetryable(error)) return null
    while (this.index + 1 < this.chain.length) {
      const next = this.chain[++this.index]!
      if (next.device) {
        if (this.deviceUsed) continue
        this.deviceUsed = true
        this.used++
        return next
      }
      if (this.serverFallbacks >= this.maxServerFallbacks) continue
      this.serverFallbacks++
      this.used++
      return next
    }
    return null
  }

  private take(provider: VoiceProvider | undefined): VoiceProvider | null {
    if (!provider) return null
    this.index = 0
    if (provider.device) this.deviceUsed = true
    this.used = 1
    return provider
  }
}
