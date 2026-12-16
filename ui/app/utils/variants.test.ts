import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  activeVariant, appendVariant, hashText, sanitizeVariantSet, stepVariant, variantKey,
  variantLookupKeys, variantSetFrom, MAX_VARIANTS,
} from './variants.ts'

test('keys prefer history index and fall back to content hash', () => {
  assert.equal(variantKey({ historyIndex: 4, text: 'server answer' }), 'm4')
  assert.equal(variantKey({ text: 'server answer' }), `h${hashText('server answer')}`)
  assert.notEqual(hashText('a'), hashText('b'))
  assert.deepEqual(variantLookupKeys({ historyIndex: 4, text: 'x' }), ['m4', `h${hashText('x')}`])
  assert.deepEqual(variantLookupKeys({ text: 'x' }), [`h${hashText('x')}`])
})

test('appending variants keeps the newest three and activates the new answer', () => {
  let set = appendVariant(null, 'first', 1)
  assert.deepEqual(set, { variants: ['first'], active: 0, updatedAt: 1 })
  set = appendVariant(set, 'second', 2)
  assert.deepEqual(set, { variants: ['first', 'second'], active: 1, updatedAt: 2 })
  set = appendVariant(set, 'third', 3)
  assert.deepEqual(set, { variants: ['first', 'second', 'third'], active: 2, updatedAt: 3 })
  set = appendVariant(set, 'fourth', 4)
  assert.equal(set?.variants.length, MAX_VARIANTS)
  assert.deepEqual(set?.variants, ['second', 'third', 'fourth'])
  assert.equal(set?.active, 2)
  assert.equal(appendVariant(set, '   '), set, 'blank answers are ignored')
})

test('stepping clamps at both ends and does not mutate the input', () => {
  const set = { variants: ['a', 'b', 'c'], active: 1, updatedAt: 0 }
  assert.equal(stepVariant(set, 1).active, 2)
  assert.equal(stepVariant(set, -1).active, 0)
  assert.equal(stepVariant(set, -5).active, 0)
  assert.equal(stepVariant(set, 5).active, 2)
  assert.equal(set.active, 1)
  assert.equal(stepVariant({ ...set, active: 0 }, -1).active, 0)
})

test('activeVariant shows the chosen answer and falls back when absent', () => {
  const set = { variants: ['old', 'new'], active: 0, updatedAt: 0 }
  assert.equal(activeVariant(set, 'fallback'), 'old')
  assert.equal(activeVariant({ ...set, active: 1 }, 'fallback'), 'new')
  assert.equal(activeVariant(null, 'fallback'), 'fallback')
})

test('persisted sets are sanitized: strings only, capped, active clamped', () => {
  assert.equal(sanitizeVariantSet(null), null)
  assert.equal(sanitizeVariantSet({ variants: [] }), null)
  assert.deepEqual(sanitizeVariantSet({ variants: [' a ', '', 3, 'b', 'c', 'd'], active: 99, updatedAt: 7 }), {
    variants: ['b', 'c', 'd'], active: 2, updatedAt: 7,
  })
  assert.deepEqual(sanitizeVariantSet({ variants: ['a', 'b'], active: -4 }), { variants: ['a', 'b'], active: 0, updatedAt: 0 })
  assert.deepEqual(variantSetFrom(['old', 'new'], 0, 9), { variants: ['old', 'new'], active: 0, updatedAt: 9 })
})
