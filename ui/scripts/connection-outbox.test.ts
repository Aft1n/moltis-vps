// Connection UX timing rules: short blips stay silent, offline/queued prompts survive and flush once.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConnectionIndicator, RECONNECT_GRACE_MS } from '../app/utils/connectionIndicator.ts'
import { flushOutbox, readOutbox, shouldQueueSend, writeOutbox, outboxBackoffMs, type OutboxItem, type OutboxStorage } from '../app/utils/outbox.ts'
import { dedupeAgainstServer, findOutboxBubble, markOutboxSent, outboxBubble } from '../app/utils/outboxMessages.ts'

const connected = { status: 'connected', everConnected: true, online: true } as const
const down = { status: 'reconnecting', everConnected: true, online: true } as const

function storage(): OutboxStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v) } }
}

function item(patch: Partial<OutboxItem> = {}): OutboxItem {
  return { clientId: 'c1', sessionKey: 'main', text: 'hello', createdAt: 1000, attempts: 0, ...patch }
}

function indicator() {
  const views: string[] = []
  const gate = createConnectionIndicator({ emit: (v) => views.push(v) })
  return { views, gate }
}

test('3.9 s blip never shows the reconnecting banner', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { views, gate } = indicator()
  gate.update(connected)
  gate.update(down)
  t.mock.timers.tick(3900)
  gate.update(connected)
  t.mock.timers.tick(10_000)
  assert.deepEqual(views, [])
})

test('4.1 s disconnect shows exactly one banner and hides instantly on reconnect', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { views, gate } = indicator()
  gate.update(connected)
  gate.update(down)
  t.mock.timers.tick(RECONNECT_GRACE_MS + 100)
  assert.equal(views.filter((v) => v === 'reconnecting').length, 1)
  gate.update(connected)
  assert.equal(views.at(-1), 'hidden')
  assert.equal(views.filter((v) => v === 'hidden').length, 1)
})

test('boot and auth bootstrap stay quiet', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { views, gate } = indicator()
  gate.update({ status: 'connect' as 'connecting', everConnected: false, online: true })
  gate.update({ status: 'connecting', everConnected: false, online: true })
  gate.update({ status: 'reconnecting', everConnected: false, online: true })
  t.mock.timers.tick(10_000)
  assert.deepEqual(views, [])
  gate.update(connected)
  t.mock.timers.tick(10_000)
  assert.deepEqual(views, [])
})

test('real offline is immediate and single; repeated updates never duplicate', () => {
  const { views, gate } = indicator()
  gate.update({ ...connected, online: false })
  gate.update({ ...down, online: false })
  gate.update({ ...connected, online: false })
  assert.deepEqual(views, ['offline'])
  gate.update(connected)
  assert.deepEqual(views, ['offline', 'hidden'])
})

test('ended session shows once and never stacks with reconnecting', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { views, gate } = indicator()
  gate.update(connected)
  gate.update(down)
  t.mock.timers.tick(2000)
  gate.update({ status: 'unauthorized', everConnected: true, online: true })
  gate.update({ status: 'unauthorized', everConnected: true, online: true })
  t.mock.timers.tick(10_000)
  assert.deepEqual(views, ['unauthorized'])
})

test('offline with a connected socket queues instead of sending', () => {
  // The live failure: navigator.onLine=false while the WebSocket still reported 'connected'.
  assert.equal(shouldQueueSend('connected', true), true)
  assert.equal(shouldQueueSend('connected', false), false)
  assert.equal(shouldQueueSend('reconnecting', false), true)
  assert.equal(shouldQueueSend('connecting', true), true)
  assert.equal(shouldQueueSend('unauthorized', true), false)
})

test('successful flush sends exactly once and empties the queue', async () => {
  const items: OutboxItem[] = [item()]
  let sends = 0
  let ready = false
  let now = 0
  const deps = {
    isReady: () => ready,
    send: async () => { sends += 1; return 'sent' as const },
    save: () => {},
    now: () => now,
  }
  await flushOutbox(items, deps) // offline: nothing leaves
  assert.equal(sends, 0)
  ready = true
  now = 2000
  await flushOutbox(items, deps)
  assert.equal(sends, 1)
  assert.equal(items.length, 0)
  await flushOutbox(items, deps)
  assert.equal(sends, 1)
})

test('reload restores the versioned queue', () => {
  const s = storage()
  const items = [item({ text: 'survive reload' })]
  writeOutbox(items, s)
  assert.equal(JSON.parse(s.data.get('moltis:outbox:v1')!).v, 1)
  assert.deepEqual(readOutbox(s).map((i) => i.text), ['survive reload'])
  s.data.set('moltis:outbox:v1', '{not json')
  assert.deepEqual(readOutbox(s), [])
})

test('send failure keeps the item and the second flush does not duplicate', async () => {
  const items: OutboxItem[] = [item()]
  const sends: OutboxItem[] = []
  let ready = true
  let now = 0
  let outcome: 'sent' | 'retry' = 'retry'
  const deps = {
    isReady: () => ready,
    send: async (i: OutboxItem) => { sends.push(i); return outcome },
    save: () => {},
    now: () => now,
  }
  await flushOutbox(items, deps)
  assert.equal(items.length, 1)
  assert.equal(items[0]!.attempts, 1)
  assert.equal(sends.length, 1)
  await flushOutbox(items, deps) // inside the backoff window
  assert.equal(sends.length, 1)
  now = outboxBackoffMs(1) + 1
  outcome = 'sent'
  await flushOutbox(items, deps)
  assert.equal(sends.length, 2)
  assert.equal(items.length, 0)
})

test('a new offline chat creates its session once, then sends', async () => {
  const items: OutboxItem[] = [item({ clientId: 'new1', sessionKey: 'session:abc', newSession: true })]
  let created = 0
  let sends = 0
  const deps = {
    isReady: () => true,
    ensureSession: async () => { created += 1 },
    send: async () => { sends += 1; return 'sent' as const },
    save: () => {},
    now: () => 0,
  }
  await flushOutbox(items, deps)
  assert.equal(created, 1)
  assert.equal(sends, 1)
  assert.equal(items.length, 0)
})

test('offline reload restores one bubble per queued item', () => {
  const s = storage()
  writeOutbox([item({ clientId: 'q1', text: 'draft while offline' })], s)
  const restored = readOutbox(s)
  const messages: ReturnType<typeof outboxBubble>[] = []
  for (const i of restored) {
    if (!findOutboxBubble(messages, i.clientId)) messages.push(outboxBubble(i))
  }
  assert.equal(messages.length, 1)
  assert.equal(messages[0]!.id, 'q1')
  assert.equal(messages[0]!.queued, true)
  // A second load (reopen, HMR) must not add a copy.
  for (const i of restored) {
    if (!findOutboxBubble(messages, i.clientId)) messages.push(outboxBubble(i))
  }
  assert.equal(messages.length, 1)
})

test('server ack leaves exactly one message and clears the queued status', () => {
  const bubble = outboxBubble({ clientId: 'q2', text: 'one prompt', createdAt: 1000, seq: 7 })
  const messages: (typeof bubble & { runId?: string })[] = [bubble]
  markOutboxSent(bubble)
  bubble.runId = 'run-7'
  messages[0] = bubble
  const server = [{ id: 'srv-1', role: 'user', text: 'one prompt', createdAt: 1000, seq: 7, runId: 'run-7' }]
  // The live bubble was converted, not duplicated; a history merge keeps only the server copy.
  const merged = [...server, ...dedupeAgainstServer(messages, server)]
  assert.equal(merged.filter((m) => m.text === 'one prompt').length, 1)
  assert.equal(bubble.queued, false)
  assert.equal(bubble.outboxId, undefined)
})

test('history merge drops a queued bubble the server already has by seq', () => {
  const bubble = outboxBubble({ clientId: 'q3', text: 'hello', createdAt: 10, seq: 3 })
  const server = [{ id: 'srv-3', role: 'user', text: 'hello', createdAt: 10, seq: 3 }]
  assert.deepEqual(dedupeAgainstServer([bubble], server), [])
  assert.equal(dedupeAgainstServer([bubble], [{ id: 'srv-4', role: 'user', text: 'other', createdAt: 11, seq: 4 }]).length, 1)
})

test('reconnect at 2 s: no banner, one send; at 4.2 s: banner, then send', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // 2 s: the socket was only briefly away, so nothing is announced but the queue still drains.
  const { views, gate } = indicator()
  gate.update(connected)
  gate.update(down)
  t.mock.timers.tick(2000)
  const sends: string[] = []
  const items: OutboxItem[] = [item()]
  await flushOutbox(items, {
    isReady: () => true,
    send: async (i) => { sends.push(i.clientId); return 'sent' as const },
    save: () => {},
  })
  gate.update(connected)
  assert.deepEqual(views, [])
  assert.deepEqual(sends, ['c1'])

  // 4.2 s: the banner is up first, then the queued prompt goes out.
  const late = indicator()
  late.gate.update(connected)
  late.gate.update(down)
  t.mock.timers.tick(4200)
  assert.deepEqual(late.views, ['reconnecting'])
  const lateSends: string[] = []
  const lateItems: OutboxItem[] = [item({ clientId: 'c2' })]
  await flushOutbox(lateItems, {
    isReady: () => true,
    send: async (i) => { lateSends.push(i.clientId); return 'sent' as const },
    save: () => {},
  })
  late.gate.update(connected)
  assert.deepEqual(lateSends, ['c2'])
  assert.deepEqual(late.views, ['reconnecting', 'hidden'])
})
