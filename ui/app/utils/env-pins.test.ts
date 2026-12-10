// Registry mirror of the compose env pins. If a `MOLTIS_*` pin leaves docker-compose.yml, this
// test fails on purpose: the UI would keep locking a provider that is no longer pinned.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ENV_PINNED_LLM_PROVIDERS, ENV_PINNED_VOICE, isVoiceEnvPinned } from './env-pins.ts'

test('compose-pinned voice providers are locked by id', () => {
  assert.equal(isVoiceEnvPinned('tts', 'openai-tts'), true)
  assert.equal(isVoiceEnvPinned('stt', 'whisper-local'), true)
  assert.equal(ENV_PINNED_VOICE.tts?.['openai-tts'], true)
  assert.equal(ENV_PINNED_VOICE.stt?.['whisper-local'], true)
})

test('unpinned providers stay toggleable', () => {
  assert.equal(isVoiceEnvPinned('tts', 'elevenlabs'), false)
  assert.equal(isVoiceEnvPinned('tts', 'piper'), false)
  assert.equal(isVoiceEnvPinned('stt', 'groq'), false)
  assert.equal(isVoiceEnvPinned('stt', 'whisper'), false)
  assert.equal(isVoiceEnvPinned(undefined, 'openai-tts'), true)
})

test('custom-opendesign is the only env-pinned LLM provider', () => {
  assert.deepEqual(Object.keys(ENV_PINNED_LLM_PROVIDERS), ['custom-opendesign'])
})
