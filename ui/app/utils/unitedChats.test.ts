import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unitedChatsFileName, unitedChatsMarkdown } from './unitedChats.ts'

test('united transcript file name is date-stamped', () => {
  assert.equal(unitedChatsFileName(new Date('2026-12-11T22:00:00Z')), 'united-chats-2026-12-11.md')
})

test('united transcript keeps every chat, title and role and explains it is a file', () => {
  const one = '# First chat\n\n**You**\n\nhello\n\n**Assistant**\n\nhi'
  const two = '# Second chat\n\n**You**\n\nhey\n\n**Assistant**\n\nhello back'
  const md = unitedChatsMarkdown([one, two], new Date('2026-12-11T22:00:00Z'))
  assert.match(md, /^# United chats/)
  assert.match(md, /no server chat-merge API/)
  assert.match(md, /this is not a new chat/)
  for (const text of ['# First chat', '# Second chat', '**You**', '**Assistant**', 'hello back']) assert.ok(md.includes(text), text)
  assert.equal((md.match(/^---$/gm) ?? []).length, 1)
  for (const word of ['fork', 'branch']) assert.ok(!md.toLowerCase().includes(word), word)
})
