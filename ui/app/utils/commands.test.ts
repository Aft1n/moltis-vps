import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CommandRegistry, flatCommands, fuzzyScore, MAX_RECENTS, pushRecent, rankCommands, scoreCommand,
  type PaletteCommand,
} from './commands.ts'

const cmd = (id: string, title: string, group: string, extra: Partial<PaletteCommand> = {}): PaletteCommand => ({
  id, title, group, run: () => {}, ...extra,
})

test('fuzzyScore matches subsequences, tokens in any order and rejects misses', () => {
  assert.notEqual(fuzzyScore('nwcht', 'New chat'), null)
  assert.notEqual(fuzzyScore('chat new', 'New chat'), null)
  assert.equal(fuzzyScore('new chat', 'New chat'), fuzzyScore('new chat', 'new chat'))
  assert.equal(fuzzyScore('zzz', 'New chat'), null)
  assert.equal(fuzzyScore('   ', 'anything'), 0)
  // contiguous/boundary matches outrank scattered ones
  assert.ok(fuzzyScore('chat', 'New chat')! > fuzzyScore('chat', 'choose a treat')!)
})

test('scoreCommand weighs titles over subtitles/keywords and matches keywords', () => {
  const a = cmd('a', 'New chat', 'Actions', { subtitle: 'Start fresh' })
  const b = cmd('b', 'Open settings', 'Pages', { subtitle: 'New chat defaults' })
  assert.ok(scoreCommand('new chat', a)! > scoreCommand('new chat', b)!)
  const c = cmd('c', 'Toggle theme', 'Actions', { keywords: ['dark', 'appearance'] })
  assert.notEqual(scoreCommand('appearance', c), null)
  assert.equal(scoreCommand('nonexistent', a), null)
})

test('rankCommands groups fuzzy matches and sorts groups by best score', () => {
  const commands = [
    cmd('page:crew', 'Crew', 'Pages', { subtitle: 'Personas and teams' }),
    cmd('action:new-chat', 'New chat', 'Actions', { subtitle: 'Start a conversation' }),
    cmd('page:routines', 'Routines', 'Pages', { subtitle: 'Scheduled tasks' }),
  ]
  const groups = rankCommands(commands, 'new chat')
  assert.equal(groups[0]!.group, 'Actions')
  assert.equal(groups[0]!.items[0]!.id, 'action:new-chat')
  assert.equal(rankCommands(commands, 'zzzz').length, 0)
})

test('empty query puts recent actions first and removes them from their own groups', () => {
  const commands = [
    cmd('a', 'New chat', 'Actions'),
    cmd('b', 'Toggle theme', 'Actions'),
    cmd('c', 'Crew', 'Pages'),
  ]
  const groups = rankCommands(commands, '', ['b', 'missing', 'c'])
  assert.equal(groups[0]!.group, 'Recent')
  assert.deepEqual(groups[0]!.items.map((x) => x.id), ['b', 'c'])
  assert.deepEqual(groups[1]!.items.map((x) => x.id), ['a'])
  assert.deepEqual(flatCommands(groups).map((x) => x.id), ['b', 'c', 'a'])
})

test('empty query without recents preserves registry group order', () => {
  const commands = [cmd('a', 'A', 'Actions'), cmd('b', 'B', 'Pages'), cmd('c', 'C', 'Actions')]
  const groups = rankCommands(commands, '', [])
  assert.deepEqual(groups.map((g) => g.group), ['Actions', 'Pages'])
  assert.deepEqual(groups[0]!.items.map((x) => x.id), ['a', 'c'])
})

test('pushRecent dedupes, moves to front and caps the list', () => {
  assert.deepEqual(pushRecent(['a', 'b'], 'b'), ['b', 'a'])
  let ids: string[] = []
  for (let i = 0; i < 20; i++) ids = pushRecent(ids, `id-${i}`)
  assert.equal(ids.length, MAX_RECENTS)
  assert.equal(ids[0], 'id-19')
})

test('registry register/unregister, duplicate overwrite and async sources', async () => {
  const registry = new CommandRegistry()
  const a = cmd('a', 'Alpha', 'Actions')
  const b = cmd('b', 'Beta', 'Pages')
  const off = registry.register(a)
  registry.register(b)
  assert.deepEqual(registry.list().map((x) => x.id), ['a', 'b'])
  registry.register(cmd('a', 'Alpha 2', 'Actions'))
  assert.equal(registry.list().find((x) => x.id === 'a')!.title, 'Alpha 2')
  off() // old handle must not remove the overwritten command
  assert.equal(registry.list().find((x) => x.id === 'a')!.title, 'Alpha 2')

  registry.registerSource({ id: 'static-dup', get: () => [cmd('a', 'Shadow', 'X'), cmd('c', 'Gamma', 'Chats')] })
  registry.registerSource({ id: 'async', get: async () => [cmd('d', 'Delta', 'Chats')] })
  registry.registerSource({ id: 'broken', get: () => { throw new Error('boom') } })
  const collected = await registry.collect('')
  assert.deepEqual(collected.map((x) => x.id), ['a', 'b', 'c', 'd'])
  assert.equal(collected.find((x) => x.id === 'a')!.title, 'Alpha 2', 'sources must not shadow static commands')
})
