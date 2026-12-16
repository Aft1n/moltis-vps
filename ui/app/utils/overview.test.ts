import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { genBlockId } from '../composables/useGenResolved.ts'
import { parseGenUi } from './genui.ts'
import type { ChatMessage, ChatRole, ChatToolCall } from '../api/chat.ts'
import type { OverviewInput } from './overview.ts'

// overview.ts uses Nuxt's `~/` alias; resolve it here so plain `node --test` can import it unchanged.
// Nuxt's `~` is srcDir (app/), one level above this test file.
const ROOT = new URL('../', import.meta.url)
registerHooks({
  resolve(spec: string, context: object, next: (spec: string, context: object) => unknown) {
    return spec.startsWith('~/')
      ? next(new URL(`${spec.slice(2)}.ts`, ROOT).href, context)
      : next(spec, context)
  },
} as unknown as Parameters<typeof registerHooks>[0])
// Must be dynamic: a static import is hoisted and evaluated before the hook above can map `~/`.
const { deriveOverview } = await import('./overview.ts')

const NOW = 1_700_000_000_000

function msg(id: string, role: ChatRole, createdAt: number, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id, role, text: '', createdAt, ...extra }
}

function toolMsg(
  id: string,
  createdAt: number,
  tool: Partial<ChatToolCall> & Pick<ChatToolCall, 'name'>,
): ChatMessage {
  return msg(id, 'tool', createdAt, {
    tool: { id: `${id}:call`, args: {}, summary: '', status: 'ok', ...tool },
  })
}

function call(messages: ChatMessage[], extra: Partial<OverviewInput> = {}) {
  return deriveOverview({
    sessionKey: 'chat-1',
    messages,
    status: { replying: false, thinking: false },
    approvals: [],
    queued: 0,
    agentAt: () => 'main',
    isResolved: () => false,
    now: NOW,
    ...extra,
  })
}

const uiFence = (blocks: unknown[]) => `\n\n\`\`\`ui\n${JSON.stringify({ blocks })}\n\`\`\`\n`

const assistantWithCards = (id: string, at: number, blocks: unknown[]) =>
  msg(id, 'assistant', at, { text: `Have a look.${uiFence(blocks)}` })

const cardId = (block: unknown) => genBlockId('chat-1', parseGenUi(JSON.stringify({ blocks: [block] }))[0]!)

// ── turns ───────────────────────────────────────────────────────────────────

test('each prompt owns its steps and turns are newest first', () => {
  const messages = [
    msg('u1', 'user', 1, { text: 'First ask' }),
    toolMsg('t1', 2, { name: 'web_search', summary: 'Searched the web' }),
    msg('a1', 'assistant', 3, { text: 'First answer' }),
    msg('compact', 'user', 4, { compact: { mode: 'auto' } }),
    msg('u2', 'user', 5, { text: 'Second ask' }),
    toolMsg('t2', 6, { name: 'Read', summary: 'Read b.ts' }),
    msg('a2', 'assistant', 7, { text: 'Second answer' }),
  ]
  const out = call(messages, { now: 8 })
  assert.deepEqual(out.turns.map((t) => t.ask), ['Second ask', 'First ask'])
  assert.equal(out.turns[0]!.msgId, 'u2')
  assert.deepEqual(out.turns[0]!.steps.map((s) => s.label), ['Read b.ts'])
  assert.deepEqual(out.turns[1]!.steps.map((s) => s.label), ['Searched the web'])
  assert.equal(out.turns[0]!.reply, 'Second answer')
})

test('routine prompt turns show a compact label instead of the full prompt', () => {
  const messages = [
    msg('u1', 'user', 1, { text: 'FILTER RULES ... full routine prompt ... AFTERWARDS', routinePrompt: { kind: 'prompt', routineName: 'Tank scan' } }),
    msg('a1', 'assistant', 2, { text: 'Nothing new today.' }),
  ]
  const out = call(messages, { sessionKey: 'cron:routine-solis', now: 3 })
  assert.equal(out.turns[0]?.ask, 'Routine ran · Tank scan')
  assert.equal(out.guide.wrapup?.ask, 'Routine ran · Tank scan')
  assert.equal(out.guide.wrapup?.reply, 'Nothing new today.')
})

test('consecutive identical steps merge; a different label or status does not', () => {
  const messages = [
    msg('u', 'user', 1, { text: 'Do it' }),
    toolMsg('t1', 2, { name: 'Read', summary: 'Read a.ts' }),
    toolMsg('t2', 3, { name: 'Read', summary: 'Read a.ts' }),
    toolMsg('t3', 4, { name: 'Read', summary: 'Read a.ts', status: 'error' }),
    toolMsg('t4', 5, { name: 'Grep', summary: 'Searched files' }),
  ]
  const out = call(messages)
  assert.deepEqual(out.turns[0]!.steps.map((s) => [s.label, s.status, s.count]), [
    ['Read a.ts', 'ok', 2],
    ['Read a.ts', 'error', 1],
    ['Searched files', 'ok', 1],
  ])
})

test('reply preview drops ui fences and markdown marks', () => {
  const text = '# Done\n\nI **fixed** [the bug](https://example.com) ![shot](/s.png)\n\n'
    + '```ui\n{"blocks":[{"type":"callout","text":"nice"}]}\n```\n'
  const out = call([msg('u', 'user', 1, { text: 'Fix it' }), msg('a', 'assistant', 2, { text })])
  assert.equal(out.turns[0]!.reply, 'Done I fixed the bug')
})

test('only the newest turn is running while the assistant is replying', () => {
  const messages = [
    msg('u1', 'user', 1, { text: 'First' }),
    msg('a1', 'assistant', 2, { text: 'Done' }),
    msg('u2', 'user', 3, { text: 'Second' }),
  ]
  const live = call(messages, { status: { replying: true, thinking: false }, now: 4 })
  assert.deepEqual(live.turns.map((t) => t.running), [true, false])
  assert.equal(live.turns[0]!.durationMs, undefined)

  const quiet = call(messages)
  assert.deepEqual(quiet.turns.map((t) => t.running), [false, false])

  const thinking = call(messages, { status: { replying: false, thinking: true } })
  assert.equal(thinking.turns[0]!.running, true)
})

// ── now ─────────────────────────────────────────────────────────────────────

test('now state follows working > thinking > waiting > idle', () => {
  const runningTool = toolMsg('t', 2, { name: 'web_search', summary: 'Searched the web', status: 'running' })
  const working = call([msg('u', 'user', 1, { text: 'Look it up' }), runningTool], {
    status: { replying: true, thinking: true },
    approvals: [{ requestId: 'r1', command: 'rm -rf /' }],
  })
  assert.equal(working.now.state, 'working')
  assert.equal(working.now.label, 'Searched the web')
  assert.equal(working.now.step?.toolName, 'web_search')

  const thinking = call([msg('u', 'user', 1, { text: 'Look' })], {
    status: { replying: true, thinking: false },
    approvals: [{ requestId: 'r1', command: 'rm -rf /' }],
  })
  assert.equal(thinking.now.state, 'thinking')
  assert.equal(thinking.now.label, 'Processing…')

  const waiting = call([msg('u', 'user', 1), msg('a', 'assistant', 2, { text: 'ok' })], {
    approvals: [{ requestId: 'r1', command: 'rm -rf /' }],
  })
  assert.equal(waiting.now.state, 'waiting')
  assert.equal(waiting.now.label, 'Waiting for you')

  const idle = call([msg('u', 'user', 1), msg('a', 'assistant', 2, { text: 'ok' })], { now: 2 + 3 * 60_000 })
  assert.equal(idle.now.state, 'idle')
  assert.equal(idle.now.label, 'Replied 3m ago')

  const empty = call([])
  assert.equal(empty.now.state, 'idle')
  assert.equal(empty.now.label, 'Ready')
})

// ── needs ───────────────────────────────────────────────────────────────────

test('needs order approvals, cards, the failed reply and the queue', () => {
  const messages = [
    msg('u', 'user', 1, { text: 'Go' }),
    assistantWithCards('a1', 2, [{ type: 'confirm', title: 'Delete it?' }]),
    assistantWithCards('a2', 3, [{ type: 'confirm', title: 'Publish it?' }]),
  ]
  const out = call(messages, { approvals: [{ requestId: 'r1', command: '  git push  ' }], queued: 2 })
  assert.deepEqual(out.needs.map((n) => n.kind), ['approval', 'card', 'card', 'queued'])
  const approval = out.needs[0]!
  assert.equal(approval.kind, 'approval')
  assert.equal(approval.requestId, 'r1')
  assert.equal(approval.detail, 'git push')
  assert.equal(out.needs[1]!.title, 'Publish it?')
  assert.equal(out.needs[1]!.msgId, 'a2')
  assert.equal(out.needs[2]!.title, 'Delete it?')
  assert.equal(out.needs[3]!.title, '2 messages waiting')
})

test('a failed latest reply becomes one error need with its reason', () => {
  const out = call([
    msg('u', 'user', 1),
    msg('a', 'assistant', 2, { text: 'Trying' }),
    msg('err', 'error', 3, { error: { detail: 'Provider timed out' } }),
  ])
  assert.deepEqual(out.needs.map((n) => [n.kind, n.title, n.detail, n.msgId]), [
    ['error', 'That reply failed', 'Provider timed out', 'err'],
  ])
})

test('an answered card is not a need; an unanswered sibling still is', () => {
  const closed = { type: 'confirm', title: 'Delete it?' }
  const open = { type: 'confirm', title: 'Send it?' }
  const messages = [msg('u', 'user', 1, { text: 'Go' }), assistantWithCards('a', 2, [closed, open])]

  const out = call(messages, { isResolved: (id) => id === cardId(closed) })
  assert.deepEqual(out.needs.map((n) => n.title), ['Send it?'])
  assert.equal(out.needs[0]!.cardType, 'confirm')

  assert.equal(call(messages, { isResolved: () => true }).needs.length, 0)
})

test('needs dedupe repeated approvals and cap at six, most urgent first', () => {
  const repeated = call([], {
    approvals: [
      { requestId: 'r1', command: 'one' },
      { requestId: 'r1', command: 'one' },
      { requestId: 'r2', command: 'two' },
    ],
  })
  assert.equal(repeated.needs.length, 2)

  const capped = call([], {
    approvals: Array.from({ length: 7 }, (_, i) => ({ requestId: `r${i}`, command: 'rm' })),
    queued: 1,
  })
  assert.equal(capped.needs.length, 6)
  assert.equal(capped.needs.every((n) => n.kind === 'approval'), true)
})

// ── needs: browser handoff ──────────────────────────────────────────────────

test('an unresolved browser handoff needs a human, with its host and reason', () => {
  const handoff = { type: 'handoff', url: 'https://www.payments.example.com/checkout', reason: 'Cloudflare wants a human to pass.' }
  const messages = [msg('u', 'user', 1, { text: 'Buy it' }), assistantWithCards('a', 2, [handoff])]
  const out = call(messages)
  assert.deepEqual(out.needs.map((n) => [n.kind, n.title, n.detail, n.msgId, n.cardType]), [
    ['browser', 'Solve the check on payments.example.com', 'Cloudflare wants a human to pass.', 'a', 'browser'],
  ])

  // No usable url: the site name stands in, and the card title is the last resort.
  const siteOnly = call([assistantWithCards('b', 3, [{ type: 'browser', site: 'www.shop.example.org', reason: 'Login' }])])
  assert.equal(siteOnly.needs[0]!.title, 'Solve the check on shop.example.org')
  const titled = call([assistantWithCards('c', 4, [{ type: 'browser', title: 'Partner portal' }])])
  assert.equal(titled.needs[0]!.title, 'Solve the check on Partner portal')
})

test('a solved browser handoff is not a need; an unresolved sibling still is', () => {
  const solved = { type: 'browser', url: 'https://one.example.com/', reason: 'Code' }
  const open = { type: 'handoff', url: 'https://open.example.org/', reason: 'Captcha' }
  const messages = [msg('u', 'user', 1, { text: 'Go' }), assistantWithCards('a', 2, [solved, open])]

  const out = call(messages, { isResolved: (id) => id === cardId(solved) })
  assert.deepEqual(out.needs.map((n) => n.kind), ['browser'])
  assert.equal(out.needs[0]!.title, 'Solve the check on open.example.org')

  assert.equal(call(messages, { isResolved: () => true }).needs.length, 0)
})

test('needs order approvals, browser handoffs, cards, the failed reply and the queue', () => {
  const handoff = { type: 'browser', url: 'https://bot.example.com/', reason: 'Bot check' }
  const confirm = { type: 'confirm', title: 'Delete it?' }
  const messages = [
    msg('u', 'user', 1, { text: 'Go' }),
    assistantWithCards('a1', 2, [handoff]),
    assistantWithCards('a2', 3, [confirm]),
    msg('err', 'error', 4, { error: { detail: 'Provider timed out' } }),
  ]
  const out = call(messages, { approvals: [{ requestId: 'r1', command: 'git push' }], queued: 1 })
  assert.deepEqual(out.needs.map((n) => n.kind), ['approval', 'browser', 'card', 'error', 'queued'])
})

// ── plan ────────────────────────────────────────────────────────────────────

test('plan is the newest checklist or stepper with at least two items', () => {
  const stepper = {
    type: 'stepper',
    title: 'Ship it',
    steps: [
      { label: 'write', status: 'done' },
      { label: 'test', status: 'current' },
      { label: 'ship' },
    ],
  }
  const messages = [
    msg('u', 'user', 1, { text: 'Plan' }),
    msg('a1', 'assistant', 2, { text: `The plan.${uiFence([stepper])}` }),
    msg('a2', 'assistant', 3, { text: `A tiny one.${uiFence([{ type: 'checklist', title: 'Tiny', items: [{ text: 'only one' }] }])}` }),
  ]
  const out = call(messages)
  assert.equal(out.plan?.msgId, 'a1')
  assert.equal(out.plan?.title, 'Ship it')
  assert.deepEqual(out.plan?.items.map((i) => [i.text, i.status]), [
    ['write', 'done'],
    ['test', 'current'],
    ['ship', 'todo'],
  ])
  assert.equal(out.plan?.done, 1)
  assert.equal(out.plan?.total, 3)
})

test('plan marks the first undone checklist item current and counts done items', () => {
  const plan = {
    type: 'checklist',
    title: 'Real plan',
    items: [{ text: 'a', done: true }, { text: 'b' }, { text: 'c', done: true }],
  }
  const out = call([msg('u', 'user', 1), msg('a', 'assistant', 2, { text: uiFence([plan]) })])
  assert.equal(out.plan?.title, 'Real plan')
  assert.deepEqual(out.plan?.items.map((i) => [i.text, i.status]), [
    ['a', 'done'],
    ['b', 'current'],
    ['c', 'done'],
  ])
  assert.equal(out.plan?.done, 2)
  assert.equal(out.plan?.total, 3)
})

// ── produced ────────────────────────────────────────────────────────────────

test('produced files dedupe paths and a write beats a read regardless of order', () => {
  const messages = [
    msg('u', 'user', 1, { text: 'Edit' }),
    toolMsg('w', 2, { name: 'Write', args: { file_path: '/repo/src/a.ts' } }),
    toolMsg('r1', 3, { name: 'Read', args: { file_path: '/repo/src/b.ts' } }),
    toolMsg('r2', 4, { name: 'Read', args: { file_path: '/repo/src/a.ts' } }),
  ]
  const out = call(messages)
  assert.deepEqual(out.produced.files, [
    { path: '/repo/src/a.ts', name: 'a.ts', action: 'wrote' },
    { path: '/repo/src/b.ts', name: 'b.ts', action: 'read' },
  ])
})

test('produced sites group by host without www, ignoring media urls', () => {
  const messages = [
    msg('u', 'user', 0),
    toolMsg('t1', 1, { name: 'web_fetch', args: { url: 'https://www.example.com/a' } }),
    toolMsg('t2', 2, { name: 'web_fetch', result: { url: 'https://example.com/b', title: 'B' } }),
    toolMsg('t3', 3, { name: 'browser', result: { url: 'https://news.example.org/story' } }),
    toolMsg('t4', 4, { name: 'web_fetch', result: { url: 'https://example.com/shot.png' } }),
  ]
  const out = call(messages)
  assert.deepEqual(out.produced.sites, [
    { host: 'example.com', count: 2 },
    { host: 'news.example.org', count: 1 },
  ])
})

// ── stats ───────────────────────────────────────────────────────────────────

test('stats sum usage across messages and span the timeline', () => {
  const first = msg('a1', 'assistant', 3, { text: 'First', usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, durationMs: 50 } })
  const second = msg('a2', 'assistant', 4, { text: 'Second', usage: { input: 20, output: 7, cacheRead: 0, cacheWrite: 0, durationMs: 30 } })
  const out = call([
    msg('u', 'user', 1),
    toolMsg('t', 2, { name: 'exec', summary: 'Ran a command' }),
    first,
    second,
    msg('a3', 'assistant', 5, { text: '' }),
  ])
  assert.equal(out.stats.turns, 1)
  assert.equal(out.stats.toolCalls, 1)
  assert.equal(out.stats.replies, 2)
  assert.equal(out.stats.inputTokens, 30)
  assert.equal(out.stats.outputTokens, 12)
  assert.equal(out.stats.workMs, 80)
  assert.equal(out.stats.spanMs, 4)
})

// ── robustness ──────────────────────────────────────────────────────────────

test('garbage messages and a null tool result derive a model instead of throwing', () => {
  const messages = [
    { id: 'u', role: 'user', createdAt: 1 } as ChatMessage,
    { id: 't', role: 'tool', createdAt: 2, tool: { id: '', name: '', args: {}, summary: '', status: 'ok', result: null } } as ChatMessage,
    { id: 'a', role: 'assistant', createdAt: 3, text: '```ui\n{ broken json\n```' } as ChatMessage,
  ]
  const out = call(messages)
  assert.equal(out.turns.length, 1)
  assert.equal(out.turns[0]!.ask, '')
  assert.equal(out.turns[0]!.running, false)
  assert.equal(out.now.state, 'idle')
  assert.deepEqual(out.produced.files, [])
})
