// No-network proof: talking mode's outgoing chat.send has no reasoning suffix.
// Stubs the gateway's rpc(), then drives the real Pinia chat store the composable uses.
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { moltis } from '~/core/rpc'
import { useChatStore } from '~/stores/chat'
import { withoutReasoning } from '../app/utils/voice-state.ts'

// Bun has no browser storage or Nuxt auto-imports; stub the few the stores touch at setup.
const kv = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => kv.get(k) ?? null,
    setItem: (k: string, v: string) => void kv.set(k, String(v)),
    removeItem: (k: string) => void kv.delete(k),
  },
  getCurrentScope: () => null,
  onScopeDispose: () => {},
  // connection.ts relies on Nuxt's auto-imported reactivity helpers.
  ref,
  computed,
  reactive,
  shallowRef,
  watch,
})

const sent: Array<{ method: string; params: Record<string, unknown> }> = []
// The chat store binds moltis.rpc at setup; replacing it here is the fake WS.
moltis.rpc = async (method: string, params: Record<string, unknown>) => {
  sent.push({ method, params })
  return { ok: true, runId: 'run-test', queued: false }
}

Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true })
moltis.state.status = 'connected'
moltis.state.everConnected = true
setActivePinia(createPinia())
const chat = useChatStore()

const REASONING = 'custom-opendesign::deepseek-v4.1-flash-eco@reasoning-high'
const BASE = 'custom-opendesign::deepseek-v4.1-flash-eco'

assert.equal(withoutReasoning(REASONING), BASE)
assert.equal(withoutReasoning('openai::gpt-5.6@reasoning-minimal'), 'openai::gpt-5.6')
assert.equal(withoutReasoning(BASE), BASE)

// Normal chat keeps the selected reasoning variant.
await chat.setModel(REASONING, 'main')
await chat.send({ text: 'normal turn', sessionKey: 'main', model: REASONING })
const normal = sent.at(-1)!.params
assert.equal(normal.model, REASONING)
for (const call of sent.filter((c) => c.method === 'chat.send')) {
  assert.equal(call.params._input_medium, 'text')
  assert.equal('_audio_filename' in call.params, false)
  assert.equal('_stt_provider' in call.params, false)
}

// Talking mode passes the base id for this one send only.
await chat.send({ text: 'voice turn', sessionKey: 'main', model: withoutReasoning(REASONING) })
const voice = sent.at(-1)!.params
assert.equal(voice.model, BASE)
assert.equal(String(voice.model).includes('@reasoning'), false)
assert.equal(chat.model, REASONING, 'the session model is not rewritten by the voice send')

// The talking-mode steer path: a run is in flight when the user barges in.
chat.statuses['main']!.replying = true
chat.statuses['main']!.runId = 'old-run'
await chat.steer({ text: 'actually, do this instead', sessionKey: 'main', model: withoutReasoning(REASONING) })
const aborted = sent.findLast((c) => c.method === 'chat.abort')
const steered = sent.at(-1)!
assert.ok(aborted)
assert.equal(steered.method, 'chat.send')
assert.equal(steered.params.model, BASE)

console.log(JSON.stringify({ normal: normal.model, voice: voice.model, steer: steered.params.model, sessionModel: chat.model }, null, 2))
console.log('\n✓ voice-send check passed: talking-mode chat.send carries no @reasoning suffix')
