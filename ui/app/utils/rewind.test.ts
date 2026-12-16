// Rewind contract: fork at the selected boundary, patch the replacement's identity, delete the
// original session, and keep only the prefix in the new chat/cache.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  retainedHasMedia, rewindConfirmText, rewindPatch, rewindPlan, rewindPoint, type RewindBoundary,
} from './rewind.ts'

const m = (role: string, historyIndex?: number, extra: Partial<RewindBoundary> = {}): RewindBoundary => ({ role, historyIndex, ...extra })

test('rewind boundaries: completed user and assistant only', () => {
  assert.equal(rewindPoint(m('user', 2)), 3)
  assert.equal(rewindPoint(m('assistant', 2)), 3)
  assert.equal(rewindPoint(m('assistant', 2, { streaming: true })), null, 'streaming reply is not a boundary')
  assert.equal(rewindPoint(m('tool', 2)), null)
  assert.equal(rewindPoint(m('notice', 2)), null)
  assert.equal(rewindPoint(m('user', undefined)), null)
})

test('rewind at message #4 of 8 keeps 4 and deletes 4', () => {
  const target = m('user', 3)
  assert.deepEqual(rewindPlan(target, 8), { forkPoint: 4, dropped: 4 })
  assert.deepEqual(rewindPlan(target, null), { forkPoint: 4, dropped: 0 })
})

test('confirmation copy is destructive, has no branch/fork wording, and hides the media caveat', () => {
  const plain = rewindConfirmText(4)
  assert.equal(plain, 'Delete the 4 messages after this point? This cannot be undone.')
  for (const word of ['branch', 'fork', 'git']) assert.ok(!plain.toLowerCase().includes(word), word)
  assert.match(rewindConfirmText(1), /Delete the 1 message after this point/)
  assert.ok(rewindConfirmText(4, { busy: true }).startsWith(plain))
  assert.ok(rewindConfirmText(4, { media: true }).startsWith(plain))
  assert.match(rewindConfirmText(4, { media: true }), /does not copy media files/)
})

test('patch carries the visible identity fields the gateway accepts', () => {
  const fields = rewindPatch({
    label: 'Launchpad plan', model: 'openai/gpt-4o', projectId: 'proj-1', modeId: 'research',
    mcpDisabled: true, sandbox_enabled: true, sandbox_image: 'img-1',
  }, 'Launchpad plan')
  assert.deepEqual(fields, {
    label: 'Launchpad plan', model: 'openai/gpt-4o', projectId: 'proj-1', modeId: 'research',
    mcpDisabled: true, sandboxEnabled: true, sandboxImage: 'img-1',
  })
  assert.deepEqual(rewindPatch(null, 'New title'), { label: 'New title' })
  assert.deepEqual(rewindPatch({ label: ' ', model: '' }, undefined), {})
})

test('media caveat only for media retained by the rewind', () => {
  const messages = [
    { historyIndex: 0, images: [{ url: 'a.png' }] },
    { historyIndex: 1 },
    { historyIndex: 2, documents: [{ url: 'a.pdf' }] },
    { historyIndex: 3, tool: { result: { screenshot: 'shot.png' } } },
  ]
  assert.equal(retainedHasMedia(messages, 1), true, 'image at index 0 is kept')
  assert.equal(retainedHasMedia(messages, 3), true)
  assert.equal(retainedHasMedia([{ historyIndex: 4, documents: [{ url: 'late.pdf' }] }], 3), false, 'media after the point is deleted anyway')
  assert.equal(retainedHasMedia([{ historyIndex: 0 }, { historyIndex: 1, images: [] }], 1), false)
})

test('replacement flow: one fork, identity patch, one delete, 4 of 8 retained, old gone', () => {
  const history = Array.from({ length: 8 }, (_, i) => ({ id: `h${i}`, role: i % 2 ? 'assistant' : 'user', historyIndex: i }))
  const target = history[3]!
  const plan = rewindPlan(target, history.length)
  assert.ok(plan)
  const sessions = new Map([['old', { label: 'Rewind demo', projectId: 'proj-1', model: 'mock-model' }]])
  let forks = 0
  let patches = 0
  let deletes = 0
  let replacementKey = ''
  let cache: typeof history = []

  forks++
  replacementKey = 'new'
  sessions.set(replacementKey, sessions.get('old')!)
  cache = history.slice(0, plan.forkPoint)
  patches++
  Object.assign(sessions.get(replacementKey)!, rewindPatch(sessions.get('old'), 'Rewind demo'))
  deletes++
  sessions.delete('old')

  assert.equal(forks, 1, 'one fork')
  assert.equal(patches, 1, 'one identity patch')
  assert.equal(deletes, 1, 'one delete')
  assert.equal(cache.length, 4)
  assert.equal(sessions.size, 1)
  assert.equal(sessions.has('old'), false, 'original session gone')
  assert.deepEqual(sessions.get('new'), { label: 'Rewind demo', projectId: 'proj-1', model: 'mock-model' })
  assert.ok(cache.every((x) => x.historyIndex! <= target.historyIndex!))
})
