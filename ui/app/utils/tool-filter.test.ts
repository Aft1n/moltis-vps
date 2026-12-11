import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isHiddenTool } from './tool-filter.ts'

test('browser steps are hidden', () => {
  for (const n of ['browser', 'browser_evaluate', 'browser-navigate', 'browser:click', 'web_browser', 'webbrowser-screenshot', 'Browser Click', 'browser_scroll']) {
    assert.equal(isHiddenTool(n), true, n)
  }
})

test('exec, read and search stay visible', () => {
  for (const n of ['exec', 'shell', 'read', 'read_file', 'search', 'grep', 'web_search', 'list_dir', 'write', 'memory_search', 'tool_browserless_notes']) {
    assert.equal(isHiddenTool(n), false, n)
  }
})

test('missing names are never hidden', () => {
  assert.equal(isHiddenTool(undefined), false)
  assert.equal(isHiddenTool(''), false)
  assert.equal(isHiddenTool(null), false)
})
