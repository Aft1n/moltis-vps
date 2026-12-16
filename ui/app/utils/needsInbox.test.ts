// Needs-you inbox aggregation: approvals, failed runs, handoffs, fresh confirm/draft cards, unread routines.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  approvalInboxId, buildNeedsInbox, cardInboxId, CARD_WINDOW_MS, dismissInboxItem, handoffInboxId,
  isFailedRunStatus, readInboxDismissed, routineInboxId, runInboxId, writeInboxDismissed,
} from './needsInbox.ts'
import type { InboxInput } from './needsInbox.ts'

const NOW = new Date(2026, 11, 16, 12, 0).getTime()

function base(patch: Partial<InboxInput> = {}): InboxInput {
  return {
    approvals: [],
    failedRuns: [],
    handoffs: [],
    cards: [],
    unreadRoutines: [],
    dismissed: {},
    now: NOW,
    ...patch,
  }
}

test('aggregates every source with deep links to the right chat', () => {
  const items = buildNeedsInbox(base({
    approvals: [{ requestId: 'req-1', command: 'rm -rf build', sessionKey: 'session:abc', receivedAt: NOW - 1000 }],
    failedRuns: [
      { jobId: 'morning', jobName: 'Morning briefing', status: 'error', startedAtMs: NOW - 5000, error: 'provider timeout', sessionKey: 'cron:morning' },
      { jobId: 'ok-job', jobName: 'Ok', status: 'ok', startedAtMs: NOW - 2000 },
    ],
    handoffs: [{ chatKey: 'session:web', blockId: 'b1', title: 'Sign in to example.com', at: NOW - 3000 }],
    cards: [
      { chatKey: 'session:web', blockId: 'c1', type: 'confirm', title: 'Send the email?', at: NOW - 60_000 },
      { chatKey: 'session:web', blockId: 'old', type: 'draft', title: 'Ancient draft', at: NOW - CARD_WINDOW_MS - 1 },
    ],
    unreadRoutines: [{ sessionKey: 'cron:weekly', title: 'Weekly check-in', updatedAt: NOW - 4000 }],
  }))
  assert.deepEqual(items.map((i) => i.kind), ['approval', 'handoff', 'card', 'failed-run', 'unread-routine'])
  assert.deepEqual(items.map((i) => i.id), [
    approvalInboxId('req-1'),
    handoffInboxId('session:web', 'b1'),
    cardInboxId('session:web', 'c1'),
    runInboxId('morning', NOW - 5000),
    routineInboxId('cron:weekly'),
  ])
  assert.equal(items[0]!.url, '/c/session%3Aabc')
  assert.equal(items[0]!.detail, 'rm -rf build')
  assert.equal(items[1]!.url, '/c/session%3Aweb')
  assert.equal(items[3]!.url, '/c/cron%3Amorning')
  assert.equal(items[3]!.detail, 'provider timeout')
  assert.equal(items[4]!.url, '/c/cron%3Aweekly')
  assert.match(items[3]!.title, /Morning briefing/)
})

test('failed statuses are matched case-insensitively and unknown routine links go to routines', () => {
  assert.equal(isFailedRunStatus('ERROR'), true)
  assert.equal(isFailedRunStatus('failed'), true)
  assert.equal(isFailedRunStatus('ok'), false)
  const items = buildNeedsInbox(base({
    failedRuns: [{ jobId: 'nightly', status: 'failed', startedAtMs: NOW }],
  }))
  assert.equal(items.length, 1)
  assert.equal(items[0]!.url, '/routines')
})

test('dismissed ids are filtered and persist through storage helpers', () => {
  const items = buildNeedsInbox(base({
    approvals: [{ requestId: 'req-1', command: 'ls', sessionKey: 'main', receivedAt: NOW }],
    unreadRoutines: [{ sessionKey: 'cron:x', title: 'X', updatedAt: NOW }],
  }))
  const dismissed = dismissInboxItem({}, items[0]!.id, NOW)
  const after = buildNeedsInbox(base({
    approvals: [{ requestId: 'req-1', command: 'ls', sessionKey: 'main', receivedAt: NOW }],
    unreadRoutines: [{ sessionKey: 'cron:x', title: 'X', updatedAt: NOW }],
    dismissed,
  }))
  assert.deepEqual(after.map((i) => i.kind), ['unread-routine'])

  const data = new Map<string, string>()
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) } }
  writeInboxDismissed(storage, dismissed)
  assert.deepEqual(readInboxDismissed(storage), dismissed)
  assert.deepEqual(readInboxDismissed(null), {})
})

test('empty input yields an empty inbox', () => {
  assert.deepEqual(buildNeedsInbox(base()), [])
})
