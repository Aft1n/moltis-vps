// Deterministic checks for the voice provider chains. Run: bun scripts/voice-chain-check.ts
import assert from 'node:assert/strict'
import {
  MAX_SERVER_FALLBACKS, ON_DEVICE, VoiceFailover, isVoiceRetryable, orderVoiceChain, readSttChain, readTtsChain,
  ttsAttempts, writeSttChain, writeTtsChain,
  type VoiceProvider,
} from '../app/utils/voice-chain.ts'

// localStorage is read lazily; stub it before touching read*.
const kv = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => kv.get(k) ?? null,
    setItem: (k: string, v: string) => void kv.set(k, String(v)),
    removeItem: (k: string) => void kv.delete(k),
  },
})

const P = (id: string, extra: Partial<VoiceProvider> = {}): VoiceProvider => ({
  id, label: id.toUpperCase(), configured: true, local: false, enabled: true, preferred: false, ...extra,
})
const ids = (chain: VoiceProvider[]) => chain.map((p) => p.id)

const providers = [P('b'), P('a', { preferred: true, local: true }), P('c'), P('d'), P('off', { enabled: false })]

// Defaults: pinned first, other configured providers next, max 2 server fallbacks, On-device last.
assert.deepEqual(ids(orderVoiceChain(providers, [])), ['a', 'b', 'c', 'device'])
assert.deepEqual(ids(orderVoiceChain(providers, ['b', 'a'])), ['b', 'a', 'c', 'device'])
assert.deepEqual(ids(orderVoiceChain(providers, ['missing', 'b'])), ['b', 'a', 'c', 'device'])
assert.deepEqual(ids(orderVoiceChain([], [])), ['device'])
assert.equal(orderVoiceChain(providers, []).at(-1)!.device, true)
assert.equal(orderVoiceChain(providers, []).filter((p) => !p.device).length, MAX_SERVER_FALLBACKS + 1)

// Raw provider normalization + stored order (device is never persisted).
const raw = [
  { id: 'openai-tts', name: 'OpenAI TTS', available: true, preferred: true, category: 'cloud' },
  { id: 'piper', name: 'Piper', available: true, category: 'local' },
  { id: 'coqui', name: 'Coqui', available: false },
]
writeTtsChain(['piper', 'openai-tts', 'device', 'bogus', 'piper'])
assert.deepEqual(ids(readTtsChain(raw)), ['piper', 'openai-tts', 'device'])
kv.clear()
assert.deepEqual(ids(readTtsChain(raw)), ['openai-tts', 'piper', 'device'])
assert.deepEqual(ids(ttsAttempts([])), ['device'])

writeSttChain(['groq'])
assert.deepEqual(ids(readSttChain([{ id: 'whisper', available: true, preferred: true }, { id: 'groq', available: true }])), ['groq', 'whisper', 'device'])

// Retryability: provider/transport errors retry; user aborts and bad audio do not.
for (const text of ['TTS synthesis failed: 500', 'request timeout', '401 unauthorized', 'provider 503', 'connection refused']) {
  assert.equal(isVoiceRetryable(text), true, text)
}
for (const text of ['user aborted', 'operation cancelled', 'No speech detected', 'invalid audio', 'audio too large']) {
  assert.equal(isVoiceRetryable(text), false, text)
}
assert.equal(isVoiceRetryable(undefined), true)

// Failover: primary once, at most 2 server fallbacks, then On-device once, no repeats.
const chain = orderVoiceChain([P('a', { preferred: true }), P('b'), P('c'), P('x')], [])
const failover = new VoiceFailover(chain)
const seen: string[] = []
let provider = failover.start()
if (provider) seen.push(provider.id)
for (const error of ['500', '503', 'timeout']) {
  provider = failover.nextProvider(error)
  if (provider) seen.push(provider.id)
}
assert.deepEqual(seen, ['a', 'b', 'c', 'device'])
assert.equal(failover.attempts, 4)
assert.equal(failover.nextProvider('500'), null)

// Auth still moves on; non-retryable errors stop immediately.
const auth = new VoiceFailover(orderVoiceChain([P('a', { preferred: true }), P('b')], []))
assert.equal(auth.start()!.id, 'a')
assert.equal(auth.nextProvider('401 unauthorized')!.id, 'b')
assert.equal(auth.nextProvider('user aborted'), null)

// A failed first provider is never handed out again.
const noRepeat = new VoiceFailover(orderVoiceChain([P('a', { preferred: true }), P('b')], []))
noRepeat.start()
assert.equal(noRepeat.nextProvider('502')!.id, 'b')
assert.equal(noRepeat.nextProvider('502')!.id, 'device')
assert.equal(noRepeat.nextProvider('502'), null)

console.log('\nchain defaults:', 'a (preferred) → b → c → ' + ON_DEVICE.label)
console.log('stored order:  b → a → c → On-device')
console.log('attempts:      primary a → b → c → On-device; 2 server fallbacks max')
console.log('retryable:     500/timeout/401/503/connection → yes; abort/no-speech/invalid-audio → no')
console.log('device:        implicit, final, never duplicated')
console.log('\n✓ voice-chain self-check passed')
