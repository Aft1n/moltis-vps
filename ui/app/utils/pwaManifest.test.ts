// PWA manifest contract: share target (GET title/text/url) and existing shortcuts stay intact.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PWA_MANIFEST } from './pwaManifest.ts'

test('manifest declares a GET share target with title/text/url params', () => {
  const st = PWA_MANIFEST.share_target
  assert.equal(st.method, 'GET')
  assert.equal(st.action, '/')
  assert.deepEqual(st.params, { title: 'title', text: 'text', url: 'url' })
})

test('manifest keeps the new chat shortcut and installability fields', () => {
  assert.equal(PWA_MANIFEST.start_url, '/c/main')
  assert.equal(PWA_MANIFEST.display, 'standalone')
  assert.ok(PWA_MANIFEST.shortcuts.some((s) => s.url === '/?new=1'))
  assert.ok(PWA_MANIFEST.icons.some((i) => i.sizes === '192x192'))
  assert.ok(PWA_MANIFEST.icons.some((i) => i.sizes === '512x512'))
})
