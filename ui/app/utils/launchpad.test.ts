// Initial load lands on Launchpad; client-side New chat and query/deep links keep their route.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LAUNCHPAD_PATH, launchpadRedirect } from './launchpad.ts'

test('initial bare root redirects to Launchpad', () => {
  assert.equal(launchpadRedirect({ path: '/', query: {} }, true), LAUNCHPAD_PATH)
  assert.equal(launchpadRedirect({ path: '/' }, true), LAUNCHPAD_PATH)
})

test('client-side navigation to root never redirects (New chat button, Cmd+N, shortcut)', () => {
  assert.equal(launchpadRedirect({ path: '/', query: {} }, false), null)
})

test('root with routing query params is left alone even on initial load', () => {
  for (const query of [{ project: 'launch' }, { agent: 'writer' }, { prompt: 'hi' }, { q: 'Expand on this' }, { new: '1' }, { share: 'x' }]) {
    assert.equal(launchpadRedirect({ path: '/', query }, true), null, JSON.stringify(query))
  }
  assert.equal(launchpadRedirect({ path: '/', query: {}, hash: '#section' }, true), null)
})

test('deep links are never redirected', () => {
  for (const path of ['/c/main', '/c/session:abc', '/settings', '/login', '/setup', '/routines', '/welcome']) {
    assert.equal(launchpadRedirect({ path, query: {} }, true), null, path)
  }
})
