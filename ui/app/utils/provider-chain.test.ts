// Harness for the provider chain: order persistence, model mapping and the failover loop.
// Runs on Node's built-in test runner: `node --test app/utils/provider-chain.test.ts`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ChainFailover, MAX_FALLBACKS, modelFamily, orderChain, pickModel, readChain, retryThroughChain, writeChain,
  type ChainEntry, type ModelRef,
} from './provider-chain.ts'

const models: ModelRef[] = [
  { id: 'primus::deepseek-v4.1-flash', provider: 'primus', displayName: 'DeepSeek Flash' },
  { id: 'backup::deepseek-v4.1-pro', provider: 'backup', displayName: 'DeepSeek Pro' },
  { id: 'backup::gpt-6-luna', provider: 'backup', displayName: 'Luna' },
  { id: 'tertiary::glm-5.4', provider: 'tertiary', displayName: 'GLM' },
  { id: 'tertiary::qwen-4', provider: 'tertiary', displayName: 'Qwen', disabled: true },
]

const chain: ChainEntry[] = [
  { provider: 'primus', model: 'primus::deepseek-v4.1-flash' },
  { provider: 'backup', model: null },
  { provider: 'tertiary', model: null },
]

test('orderChain keeps the saved order and appends new providers', () => {
  const providers = [{ name: 'primus', model: 'p::a' }, { name: 'backup' }, { name: 'tertiary' }, { name: 'fresh' }]
  const ordered = orderChain([{ provider: 'tertiary', model: 't::1' }, { provider: 'gone', model: null }], providers)
  assert.deepEqual(ordered.map((e) => e.provider), ['tertiary', 'primus', 'backup', 'fresh'])
  assert.equal(ordered[0]!.model, 't::1')
})

test('pickModel maps by family, then falls back to the first enabled model', () => {
  assert.equal(pickModel('backup', null, models, 'primus::deepseek-v4.1-flash@reasoning-high'), 'backup::deepseek-v4.1-pro')
  assert.equal(pickModel('tertiary', null, models, 'primus::deepseek-v4.1-flash'), 'tertiary::glm-5.4')
  assert.equal(pickModel('missing', null, models), null)
  assert.equal(modelFamily('backup::gpt-6-luna'), 'gpt')
})

test('readChain/writeChain round-trip through localStorage', () => {
  const store = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage
  writeChain(chain)
  assert.deepEqual(readChain(), chain)
  store.set('moltis:provider-chain', '{not json')
  assert.deepEqual(readChain(), [])
})

test('fake gateway: primary 500 is retried once on the fallback, note emitted, message arrives', async () => {
  const failover = new ChainFailover({ chain, models })
  failover.start('primus', 'primus::deepseek-v4.1-flash')
  const notes: string[] = []
  const sent: string[] = []
  const accepted = await retryThroughChain({
    failover,
    error: { type: 'server_error', detail: '500 internal server error' },
    note: (msg) => notes.push(msg),
    resend: async (target) => {
      sent.push(target.model)
      return target.model === 'backup::deepseek-v4.1-pro' // fallback answers 200
    },
  })
  assert.equal(accepted, true)
  assert.deepEqual(sent, ['backup::deepseek-v4.1-pro'])
  assert.deepEqual(notes, ['primus unavailable — switched to backup'])
})

test('fake gateway: aborts and validation errors never resend', async () => {
  const failover = new ChainFailover({ chain, models })
  failover.start('primus', null)
  let sends = 0
  const retried = await retryThroughChain({
    failover, error: { type: 'aborted', detail: 'Aborted by user' }, note: () => {}, resend: async () => { sends++; return true },
  })
  assert.equal(retried, false)
  assert.equal(sends, 0)
  const invalid = await retryThroughChain({
    failover, error: { type: 'api_error', detail: 'Invalid request: too large' }, note: () => {}, resend: async () => { sends++; return true },
  })
  assert.equal(invalid, false)
  assert.equal(sends, 0)
})

test('fake gateway: all providers fail → at most MAX_FALLBACKS switches, then false', async () => {
  const failover = new ChainFailover({ chain, models })
  failover.start('primus', null)
  let sends = 0
  const first = await retryThroughChain({ failover, error: { type: 'server_error' }, note: () => {}, resend: async () => { sends++; return false } })
  const second = await retryThroughChain({ failover, error: { type: 'server_error' }, note: () => {}, resend: async () => { sends++; return false } })
  const third = await retryThroughChain({ failover, error: { type: 'server_error' }, note: () => {}, resend: async () => { sends++; return false } })
  assert.equal(first, false)
  assert.equal(second, false)
  assert.equal(third, false)
  assert.equal(sends, MAX_FALLBACKS)
  assert.equal(failover.attempts, MAX_FALLBACKS)
  assert.equal(failover.onError({ type: 'server_error' }), null)
})

test('single-provider chain never retries itself', () => {
  const failover = new ChainFailover({ chain: [{ provider: 'solo', model: 'solo::m' }], models: [{ id: 'solo::m', provider: 'solo' }] })
  failover.start('solo', 'solo::m')
  assert.equal(failover.onError({ type: 'server_error' }), null)
})
