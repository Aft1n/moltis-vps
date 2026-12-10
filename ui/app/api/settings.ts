// Settings domain: identity, auth, vault, SSH, voice, config, files, imports and data backup.
// REST endpoints mirror the native Moltis UI; RPC methods come from the gateway method table.
import { reactive, ref, shallowRef, computed } from 'vue'
import { api, ApiError } from '~/core/api'
import { useGon, createSharedComposable, asArray, whenConnected } from './shared'

// ── Types ────────────────────────────────────────────────────

export interface Identity {
  name?: string
  emoji?: string
  theme?: string
  soul?: string
  user_name?: string
  user_timezone?: string
  [k: string]: unknown
}

export interface AuthStatus {
  auth_disabled: boolean
  authenticated: boolean
  localhost_only?: boolean
  has_password: boolean
  has_passkeys: boolean
  setup_complete: boolean
  passkey_origins?: string[]
  passkey_host_update_hosts?: string[]
  [k: string]: unknown
}

export interface PasskeyEntry { id: string; name: string; created_at?: string }
export interface ApiKeyEntry { id: string; label: string; key_prefix?: string; created_at?: string; scopes?: string[] }
export interface AuthSession { id: string; created_at?: string; last_seen_at?: string; ip?: string; user_agent?: string; current?: boolean }

export interface SshKeyEntry { id: number; name: string; fingerprint?: string; public_key?: string; encrypted?: boolean; target_count?: number }
export interface SshTargetEntry {
  id: number; label: string; target: string; port?: number; auth_mode?: string
  key_name?: string; known_host?: string; is_default?: boolean
}
export interface SshTestResult { reachable?: boolean; failure_hint?: string }

export interface EnvVar { id: string; key: string; encrypted?: boolean; updated_at?: string }

export interface VoiceProvider {
  id: string; name: string; description?: string; type?: string; category?: string
  available?: boolean; enabled?: boolean; preferred?: boolean; keySource?: string
  settingsSummary?: string; keyPlaceholder?: string; keyUrl?: string; keyUrlLabel?: string; hint?: string
  capabilities?: { baseUrl?: boolean; customModel?: boolean; modelChoices?: string[]; realtimeModelChoices?: string[] }
  settings?: { baseUrl?: string; voiceId?: string; voice?: string; model?: string; languageCode?: string }
}
export interface VoiceProviders { tts: VoiceProvider[]; stt: VoiceProvider[] }
export interface VoicePersonaPrompt { profile?: string; style?: string; accent?: string; pacing?: string; scene?: string; constraints?: string[] }
export interface VoicePersonaBinding { provider: string; voice_id?: string; model?: string; speed?: number; stability?: number; similarity_boost?: number; speaking_rate?: number; pitch?: number }
export interface VoicePersona {
  id: string; label: string; description?: string; provider?: string; fallback_policy?: string
  prompt: VoicePersonaPrompt; provider_bindings: VoicePersonaBinding[]
}
export interface VoicePersonaResponse { persona: VoicePersona; isActive: boolean; createdAt?: number; updatedAt?: number }
export interface VoxtralRequirements {
  os?: string; arch?: string; compatible?: boolean; reasons?: string[]
  python?: { available?: boolean; version?: string }
  cuda?: { available?: boolean; gpu_name?: string; memory_mb?: number }
}

export interface PushSubscriptionInfo { endpoint: string; device?: string; ip?: string; created_at?: string }
export interface PushServerStatus { enabled?: boolean; subscription_count?: number; subscriptions?: PushSubscriptionInfo[] }
export interface FileEntry {
  name: string; path: string; kind: 'file' | 'directory' | 'other'
  sizeBytes: number | null; modifiedAt: string | null
}
export interface FileEntriesResponse { path: string; entries: FileEntry[] }
export interface DataExportOptions { includeKeys?: boolean; includeMedia?: boolean; includeFiles?: boolean }
export interface ImportPreview {
  manifest?: {
    format_version?: number; moltis_version?: string; created_at?: string
    inventory?: Record<string, unknown>
  }
  imported?: { category: string; path: string; action: string }[]
  skipped?: { category: string; path: string; action: string }[]
  warnings?: string[]
  ok?: boolean
  error?: string
}
export interface ImportCategoryResult { category: string; status: string; items_imported: number; items_skipped: number }
export interface ImportResult { categories?: ImportCategoryResult[]; total_imported?: number; ok?: boolean; error?: string }

export type ImportSource = 'openclaw' | 'claude' | 'codex' | 'hermes'
export interface ImportScan { detected?: boolean; [k: string]: unknown }

export interface InstrumentationDelivery {
  name: string; accepted: number; dropped_queue_full: number; dropped_failed: number
  delivered: number; retries: number; last_success_at: string | null
  last_error: string | null; last_error_at: string | null
}
export interface InstrumentationStatus {
  active: boolean; backends: string[]; skipped: { name: string; reason: string }[]
  delivery: InstrumentationDelivery[]
  config: {
    enabled: boolean; environment: string; sample_rate: number; queue_capacity: number
    langfuse: { enabled: boolean; host: string; public_key: string; secret_key_set: boolean; capture_input: boolean; capture_output: boolean; capture_tool_io: boolean }
    otlp: { enabled: boolean; endpoint: string; content: string; emit_user_id: boolean }
    datadog: { enabled: boolean; endpoint: string; service: string; api_key_set: boolean; content: string }
  }
}

export type RemoteKind = 'tailscale' | 'ngrok' | 'netbird' | 'cloudflare'
export interface RemoteState { status: Record<string, any> | null; loading: boolean; error: string | null; unsupported: boolean }
export interface ExecPolicy { approvalMode: string; securityLevel: string; sandboxMode: string; backend: string }
export type TomlSections = Record<string, Record<string, string>>
export type TomlScalar = string | number | boolean

// ── TOML helpers (config page + exec policy) ─────────────────

/** Bare top-level scalars per table (values keep their raw TOML text). */
export function parseTomlSections(toml: string): TomlSections {
  const out: TomlSections = {}
  let section = ''
  for (const raw of toml.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const header = line.match(/^\[([^\]]+)\]$/)
    if (header) {
      section = header[1]!
      out[section] ??= {}
      continue
    }
    const pair = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/)
    if (pair && section) out[section]![pair[1]!] = pair[2]!
  }
  return out
}

/** Unquoted TOML scalar value (`"x" # note` → `x`). */
export function tomlValue(raw: string | undefined): string {
  if (!raw) return ''
  const value = raw.replace(/\s+#.*$/, '').trim()
  if (value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1)
  return value
}

function formatTomlValue(value: TomlScalar): string {
  return typeof value === 'string' ? JSON.stringify(value) : String(value)
}

/** Replace (or append) bare scalars inside a table, preserving comments on replaced keys. */
export function patchToml(toml: string, section: string, values: Record<string, TomlScalar>): string {
  const lines = toml.split('\n')
  let start = lines.findIndex((l) => l.trim() === `[${section}]`)
  if (start === -1) {
    const block = [`[${section}]`, ...Object.entries(values).map(([k, v]) => `${k} = ${formatTomlValue(v)}`)]
    return `${toml.replace(/\s+$/, '')}${toml.trim() ? '\n\n' : ''}${block.join('\n')}\n`
  }
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\[/.test(lines[i]!.trim())) { end = i; break }
  }
  let insertAt = start + 1
  for (const [key, value] of Object.entries(values)) {
    const keyRe = new RegExp(`^(\\s*)${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=\\s*(.*)$`)
    let found = -1
    for (let i = start + 1; i < end; i++) {
      if (keyRe.test(lines[i]!)) { found = i; break }
    }
    if (found >= 0) {
      const match = lines[found]!.match(keyRe)
      const commentMatch = match?.[2]?.match(/\s+(#.*)$/)
      lines[found] = `${match?.[1] ?? ''}${key} = ${formatTomlValue(value)}${commentMatch ? ` ${commentMatch[1]}` : ''}`
    } else {
      lines.splice(insertAt++, 0, `${key} = ${formatTomlValue(value)}`)
      end++
    }
  }
  return lines.join('\n')
}

export function readExecPolicy(toml: string): ExecPolicy {
  const tables = parseTomlSections(toml)
  const exec = tables['tools.exec'] ?? {}
  const sandbox = tables['tools.exec.sandbox'] ?? {}
  return {
    approvalMode: tomlValue(exec.approval_mode) || 'on-miss',
    securityLevel: tomlValue(exec.security_level) || 'allowlist',
    sandboxMode: tomlValue(sandbox.mode) || 'all',
    backend: tomlValue(sandbox.backend) || 'auto',
  }
}

// ── Small helpers ────────────────────────────────────────────

function b64url(buf: ArrayBuffer): string {
  let binary = ''
  for (const byte of new Uint8Array(buf)) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function bufFromB64url(input: string): ArrayBuffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=')
  const binary = atob(normalized)
  return Uint8Array.from(binary, (c) => c.charCodeAt(0)).buffer as ArrayBuffer
}

function filePathHeader(path: string): string {
  const bytes = new TextEncoder().encode(path)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `base64url:${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}

function isMissingMethod(e: unknown): boolean {
  const msg = (e as Error)?.message?.toLowerCase?.() ?? ''
  return msg.includes('method') && (msg.includes('not found') || msg.includes('unknown'))
}

/** Decode a TTS base64 payload and play it; returns the object URL so callers can stop it. */
export function playAudio(b64: string, mime = 'audio/mpeg'): string {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '=')
  const binary = atob(normalized)
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
  const audio = new Audio(url)
  audio.onended = () => URL.revokeObjectURL(url)
  void audio.play().catch(() => URL.revokeObjectURL(url))
  return url
}

// ── Store ────────────────────────────────────────────────────

export const useSettings = createSharedComposable(() => {
  const { rpc, on, onReady, state } = useMoltis()
  const { gon, refresh: refreshGon } = useGon()

  // Identity
  const identity = shallowRef<Identity | null>(null)
  const identityLoading = ref(false)
  const identityError = ref<string | null>(null)

  async function refreshIdentity() {
    identityLoading.value = true
    try {
      let payload: Identity
      try {
        payload = await rpc<Identity>('agents.identity.get', { agent_id: 'main' })
      } catch (e) {
        if (!isMissingMethod(e)) throw e
        payload = await rpc<Identity>('agent.identity.get', {})
      }
      identity.value = payload
      identityError.value = null
    } catch (e) {
      identityError.value = (e as Error).message
    } finally {
      identityLoading.value = false
    }
  }

  async function saveIdentity(fields: Partial<Identity>) {
    let payload: Identity
    try {
      payload = await rpc<Identity>('agents.identity.update', { ...fields, agent_id: 'main' })
    } catch (e) {
      if (!isMissingMethod(e)) throw e
      payload = await rpc<Identity>('agent.identity.update', fields)
    }
    identity.value = payload ?? { ...identity.value, ...fields }
    await refreshGon()
    return identity.value
  }

  // Auth: status, password, passkeys, API keys, sessions
  const auth = shallowRef<AuthStatus | null>(null)
  const passkeys = ref<PasskeyEntry[]>([])
  const apiKeys = ref<ApiKeyEntry[]>([])
  const authSessions = ref<AuthSession[]>([])
  const authSessionsSupported = ref(true)
  const authLoading = ref(false)
  const authError = ref<string | null>(null)

  async function refreshAuth() {
    authLoading.value = true
    try {
      const [status, pk, keys] = await Promise.all([
        api<AuthStatus>('/api/auth/status'),
        api<{ passkeys?: PasskeyEntry[] }>('/api/auth/passkeys').catch(() => ({ passkeys: [] })),
        api<{ api_keys?: ApiKeyEntry[] }>('/api/auth/api-keys').catch(() => ({ api_keys: [] })),
      ])
      auth.value = status
      passkeys.value = pk.passkeys ?? []
      apiKeys.value = keys.api_keys ?? []
      try {
        const sessions = await api<{ sessions?: AuthSession[] } | AuthSession[]>('/api/auth/sessions')
        authSessions.value = asArray<AuthSession>(sessions, 'sessions')
        authSessionsSupported.value = true
      } catch {
        authSessions.value = []
        authSessionsSupported.value = false
      }
      authError.value = null
    } catch (e) {
      authError.value = (e as Error).message
    } finally {
      authLoading.value = false
    }
  }

  async function changePassword(payload: { new_password: string; current_password?: string }) {
    const result = await api<{ recovery_key?: string }>('/api/auth/password/change', { method: 'POST', body: payload })
    await refreshAuth()
    await refreshGon()
    return result
  }

  async function resetAuth() {
    await api('/api/auth/reset', { method: 'POST' })
  }

  async function revokeAuthSession(id: string) {
    await api(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' })
    await refreshAuth()
  }

  async function addPasskey(name: string) {
    const begin = await api<{ options: { publicKey: Record<string, any> }; challenge_id: string }>('/api/auth/passkey/register/begin', { method: 'POST' })
    const pk = begin.options.publicKey
    const publicKey: PublicKeyCredentialCreationOptions = {
      ...(pk as unknown as PublicKeyCredentialCreationOptions),
      challenge: bufFromB64url(String(pk.challenge)),
      user: { ...(pk.user as PublicKeyCredentialUserEntity), id: bufFromB64url(String(pk.user.id)) },
      excludeCredentials: (pk.excludeCredentials as PublicKeyCredentialDescriptor[] | undefined)?.map((c) => ({ ...c, id: bufFromB64url(String(c.id)) })),
    }
    const cred = await navigator.credentials.create({ publicKey }) as PublicKeyCredential | null
    if (!cred) throw new Error('Passkey creation was cancelled')
    const response = cred.response as AuthenticatorAttestationResponse
    await api('/api/auth/passkey/register/finish', {
      method: 'POST',
      body: {
        challenge_id: begin.challenge_id,
        name: name.trim() || 'Passkey',
        credential: {
          id: cred.id,
          rawId: b64url(cred.rawId),
          type: cred.type,
          response: { attestationObject: b64url(response.attestationObject), clientDataJSON: b64url(response.clientDataJSON) },
        },
      },
    })
    await refreshAuth()
  }

  async function renamePasskey(id: string, name: string) {
    await api(`/api/auth/passkeys/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } })
    await refreshAuth()
  }

  async function deletePasskey(id: string) {
    await api(`/api/auth/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' })
    await refreshAuth()
  }

  async function createApiKey(label: string, scopes: string[] | null) {
    const result = await api<{ key?: string }>('/api/auth/api-keys', { method: 'POST', body: { label, scopes } })
    await refreshAuth()
    return result.key ?? null
  }

  async function deleteApiKey(id: string) {
    await api(`/api/auth/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' })
    await refreshAuth()
  }

  // Vault
  const vaultStatus = computed(() => gon.value?.vault_status ?? null)
  const vaultBusy = ref<string | null>(null)
  const vaultError = ref<string | null>(null)

  async function vaultAction(kind: 'initialize' | 'unlock' | 'recovery' | 'disable', body: Record<string, unknown>, busyKey: string) {
    vaultBusy.value = busyKey
    vaultError.value = null
    try {
      const result = await api<{ recovery_key?: string; status?: string }>(`/api/auth/vault/${kind}`, { method: 'POST', body })
      await refreshGon()
      return result
    } catch (e) {
      vaultError.value = (e as Error).message
      throw e
    } finally {
      vaultBusy.value = null
    }
  }

  // Environment variables
  const envVars = ref<EnvVar[]>([])
  const envLoading = ref(false)
  const envError = ref<string | null>(null)

  async function refreshEnv() {
    envLoading.value = true
    try {
      envVars.value = asArray<EnvVar>(await api('/api/env'), 'env_vars')
      envError.value = null
    } catch (e) {
      envError.value = (e as Error).message
    } finally {
      envLoading.value = false
    }
  }

  async function saveEnv(key: string, value: string) {
    await api('/api/env', { method: 'POST', body: { key, value } })
    await refreshEnv()
  }

  async function deleteEnv(id: string) {
    await api(`/api/env/${encodeURIComponent(id)}`, { method: 'DELETE' })
    await refreshEnv()
  }

  // SSH
  const sshKeys = ref<SshKeyEntry[]>([])
  const sshTargets = ref<SshTargetEntry[]>([])
  const sshLoading = ref(false)
  const sshError = ref<string | null>(null)

  async function refreshSsh() {
    sshLoading.value = true
    try {
      const data = await api<{ keys?: SshKeyEntry[]; targets?: SshTargetEntry[] }>('/api/ssh')
      sshKeys.value = data.keys ?? []
      sshTargets.value = data.targets ?? []
      sshError.value = null
    } catch (e) {
      sshError.value = (e as Error).message
    } finally {
      sshLoading.value = false
    }
  }

  async function generateSshKey(name: string) {
    await api('/api/ssh/keys/generate', { method: 'POST', body: { name } })
    await refreshSsh()
  }
  async function importSshKey(name: string, private_key: string, passphrase?: string | null) {
    await api('/api/ssh/keys/import', { method: 'POST', body: { name, private_key, passphrase: passphrase || null } })
    await refreshSsh()
  }
  async function deleteSshKey(id: number) {
    await api(`/api/ssh/keys/${id}`, { method: 'DELETE' })
    await refreshSsh()
  }
  async function createSshTarget(body: Record<string, unknown>) {
    await api('/api/ssh/targets', { method: 'POST', body })
    await refreshSsh()
  }
  async function deleteSshTarget(id: number) {
    await api(`/api/ssh/targets/${id}`, { method: 'DELETE' })
    await refreshSsh()
  }
  async function setDefaultSshTarget(id: number) {
    await api(`/api/ssh/targets/${id}/default`, { method: 'POST', body: {} })
    await refreshSsh()
  }
  async function testSshTarget(id: number): Promise<SshTestResult> {
    return api<SshTestResult>(`/api/ssh/targets/${id}/test`, { method: 'POST', body: {} })
  }
  async function scanHostKey(target: string, port?: number | null) {
    return api<{ known_host?: string; host?: string; port?: number }>('/api/ssh/host-key/scan', { method: 'POST', body: { target, port: port ?? null } })
  }
  async function pinSshTarget(id: number, knownHost: string) {
    await api(`/api/ssh/targets/${id}/pin`, { method: 'POST', body: { known_host: knownHost } })
    await refreshSsh()
  }
  async function clearSshPin(id: number) {
    await api(`/api/ssh/targets/${id}/pin`, { method: 'DELETE' })
    await refreshSsh()
  }

  // Config
  const configToml = ref('')
  const configPath = ref('')
  const configLoading = ref(false)
  const configError = ref<string | null>(null)

  async function refreshConfig() {
    configLoading.value = true
    try {
      const data = await api<{ toml?: string; path?: string; error?: string }>('/api/config')
      if (data.error) throw new Error(data.error)
      configToml.value = data.toml ?? ''
      configPath.value = data.path ?? ''
      configError.value = null
    } catch (e) {
      configError.value = (e as Error).message
    } finally {
      configLoading.value = false
    }
  }

  async function saveConfig(toml: string) {
    const data = await api<{ ok?: boolean; error?: string }>('/api/config', { method: 'POST', body: { toml } })
    if (data?.error) throw new Error(data.error)
    configToml.value = toml
  }

  async function validateConfig(toml: string) {
    return api<{ valid?: boolean; error?: string; warnings?: string[] }>('/api/config/validate', { method: 'POST', body: { toml } })
  }

  async function loadConfigTemplate() {
    return api<{ toml?: string; error?: string }>('/api/config/template')
  }

  async function restartServer() {
    await api('/api/restart', { method: 'POST' })
  }

  async function deleteAllSessions() {
    await rpc('sessions.clear_all', {})
  }

  // Exec policy (stored in the config file; a restart applies it)
  const execPolicy = ref<ExecPolicy | null>(null)
  async function refreshExecPolicy() {
    await refreshConfig()
    execPolicy.value = readExecPolicy(configToml.value)
    return execPolicy.value
  }
  async function saveExecPolicy(policy: ExecPolicy) {
    let toml = configToml.value || (await api<{ toml?: string }>('/api/config')).toml || ''
    toml = patchToml(toml, 'tools.exec', {
      approval_mode: policy.approvalMode,
      security_level: policy.securityLevel,
    })
    toml = patchToml(toml, 'tools.exec.sandbox', { mode: policy.sandboxMode, backend: policy.backend })
    await saveConfig(toml)
    execPolicy.value = readExecPolicy(toml)
  }

  // Voice
  const voiceProviders = reactive<VoiceProviders>({ tts: [], stt: [] })
  const personas = ref<VoicePersonaResponse[]>([])
  const voxtralReqs = shallowRef<VoxtralRequirements | null>(null)
  const voiceLoading = ref(false)
  const voiceError = ref<string | null>(null)

  /** Asked for at least once: a reconnect then refetches instead of leaving stale empties. */
  const voiceWanted = ref(false)
  const VOICE_TRANSIENT = /not connected|disconnected|connection (?:closed|lost)/i

  async function refreshVoice() {
    voiceWanted.value = true
    voiceLoading.value = true
    try {
      // The first render can beat the WebSocket; wait for the gateway instead of surfacing "not connected".
      if (state.status !== 'connected') await whenConnected()
      const providers = await rpc<VoiceProviders>('voice.providers.all', {})
      voiceProviders.tts = providers?.tts ?? []
      voiceProviders.stt = providers?.stt ?? []
      const list = await rpc<{ personas?: VoicePersonaResponse[] }>('voice.personas.list', {}).catch(() => ({ personas: [] }))
      personas.value = (list.personas ?? []).map((item) => ({
        ...item,
        persona: { ...item.persona, prompt: item.persona.prompt ?? {}, provider_bindings: item.persona.provider_bindings ?? [] },
      }))
      voxtralReqs.value = await rpc<VoxtralRequirements>('voice.config.voxtral_requirements', {}).catch(() => null)
      voiceError.value = null
    } catch (e) {
      const message = (e as Error).message || 'Voice settings unavailable'
      // A dropped socket is a transient state, not an error the user can act on.
      voiceError.value = VOICE_TRANSIENT.test(message) ? null : message
    } finally {
      voiceLoading.value = false
    }
  }
  onReady(() => { if (voiceWanted.value) void refreshVoice() })

  async function toggleVoiceProvider(provider: string, enabled: boolean, type: string) {
    await rpc('voice.provider.toggle', { provider, enabled, type })
    await refreshVoice()
  }

  async function saveVoiceKey(provider: string, apiKey: string, opts: { voice?: string; model?: string; languageCode?: string; baseUrl?: string } = {}) {
    await rpc('voice.config.save_key', {
      provider, api_key: apiKey,
      ...(opts.voice ? { voice: opts.voice, voiceId: opts.voice } : {}),
      ...(opts.model ? { model: opts.model } : {}),
      ...(opts.languageCode ? { languageCode: opts.languageCode } : {}),
      ...(opts.baseUrl ? { baseUrl: opts.baseUrl } : {}),
    })
    await refreshVoice()
  }

  async function saveVoiceSettings(provider: string, opts: { voice?: string; model?: string; languageCode?: string; baseUrl?: string } = {}) {
    await rpc('voice.config.save_settings', {
      provider,
      ...(opts.voice ? { voice: opts.voice, voiceId: opts.voice } : {}),
      ...(opts.model ? { model: opts.model } : {}),
      ...(opts.languageCode ? { languageCode: opts.languageCode } : {}),
      ...(opts.baseUrl ? { baseUrl: opts.baseUrl } : {}),
    })
    await refreshVoice()
  }

  async function testTts(text: string, providerId?: string, personaId?: string) {
    const result = await rpc<{ audio?: string; mimeType?: string; content_type?: string }>('tts.convert', {
      text, ...(providerId ? { provider: providerId } : {}), ...(personaId ? { personaId } : {}),
    })
    if (result?.audio) playAudio(result.audio, result.mimeType || result.content_type || 'audio/mpeg')
    return result
  }

  async function setTtsProvider(provider: string) {
    await rpc('tts.setProvider', { provider })
    await refreshVoice()
  }

  async function createPersona(params: Record<string, unknown>) {
    await rpc('voice.personas.create', params)
    await refreshVoice()
  }
  async function updatePersona(id: string, params: Record<string, unknown>) {
    await rpc('voice.personas.update', { id, ...params })
    await refreshVoice()
  }
  async function deletePersona(id: string) {
    await rpc('voice.personas.delete', { id })
    await refreshVoice()
  }
  async function setActivePersona(id: string | null) {
    await rpc('voice.personas.set_active', { id: id ?? 'none' })
    await refreshVoice()
  }

  // Push notifications (state itself comes from usePush; the server list lives here)
  const pushStatus = shallowRef<PushServerStatus | null>(null)
  const pushLoading = ref(false)
  async function refreshPushStatus() {
    pushLoading.value = true
    try {
      pushStatus.value = await api<PushServerStatus>('/api/push/status')
    } catch {
      pushStatus.value = null
    } finally {
      pushLoading.value = false
    }
  }
  async function testPush() {
    const result = await api<{ sent?: number; targeted?: number; failed?: number; error?: string }>('/api/push/test', { method: 'POST', body: {} })
    await refreshPushStatus()
    return result
  }
  async function removePushSubscription(endpoint: string) {
    await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint } })
    await refreshPushStatus()
  }
  on('push.subscriptions', () => void refreshPushStatus())

  // Remote access
  const remote = reactive<Record<RemoteKind, RemoteState>>({
    tailscale: { status: null, loading: false, error: null, unsupported: false },
    ngrok: { status: null, loading: false, error: null, unsupported: false },
    netbird: { status: null, loading: false, error: null, unsupported: false },
    cloudflare: { status: null, loading: false, error: null, unsupported: false },
  })

  async function loadRemote(kind: RemoteKind) {
    const state = remote[kind]
    state.loading = true
    try {
      state.status = await api<Record<string, any>>(`/api/${kind === 'cloudflare' ? 'cloudflare-tunnel' : kind}/status`)
      state.error = state.status?.error ?? null
      state.unsupported = false
    } catch (e) {
      const status = e instanceof ApiError ? e.status : undefined
      state.unsupported = status === 404
      state.error = state.unsupported ? `${kind} is not enabled in this server build.` : (e as Error).message
      state.status = null
    } finally {
      state.loading = false
    }
  }

  async function configureRemote(kind: RemoteKind, body: Record<string, unknown>) {
    const path = kind === 'cloudflare' ? '/api/cloudflare-tunnel/config' : kind === 'ngrok' ? '/api/ngrok/config' : `/api/${kind}/configure`
    const result = await api<{ error?: string; status?: Record<string, any> }>(path, { method: 'POST', body })
    if (result?.error) throw new Error(result.error)
    return result
  }

  // Files
  const fileEntries = ref<FileEntry[]>([])
  const filesPath = ref('')
  const filesLoading = ref(false)
  const filesError = ref<string | null>(null)

  async function listFiles(path = filesPath.value) {
    filesLoading.value = true
    try {
      const data = await api<FileEntriesResponse>('/api/files/entries', { headers: { 'X-Moltis-File-Path': filePathHeader(path) } })
      fileEntries.value = data.entries ?? []
      filesPath.value = data.path ?? path
      filesError.value = null
    } catch (e) {
      filesError.value = (e as Error).message
    } finally {
      filesLoading.value = false
    }
  }

  async function uploadFile(path: string, file: File, overwrite = false) {
    const headers: Record<string, string> = {
      'Content-Type': file.type || 'application/octet-stream',
      'X-Moltis-File-Path': filePathHeader(path),
    }
    if (overwrite) headers['X-Moltis-Overwrite'] = 'true'
    await api('/api/files/content', { method: 'PUT', body: file, headers })
  }

  async function downloadFile(path: string, name: string) {
    const headers = { 'X-Moltis-File-Path': filePathHeader(path) }
    const response = await fetch('/api/files/content', { headers })
    if (!response.ok) throw new Error(`Could not download ${name} (${response.status})`)
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = name
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function createFolder(path: string) {
    await api('/api/files/directories', { method: 'POST', body: { path } })
    await listFiles()
  }

  async function moveFile(source: string, destination: string, overwrite = false) {
    await api('/api/files/move', { method: 'POST', body: { source, destination, overwrite } })
    await listFiles()
  }

  async function deleteFile(path: string, recursive = false) {
    await api('/api/files/entries', { method: 'DELETE', body: { path, recursive } })
    await listFiles()
  }

  // Data export/import
  function exportUrl({ includeKeys = true, includeMedia = false, includeFiles = false }: DataExportOptions) {
    const params = new URLSearchParams({
      include_provider_keys: String(includeKeys),
      include_media: String(includeMedia),
      include_files: String(includeFiles),
    })
    return `/api/data/export?${params}`
  }

  async function previewImport(file: File, conflict: 'skip' | 'overwrite'): Promise<ImportPreview> {
    return api<ImportPreview>(`/api/data/import/preview?conflict=${conflict}`, { method: 'POST', body: file, headers: { 'Content-Type': 'application/gzip' } })
  }

  async function importArchive(file: File, conflict: 'skip' | 'overwrite'): Promise<ImportPreview> {
    return api<ImportPreview>(`/api/data/import?conflict=${conflict}`, { method: 'POST', body: file, headers: { 'Content-Type': 'application/gzip' } })
  }

  // External imports
  async function detectImport(source: ImportSource): Promise<ImportScan> {
    return rpc<ImportScan>(`${source}.${source === 'openclaw' ? 'scan' : 'detect'}`, {})
  }

  async function runImport(source: ImportSource, selection: Record<string, boolean>): Promise<ImportResult> {
    return rpc<ImportResult>(`${source}.import`, selection)
  }

  // Instrumentation
  const instrumentation = shallowRef<InstrumentationStatus | null>(null)
  const instrumentationLoading = ref(false)
  const instrumentationError = ref<string | null>(null)

  async function refreshInstrumentation() {
    instrumentationLoading.value = true
    try {
      instrumentation.value = await rpc<InstrumentationStatus>('instrumentation.status', {})
      instrumentationError.value = null
    } catch (e) {
      instrumentationError.value = (e as Error).message
    } finally {
      instrumentationLoading.value = false
    }
  }

  async function testInstrumentation(backend: string) {
    return rpc<{ ok?: boolean; error?: string }>('instrumentation.test', { backend })
  }

  // Edge: tools overview (sandbox page)
  const toolsContext = shallowRef<Record<string, any> | null>(null)
  const toolsLoading = ref(false)
  const toolsError = ref<string | null>(null)
  async function refreshTools() {
    toolsLoading.value = true
    try {
      toolsContext.value = await rpc<Record<string, any>>('chat.context', {})
      toolsError.value = null
    } catch (e) {
      toolsError.value = (e as Error).message
    } finally {
      toolsLoading.value = false
    }
  }

  return {
    // identity
    identity, identityLoading, identityError, refreshIdentity, saveIdentity,
    // auth
    auth, passkeys, apiKeys, authSessions, authSessionsSupported, authLoading, authError,
    refreshAuth, changePassword, resetAuth, revokeAuthSession,
    addPasskey, renamePasskey, deletePasskey, createApiKey, deleteApiKey,
    // vault
    vaultStatus, vaultBusy, vaultError, vaultAction,
    // env
    envVars, envLoading, envError, refreshEnv, saveEnv, deleteEnv,
    // ssh
    sshKeys, sshTargets, sshLoading, sshError, refreshSsh,
    generateSshKey, importSshKey, deleteSshKey, createSshTarget, deleteSshTarget,
    setDefaultSshTarget, testSshTarget, scanHostKey, pinSshTarget, clearSshPin,
    // config / exec
    configToml, configPath, configLoading, configError, refreshConfig, saveConfig, validateConfig,
    loadConfigTemplate, restartServer, deleteAllSessions,
    execPolicy, refreshExecPolicy, saveExecPolicy,
    // voice
    voiceProviders, personas, voxtralReqs, voiceLoading, voiceError, refreshVoice,
    toggleVoiceProvider, saveVoiceKey, saveVoiceSettings, testTts, setTtsProvider,
    createPersona, updatePersona, deletePersona, setActivePersona,
    // push
    pushStatus, pushLoading, refreshPushStatus, testPush, removePushSubscription,
    // remote
    remote, loadRemote, configureRemote,
    // files
    fileEntries, filesPath, filesLoading, filesError, listFiles, uploadFile, downloadFile,
    createFolder, moveFile, deleteFile,
    // data
    exportUrl, previewImport, importArchive,
    // imports
    detectImport, runImport,
    // instrumentation
    instrumentation, instrumentationLoading, instrumentationError, refreshInstrumentation, testInstrumentation,
    // tools
    toolsContext, toolsLoading, toolsError, refreshTools,
    // flags
    gon,
    refreshGon,
  }
})
