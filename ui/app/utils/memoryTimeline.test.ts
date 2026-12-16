// Memory timeline: provenance footer, round-trip serialisation, day grouping, search, edit/delete.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addMemoryEntry, dayKey, filterMemoryEntries, formatMemoryEntry, groupMemoryEntries, memoryEntryId,
  parseMemoryTimeline, removeMemoryEntry, restoreMemoryEntry, serializeMemoryTimeline, updateMemoryEntry,
} from './memoryTimeline.ts'
import type { MemoryEntry } from './memoryTimeline.ts'

const AT = new Date(2026, 11, 16, 10, 30).getTime()
const AT2 = new Date(2026, 11, 15, 21, 5).getTime()

test('provenance footer records chat title, link and time', () => {
  const entry = { id: 'x', text: 'Prefers dark mode', at: AT, chat: { key: 'session:abc', title: 'Settings chat' } }
  assert.equal(formatMemoryEntry(entry).split('\n')[1], '  [from chat: Settings chat](/c/session%3Aabc) · 10:30')
})

test('entry text with a chat record parses back with a source link', () => {
  const { entries } = addMemoryEntry([], { text: 'Lives in Lisbon', chat: { key: 'session:abc', title: 'Intro' }, at: AT })
  const md = serializeMemoryTimeline(entries)
  assert.match(md, /\[from chat: Intro\]\(\/c\/session%3Aabc\)/)
  const parsed = parseMemoryTimeline(md)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0]!.text, 'Lives in Lisbon')
  assert.deepEqual(parsed[0]!.chat, { key: 'session:abc', title: 'Intro' })
  assert.equal(dayKey(parsed[0]!.at), '2026-12-16')
})

test('multi-line entries, titles with brackets, and round-trip keep content', () => {
  const { entries } = addMemoryEntry([], {
    text: 'First line\nSecond line',
    chat: { key: 'main', title: 'Plan [draft]' },
    at: AT,
  })
  const parsed = parseMemoryTimeline(serializeMemoryTimeline(entries))
  assert.equal(parsed[0]!.text, 'First line\nSecond line')
  assert.equal(parsed[0]!.chat?.title, 'Plan )draft)')
  assert.equal(parsed[0]!.chat?.key, 'main')
})

test('serialisation groups newest first by day', () => {
  let list: MemoryEntry[] = []
  list = addMemoryEntry(list, { text: 'Old fact', chat: { key: 'main', title: 'A' }, at: AT2 }).entries
  list = addMemoryEntry(list, { text: 'New fact', chat: { key: 'main', title: 'B' }, at: AT }).entries
  const md = serializeMemoryTimeline(list)
  assert.ok(md.indexOf('## 2026-12-16') < md.indexOf('## 2026-12-15'))
  assert.ok(md.indexOf('New fact') < md.indexOf('Old fact'))
  const parsed = parseMemoryTimeline(md)
  assert.deepEqual(parsed.map((e) => e.text), ['New fact', 'Old fact'])
})

test('parsing tolerates plain markdown memory files without provenance', () => {
  const parsed = parseMemoryTimeline('# Memory\n\n## 2026-12-10\n\n- Plain bullet\n- Another\n')
  assert.deepEqual(parsed.map((e) => e.text), ['Plain bullet', 'Another'])
  assert.equal(parsed[0]!.chat, undefined)
})

test('edit, delete, restore and search work on entries', () => {
  let list: MemoryEntry[] = []
  list = addMemoryEntry(list, { text: 'Uses Vim', chat: { key: 'main', title: 'Editor' }, at: AT }).entries
  list = addMemoryEntry(list, { text: 'Likes tea', chat: { key: 'main', title: 'Kitchen' }, at: AT2 }).entries
  const vim = list.find((e) => e.text === 'Uses Vim')!
  const updated = updateMemoryEntry(list, vim.id, 'Uses Neovim')!
  assert.equal(updated.entry.text, 'Uses Neovim')
  assert.equal(updated.entry.id, vim.id)
  assert.equal(updateMemoryEntry(list, vim.id, '   '), null)

  const { entries: removedList, removed } = removeMemoryEntry(updated.entries, updated.entry.id)
  assert.equal(removed?.text, 'Uses Neovim')
  assert.equal(removedList.length, 1)
  const restored = restoreMemoryEntry(removedList, removed!)
  assert.equal(restored.length, 2)
  assert.ok(restored.some((e) => e.id === removed!.id))

  assert.equal(filterMemoryEntries(list, 'tea').length, 1)
  assert.equal(filterMemoryEntries(list, 'editor').length, 1)
  assert.equal(filterMemoryEntries(list, 'nothing').length, 0)
})

test('groups use Today/Yesterday labels and preserve order', () => {
  const now = new Date(2026, 11, 16, 12, 0).getTime()
  const groups = groupMemoryEntries([
    { id: memoryEntryId(AT, 'a'), text: 'a', at: AT },
    { id: memoryEntryId(AT2, 'b'), text: 'b', at: AT2 },
  ], now)
  assert.deepEqual(groups.map((g) => g.label), ['Today', 'Yesterday'])
  assert.deepEqual(groups[0]!.entries.map((e) => e.text), ['a'])
})
