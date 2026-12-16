import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findUndoHistoryIndex, hasMeaningfulOutput, historyEntryText, undoDecision, type UndoMessageLike } from './undo.ts'
import { undoForkPoint } from './rewind.ts'

const sent = (extra: Partial<UndoMessageLike> = {}): UndoMessageLike => ({ id: 'u1', role: 'user', text: 'Hello', seq: 3, runId: 'r1', ...extra })

test('no visible output yet means undo removes the send', () => {
  const msgs = [sent(), { id: 'a1', role: 'assistant', text: '   ', runId: 'r1', streaming: true }]
  assert.equal(hasMeaningfulOutput(msgs, msgs[0]!), false)
  assert.equal(undoDecision(msgs[0]!, msgs), 'remove')
})

test('assistant text or a tool call stops undo from deleting output', () => {
  const withText = [sent(), { id: 'a1', role: 'assistant', text: 'Partial answer', runId: 'r1', streaming: true }]
  assert.equal(hasMeaningfulOutput(withText, withText[0]!), true)
  assert.equal(undoDecision(withText[0]!, withText), 'stop')
  const withTool = [sent(), { id: 't1', role: 'tool', runId: 'r1' }]
  assert.equal(undoDecision(withTool[0]!, withTool), 'stop')
  const earlier = [{ id: 'a0', role: 'assistant', text: 'old reply', runId: 'r0' }, ...withText]
  assert.equal(undoDecision(earlier[1]!, earlier), 'stop')
})

test('queued and offline outbox messages are cancelled, not forked', () => {
  assert.equal(undoDecision(sent({ outboxId: 'c1', queued: true }), []), 'cancel-outbox')
  assert.equal(undoDecision(sent({ queued: true }), []), 'cancel-queued')
})

test('fork point drops the user message itself; non-user or unnumbered messages have none', () => {
  assert.equal(undoForkPoint({ role: 'user', historyIndex: 4 }), 4)
  assert.equal(undoForkPoint({ role: 'user', historyIndex: 0 }), 0)
  assert.equal(undoForkPoint({ role: 'assistant', historyIndex: 4 }), null)
  assert.equal(undoForkPoint({ role: 'user', historyIndex: 4, streaming: true }), null)
  assert.equal(undoForkPoint({ role: 'user' }), null)
})

test('finds the sent user message in REST history by seq, runId, then text', () => {
  const entries = [
    { role: 'user', content: 'Hello', historyIndex: 0, seq: 1, run_id: 'r0' },
    { role: 'assistant', content: 'Hi', historyIndex: 1 },
    { role: 'user', content: [{ type: 'text', text: 'Second' }], historyIndex: 2, seq: 2, run_id: 'r1' },
    { role: 'user', content: 'Third', historyIndex: 3, seq: 3 },
  ]
  assert.equal(findUndoHistoryIndex(entries, { seq: 2, runId: 'r1', text: 'Second' }), 2)
  assert.equal(findUndoHistoryIndex(entries, { seq: 3 }), 3)
  assert.equal(findUndoHistoryIndex(entries, { runId: 'r0' }), 0)
  assert.equal(findUndoHistoryIndex(entries, { text: 'Hello' }), 0)
  assert.equal(findUndoHistoryIndex(entries, { text: 'Missing' }), null)
  assert.equal(historyEntryText([{ type: 'text', text: 'A' }, 'B', { text: 'C' }]), 'ABC')
})
