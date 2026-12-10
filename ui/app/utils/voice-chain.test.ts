// Active-first defaults for the voice chains. No stored order means the server's active provider leads.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeActiveVoiceId, orderVoiceChain, toVoiceProvider, type VoiceProvider } from './voice-chain.ts'

const raw = [
  { id: 'whisper', name: 'OpenAI Whisper', category: 'cloud', available: true, enabled: true },
  { id: 'deepgram', name: 'Deepgram', category: 'cloud', available: true, enabled: true },
  { id: 'whisper-local', name: 'Whisper (Local)', category: 'local', available: true, enabled: true },
]
const providers: VoiceProvider[] = raw.map((p) => toVoiceProvider(p)!)

test('fresh chain puts the server-active provider first', () => {
  const chain = orderVoiceChain(providers, [], 2, 'whisper-local')
  assert.deepEqual(chain.map((p) => p.id), ['whisper-local', 'whisper', 'deepgram', 'device'])
})

test('stored order wins over the active provider', () => {
  const chain = orderVoiceChain(providers, ['deepgram'], 2, 'whisper-local')
  assert.deepEqual(chain.map((p) => p.id), ['deepgram', 'whisper', 'whisper-local', 'device'])
})

test('config protocol ids normalize to provider engine ids', () => {
  assert.equal(normalizeActiveVoiceId('tts', 'openai'), 'openai-tts')
  assert.equal(normalizeActiveVoiceId('tts', 'google-tts'), 'google-tts')
  assert.equal(normalizeActiveVoiceId('stt', 'elevenlabs'), 'elevenlabs-stt')
  assert.equal(normalizeActiveVoiceId('stt', null), null)
})

test('unusable providers never enter the chain', () => {
  const mixed: VoiceProvider[] = [
    ...providers,
    toVoiceProvider({ id: 'groq', name: 'Groq', available: false, enabled: true })!,
    toVoiceProvider({ id: 'piper', name: 'Piper', available: true, enabled: false })!,
  ]
  const chain = orderVoiceChain(mixed, [], 2, 'whisper-local')
  assert.deepEqual(chain.map((p) => p.id), ['whisper-local', 'whisper', 'deepgram', 'device'])
})

test('primary plus at most two server fallbacks', () => {
  const four = ['a', 'b', 'c', 'd'].map((id) => toVoiceProvider({ id, name: id, available: true })!)
  const chain = orderVoiceChain(four, [], 2, 'd')
  assert.deepEqual(chain.map((p) => p.id), ['d', 'a', 'b', 'device'])
})
