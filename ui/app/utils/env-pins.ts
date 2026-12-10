// Providers pinned by this deployment's compose env. The gateway payload has no env/managed flag
// (VoiceProviderInfo: crates/gateway/src/methods/voice.rs:316-346), so mirror the pins here.
// Remove an entry when its `MOLTIS_*` variable leaves docker-compose.yml.
export const ENV_PINNED_VOICE: Record<string, Record<string, true>> = {
  tts: { 'openai-tts': true },
  stt: { 'whisper-local': true },
}

export const ENV_PINNED_LLM_PROVIDERS: Record<string, true> = {
  'custom-opendesign': true,
}

export const isVoiceEnvPinned = (type: string | undefined, id: string) => ENV_PINNED_VOICE[type || 'tts']?.[id] === true
