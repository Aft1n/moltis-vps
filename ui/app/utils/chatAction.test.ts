// Action chips send in the current chat; only `@new` opens a fresh chat with a carried prompt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { carryPromptQuery, chipTarget, parseChatAction, promptFromQuery, stripPromptQuery } from './chatAction.ts'

test('regular chip text sends in the current chat', () => {
  assert.deepEqual(parseChatAction('Go deeper on the second point'), { kind: 'send', text: 'Go deeper on the second point' })
  assert.deepEqual(parseChatAction('  Expand  '), { kind: 'send', text: 'Expand' })
  assert.deepEqual(parseChatAction('   '), { kind: 'noop' })
  assert.deepEqual(parseChatAction('@new'), { kind: 'noop' })
})

test('@new chip carries its title and first prompt', () => {
  assert.deepEqual(parseChatAction('@new Expand the plan'), { kind: 'new-chat', title: 'Expand the plan', prompt: 'Expand the plan' })
  assert.deepEqual(parseChatAction('@new Cyprus trip\nPlan a 5-day itinerary'), { kind: 'new-chat', title: 'Cyprus trip', prompt: 'Plan a 5-day itinerary' })
})

test('prompt query is read once from q or prompt and stripped from the rest', () => {
  assert.equal(promptFromQuery({ q: ' Expand ' }), 'Expand')
  assert.equal(promptFromQuery({ prompt: 'Go deeper' }), 'Go deeper')
  assert.equal(promptFromQuery({ q: '', prompt: 'fallback' }), 'fallback')
  assert.equal(promptFromQuery({ project: 'launch' }), '')
  assert.deepEqual(stripPromptQuery({ q: 'x', prompt: 'y', project: 'p' }), { project: 'p' })
})

test('prompt survives login/setup/welcome redirects as ?q=', () => {
  assert.deepEqual(carryPromptQuery({ q: 'Expand', agent: 'writer' }), { q: 'Expand' })
  assert.deepEqual(carryPromptQuery({ prompt: 'Go deeper' }), { q: 'Go deeper' })
  assert.deepEqual(carryPromptQuery({ project: 'launch' }), {})
})

test('chip target keeps the current chat key for regular chips and carries its source for @new', () => {
  assert.deepEqual(chipTarget(parseChatAction('Go deeper'), 'session:abc'), { kind: 'send', sessionKey: 'session:abc', text: 'Go deeper' })
  assert.deepEqual(chipTarget(parseChatAction('@new Fresh thread\nStart here'), 'main'), { kind: 'new-chat', sourceKey: 'main', title: 'Fresh thread', prompt: 'Start here' })
  assert.deepEqual(chipTarget(parseChatAction('  '), 'main'), { kind: 'noop' })
})
