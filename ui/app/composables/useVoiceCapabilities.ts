// Which voice engines this app can use: the server's configured TTS/STT providers, or the
// device's own Web Speech engine. Probed once when the gateway is ready and shared by chat + settings.
import { computed, ref } from 'vue'
import { api } from '~/core/api'
import { moltis } from '~/core/rpc'
import { sharedSpeechPlayer } from '~/composables/usePipelinedSpeech'
import { dictationSupported, deviceSpeechSupported, speechTextFromMessage, speakOnDevice } from '~/utils/speech'
import { setVoiceActiveId, ttsAttempts, type RawVoiceProvider, type VoiceProvider } from '~/utils/voice-chain'
import { isLocalVoiceEndpoint, tomlVoiceEndpoint, voiceConfigSections, voiceDisplayName } from '~/utils/voiceEndpoint'

interface VoiceProviderInfo {
  id: string
  name?: string
  category?: string
  settings?: { baseUrl?: string; endpoint?: string }
  available?: boolean
  configured?: boolean
  enabled?: boolean
  preferred?: boolean
}
interface VoiceStatus { enabled?: boolean; configured?: boolean; provider?: string }

const AUTO_READ_KEY = 'moltis:auto-read'

export const serverTtsConfigured = ref(false)
export const serverSttConfigured = ref(false)
export const serverTtsProvider = ref('')
export const serverSttProvider = ref('')
/** Base URL of the active provider when the server exposes one (e.g. the local Kokoro sidecar). */
const ttsEndpoint = ref<string | null>(null)
const sttEndpoint = ref<string | null>(null)
/** True when the active engine is a local sidecar (docker host, localhost, .local) rather than a remote API. */
export const ttsLocal = ref(false)
export const sttLocal = ref(false)
const probed = ref(false)
export const autoRead = ref(false)
const pendingDictation = ref(false)
let probing: Promise<void> | null = null
let started = false

/** `server` = provider configured on Moltis; `device` = this browser's own engine; `none` = unavailable. */
export const ttsMode = computed<'server' | 'device' | 'none'>(() =>
  serverTtsConfigured.value ? 'server' : deviceSpeechSupported() ? 'device' : 'none')
export const sttMode = computed<'server' | 'device' | 'none'>(() =>
  serverSttConfigured.value ? 'server' : dictationSupported() ? 'device' : 'none')

function usable(p: VoiceProviderInfo | undefined): boolean {
  return !!p && (p.available === true || p.configured === true) && p.enabled !== false
}

interface VoicePick { ok: boolean; name: string; provider?: VoiceProviderInfo; endpoint: string | null }

/** Last resort: read the live config (GET /api/config returns the TOML) and pull the section value. */
async function configEndpoint(kind: 'tts' | 'stt', id: string | undefined, keys: string[]): Promise<string | null> {
  if (!id) return null
  try {
    const conf = await api<{ toml?: string }>('/api/config')
    if (typeof conf?.toml !== 'string') return null
    return tomlVoiceEndpoint(conf.toml, voiceConfigSections(kind, id), keys)
  } catch { return null }
}

function pickOf(provider: VoiceProviderInfo | undefined, fallbackName: string): VoicePick {
  const endpoint = provider?.settings?.baseUrl || provider?.settings?.endpoint || null
  return { ok: true, name: provider?.name || fallbackName, provider, endpoint }
}

/** The server's pinned provider (status.provider) wins; the list is only the fallback signal. */
function choose(list: VoiceProviderInfo[] | undefined, status: VoiceStatus | null): VoicePick {
  // A status endpoint saying off wins over a configured provider (user disabled voice in config).
  if (status && (status.enabled === false || status.configured === false)) return { ok: false, name: '', endpoint: null }
  // List order lies (a remote 'whisper' can sit above the pinned 'whisper-local'), so trust the status.
  if (status?.enabled !== false && status?.configured === true && status.provider) {
    const pinned = (list ?? []).find((p) => p.id === status.provider)
    return pickOf(pinned, status.provider)
  }
  const ready = (list ?? []).find((p) => p.preferred && usable(p)) ?? (list ?? []).find(usable)
  if (ready) return pickOf(ready, ready.id)
  if (status?.configured === true && status.enabled !== false) return { ok: true, name: status.provider || '', endpoint: null }
  return { ok: false, name: '', endpoint: null }
}

async function safe<T>(method: string, params: Record<string, unknown> = {}): Promise<T | null> {
  try { return await moltis.rpc<T>(method, params, 15_000) } catch { return null }
}

/** Probe the gateway; never throws. `force` re-probes (settings visit). Resolves when done. */
export function probeVoiceCapabilities(force = false): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve()
  if (probing) return probing
  if (probed.value && !force) return Promise.resolve()
  if (moltis.state.status !== 'connected') return Promise.resolve()
  probing = (async () => {
    const [all, ttsStatus, sttStatus] = await Promise.all([
      safe<{ tts?: VoiceProviderInfo[]; stt?: VoiceProviderInfo[] }>('voice.providers.all'),
      safe<VoiceStatus>('tts.status'),
      safe<VoiceStatus>('stt.status'),
    ])
    const ttsList = all?.tts?.length ? all.tts : await safe<VoiceProviderInfo[]>('tts.providers') ?? []
    const sttList = all?.stt?.length ? all.stt : await safe<VoiceProviderInfo[]>('stt.providers') ?? []
    const tts = choose(ttsList, ttsStatus)
    const stt = choose(sttList, sttStatus)
    // Let playback/STT chains default to the server-active provider without another config call.
    setVoiceActiveId('tts', ttsStatus?.provider)
    setVoiceActiveId('stt', sttStatus?.provider)
    // Providers like `openai` may point at a local OpenAI-compatible sidecar (Kokoro at tts:8880);
    // the list omits base_url for them, so fall back to the config file before claiming "external".
    if (tts.ok && !tts.endpoint) tts.endpoint = await configEndpoint('tts', ttsStatus?.provider ?? tts.provider?.id, ['base_url', 'endpoint'])
    if (stt.ok && !stt.endpoint) stt.endpoint = await configEndpoint('stt', sttStatus?.provider ?? stt.provider?.id, ['endpoint', 'base_url'])
    serverTtsConfigured.value = tts.ok
    serverSttConfigured.value = stt.ok
    ttsEndpoint.value = tts.ok ? tts.endpoint : null
    sttEndpoint.value = stt.ok ? stt.endpoint : null
    ttsLocal.value = tts.ok && isLocalVoiceEndpoint(tts.provider, tts.endpoint)
    sttLocal.value = stt.ok && isLocalVoiceEndpoint(stt.provider, stt.endpoint)
    // "openai" here is a protocol, not the cloud: a local one is an OpenAI-compatible server.
    serverTtsProvider.value = voiceDisplayName(tts.provider?.id ?? '', tts.name, ttsLocal.value)
    serverSttProvider.value = stt.name
    probed.value = true
  })().finally(() => { probing = null })
  return probing
}

/** Ordered TTS provider chain: server providers (with the implicit configured server) then On-device. */
export async function ttsChain(): Promise<VoiceProvider[]> {
  await probeVoiceCapabilities()
  const voice = await fetchVoiceProviders()
  let chain = ttsAttempts(voice.tts)
  if (!chain.some((p) => !p.device) && serverTtsConfigured.value) {
    chain = [{ id: '', label: serverTtsProvider.value || 'Server voice', configured: true, local: ttsLocal.value, enabled: true, preferred: true }, ...chain]
  }
  return chain
}

/** Speak text with the best available engine. Returns which one actually spoke. */
export async function speak(text: string, opts: { rate?: number } = {}): Promise<'server' | 'device'> {
  const clean = speechTextFromMessage(text)
  if (!clean) return 'device'
  await probeVoiceCapabilities()
  if (serverTtsConfigured.value) {
    const result = await sharedSpeechPlayer().speakChunks(clean, { chain: ttsChain })
    if (result.status === 'played') return result.usedDevice ? 'device' : 'server'
    if (result.status === 'blocked' || result.status === 'stopped') return 'server'
    if (result.status === 'empty') return 'device'
    if (result.status === 'failed' && result.triedDevice) throw result.error ?? new Error('Could not play the generated voice.')
  }
  if (deviceSpeechSupported()) {
    await speakOnDevice(clean, opts)
    return 'device'
  }
  throw new Error('Text to speech is not available')
}

/**
 * Fresh `voice.providers.all` lists for the client-side fallback chains.
 * Empty on an offline/not-connected transport; callers then fall to their configured/device path.
 */
export async function fetchVoiceProviders(): Promise<{ tts: RawVoiceProvider[]; stt: RawVoiceProvider[] }> {
  if (typeof window === 'undefined' || moltis.state.status !== 'connected') return { tts: [], stt: [] }
  const all = await safe<{ tts?: RawVoiceProvider[]; stt?: RawVoiceProvider[] }>('voice.providers.all')
  const tts = all?.tts?.length ? all.tts : (await safe<RawVoiceProvider[]>('tts.providers') ?? [])
  const stt = all?.stt?.length ? all.stt : (await safe<RawVoiceProvider[]>('stt.providers') ?? [])
  return { tts, stt }
}

/** True when an STT upload failed because the server has no provider (not for real audio errors). */
export function sttUnavailable(error: unknown): boolean {
  if (!dictationSupported()) return false
  const text = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase()
  return /transcri|speech.to.text|\bstt\b|no provider|not configured/.test(text)
}

/** Ask the mounted composer to start browser dictation (used after a failed server transcription). */
export function requestDictation() {
  pendingDictation.value = true
}

export function consumeDictation(): boolean {
  if (!pendingDictation.value) return false
  pendingDictation.value = false
  return true
}

export function setAutoRead(value: boolean) {
  autoRead.value = value
  try { localStorage.setItem(AUTO_READ_KEY, value ? '1' : '0') } catch { /* private mode */ }
}

function init() {
  if (started || typeof window === 'undefined') return
  started = true
  try { autoRead.value = localStorage.getItem(AUTO_READ_KEY) === '1' } catch { /* private mode */ }
  moltis.onReady(() => {
    if (!probed.value) probeVoiceCapabilities().catch(() => {})
  })
}

/** `const caps = useVoiceCapabilities()`: shared state + a force refresh for settings. */
export function useVoiceCapabilities() {
  init()
  return {
    serverTtsConfigured,
    serverSttConfigured,
    serverTtsProvider,
    serverSttProvider,
    ttsEndpoint,
    sttEndpoint,
    ttsLocal,
    sttLocal,
    ttsMode,
    sttMode,
    autoRead,
    setAutoRead,
    pendingDictation,
    refresh: () => probeVoiceCapabilities(true),
  }
}
