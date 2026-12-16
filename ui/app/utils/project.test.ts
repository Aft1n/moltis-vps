// Deterministic checks for nullable project directories (v2 name-only projects).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isChatsOnly, projectDir, projectWorkspace, sameProjectFolder } from './project.ts'

test('null or missing directory is a chats-only project', () => {
  assert.equal(projectDir({ directory: null }), '')
  assert.equal(projectDir({}), '')
  assert.equal(projectDir(null), '')
  assert.equal(isChatsOnly({ directory: null }), true)
  assert.equal(isChatsOnly({ directory: '' }), true)
  assert.equal(isChatsOnly({ directory: '/srv/app' }), false)
})

test('workspace classification is null-safe', () => {
  assert.equal(projectWorkspace({ directory: null }), 'notes')
  assert.equal(projectWorkspace({ directory: '/data/projects/demo/' }), 'scratch')
  assert.equal(projectWorkspace({ directory: '/Users/me/app' }), 'folder')
})

test('folder clash check never crashes on a null directory', () => {
  assert.equal(sameProjectFolder({ directory: null }, '/Users/me/app'), false)
  assert.equal(sameProjectFolder({ directory: null }, ''), false)
  assert.equal(sameProjectFolder({ directory: '/Users/me/app/' }, '/Users/me/app'), true)
  assert.equal(sameProjectFolder({ directory: '/Users/me/app' }, '/Users/me/other'), false)
})
