// Voice endpoint helpers: which host a provider really talks to, read from the provider list or moltis.toml.
export interface VoiceProviderLike { category?: string; name?: string }

export function hostOf(endpoint: string): string {
  try { return new URL(endpoint.includes('://') ? endpoint : `http://${endpoint}`).hostname } catch { return endpoint }
}

/** A local sidecar host (`tts`, `stt`, `localhost`, `127.0.0.1`, `*.local`) or a provider flagged local. */
export function isLocalVoiceEndpoint(provider: VoiceProviderLike | undefined, endpoint: string | null): boolean {
  if (provider?.category === 'local' || (provider?.name ?? '').includes('Local')) return true
  if (!endpoint) return false
  const host = hostOf(endpoint).toLowerCase()
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || !host.includes('.') || host.endsWith('.local')
}

/** TOML section(s) a provider id maps to, e.g. `openai` -> voice.tts.openai. */
export function voiceConfigSections(kind: 'tts' | 'stt', id: string): string[] {
  const base = id.toLowerCase()
  const snake = base.replace(/-/g, '_')
  return [`voice.${kind}.${base}`, `voice.${kind}.${snake}`, `voice.${kind}.${snake.replace(/_/g, '')}`]
}

/** Endpoint from moltis.toml: `[voice.tts.openai] base_url = "…"`, `[voice.stt.whisper_local] endpoint = "…"`. */
export function tomlVoiceEndpoint(toml: string, sections: string[], keys: string[]): string | null {
  let active = false
  for (const raw of toml.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const header = line.match(/^\[([^\]]+)\]$/)
    if (header) { active = sections.includes(header[1]!.trim().toLowerCase()); continue }
    if (!active) continue
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*=\s*"([^"]*)"/) ?? line.match(/^([A-Za-z0-9_-]+)\s*=\s*'([^']*)'/)
    if (kv && keys.includes(kv[1]!.toLowerCase())) return kv[2] || null
  }
  return null
}

/** Display name: `openai` pointing at a local sidecar is an OpenAI-compatible server, not the cloud. */
export function voiceDisplayName(providerId: string, providerName: string, local: boolean): string {
  return local && /openai/i.test(`${providerId} ${providerName}`) ? 'OpenAI-compatible server' : providerName
}
