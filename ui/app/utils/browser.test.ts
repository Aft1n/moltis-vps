import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CONTINUE_MESSAGE, DONE_MESSAGE, browserDoneDigest, fitImageBox, mapClientToCssPoint, normalizeBrowserUrl, screenshotSrc } from './browser.ts'

test('normalizeBrowserUrl accepts web URLs and rejects unsafe schemes', () => {
  assert.equal(normalizeBrowserUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1')
  assert.equal(normalizeBrowserUrl('http://localhost:8080'), 'http://localhost:8080')
  assert.equal(normalizeBrowserUrl('about:blank'), 'about:blank')
  assert.equal(normalizeBrowserUrl('example.com/path'), 'https://example.com/path')
  assert.equal(normalizeBrowserUrl('localhost:3000'), 'https://localhost:3000')
  assert.equal(normalizeBrowserUrl('javascript:alert(1)'), null)
  assert.equal(normalizeBrowserUrl('data:text/html,hi'), null)
  assert.equal(normalizeBrowserUrl('  '), null)
  assert.equal(normalizeBrowserUrl('not a url'), null)
})

test('mapClientToCssPoint maps exact image corners at 1x', () => {
  const rect = { left: 10, top: 20, width: 400, height: 200 }
  assert.deepEqual(mapClientToCssPoint(rect, 400, 200, 10, 20, 1), { x: 0, y: 0 })
  assert.deepEqual(mapClientToCssPoint(rect, 400, 200, 410, 220, 1), { x: 400, y: 200 })
  assert.deepEqual(mapClientToCssPoint(rect, 400, 200, 210, 120, 1), { x: 200, y: 100 })
})

test('mapClientToCssPoint divides screenshot pixels by the device scale factor', () => {
  // A 1280x800 CSS viewport captured at 2x is a 2560x1600 screenshot painted into 640x400.
  const rect = { left: 0, top: 0, width: 640, height: 400 }
  assert.deepEqual(mapClientToCssPoint(rect, 2560, 1600, 320, 200, 2), { x: 640, y: 400 })
  assert.deepEqual(mapClientToCssPoint(rect, 2560, 1600, 640, 400, 2), { x: 1280, y: 800 })
  assert.deepEqual(mapClientToCssPoint(rect, 2560, 1600, 0, 0, 2), { x: 0, y: 0 })
})

test('mapClientToCssPoint accounts for object-contain letterboxing', () => {
  // 1000x500 screenshot inside an 800x600 box: painted 800x400, 100px bars top and bottom.
  const rect = { left: 100, top: 50, width: 800, height: 600 }
  assert.deepEqual(mapClientToCssPoint(rect, 1000, 500, 500, 350, 1), { x: 500, y: 250 })
  assert.deepEqual(mapClientToCssPoint(rect, 1000, 500, 100, 150, 1), { x: 0, y: 0 })
  assert.deepEqual(mapClientToCssPoint(rect, 1000, 500, 900, 550, 1), { x: 1000, y: 500 })
  // Pointer in the top letterbox clamps to the top edge of the page.
  assert.deepEqual(mapClientToCssPoint(rect, 1000, 500, 500, 60, 1), { x: 500, y: 0 })
})

test('mapClientToCssPoint rejects empty inputs', () => {
  assert.equal(mapClientToCssPoint({ left: 0, top: 0, width: 0, height: 0 }, 100, 100, 0, 0), null)
  assert.equal(mapClientToCssPoint({ left: 0, top: 0, width: 100, height: 100 }, 0, 100, 0, 0), null)
})

test('fitImageBox fits either width or height while preserving aspect ratio', () => {
  assert.deepEqual(fitImageBox(800, 600, 1000, 500), { width: 800, height: 400 })
  assert.deepEqual(fitImageBox(800, 600, 500, 1000), { width: 300, height: 600 })
  assert.deepEqual(fitImageBox(0, 600, 500, 1000), { width: 0, height: 0 })
})

test('messages and screenshot data URIs are stable', () => {
  assert.ok(CONTINUE_MESSAGE.length > 0)
  assert.match(DONE_MESSAGE, /still open/i)
  assert.equal(browserDoneDigest('Example', 'https://example.com'), `${DONE_MESSAGE}\nPage: Example — URL: https://example.com`)
  assert.equal(browserDoneDigest('', ''), DONE_MESSAGE)
  assert.equal(screenshotSrc('data:image/jpeg;base64,abc'), 'data:image/jpeg;base64,abc')
  assert.equal(screenshotSrc('abc'), 'data:image/jpeg;base64,abc')
})
