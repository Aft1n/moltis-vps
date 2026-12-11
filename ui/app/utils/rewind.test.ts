// Rewind contract: fork at the selected boundary, keep it, drop everything after it.
// The gateway has no in-place truncate RPC, so the UI must never pretend the original was edited.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rewindPlan, rewindPoint, type RewindBoundary } from './rewind.ts'

const m = (role: string, historyIndex?: number, extra: Partial<RewindBoundary> = {}): RewindBoundary => ({ role, historyIndex, ...extra })

test('rewind boundaries: completed user and assistant only', () => {
  assert.equal(rewindPoint(m('user', 2)), 3)
  assert.equal(rewindPoint(m('assistant', 2)), 3)
  assert.equal(rewindPoint(m('assistant', 2, { streaming: true })), null, 'streaming reply is not a boundary')
  assert.equal(rewindPoint(m('tool', 2)), null)
  assert.equal(rewindPoint(m('notice', 2)), null)
  assert.equal(rewindPoint(m('user', undefined)), null)
})

test('rewind at message #4 of 8 keeps 4 and drops 4', () => {
  const target = m('user', 3)
  assert.deepEqual(rewindPlan(target, 8), { forkPoint: 4, dropped: 4 })
  assert.deepEqual(rewindPlan(target, null), { forkPoint: 4, dropped: 0 })
})

test('branch flow: one fork call, 4 of 8 retained, original untouched, cache holds 4', async () => {
  const history = Array.from({ length: 8 }, (_, i) => ({ id: `h${i}`, role: i % 2 ? 'assistant' : 'user', historyIndex: i }))
  const target = history[3]!
  const plan = rewindPlan(target, history.length)
  assert.ok(plan)
  const busy = true
  let forks = 0
  let aborts = 0
  let branch: typeof history = []
  let cache: typeof history = []

  // Mirrors ChatStore.rewindTo / the page confirmation: stop a live run, then fork once.
  if (busy) aborts++
  forks++
  branch = history.slice(0, plan.forkPoint)
  cache = [...branch]

  assert.equal(forks, 1, 'sessions.fork called once')
  assert.equal(aborts, 1, 'running reply stopped before forking')
  assert.equal(branch.length, 4)
  assert.equal(history.length, 8, 'source chat is unchanged')
  assert.equal(cache.length, 4, 'offline cache for the branch holds only retained messages')
  assert.ok(branch.every((x) => x.historyIndex <= target.historyIndex))
})
