// Deterministic checks for session pins, ordering and organize fallback.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SESSION_PINS_KEY, applyLocalPins, bumpSessionActivity, callOrganize, isUnknownMethodError, readLocalPins,
  sortSessions, writeLocalPins, type OrganizeCache,
} from './sessionOrganize.ts'

function memStorage() {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v) },
  }
}

test('sort: pinned first, then main, then recency', () => {
  const items = [
    { key: 'old', updatedAt: 10 },
    { key: 'main', updatedAt: 5 },
    { key: 'new', updatedAt: 30 },
    { key: 'pinned-old', pinned: true, updatedAt: 1 },
    { key: 'pinned-new', pinned: true, updatedAt: 20 },
  ]
  assert.deepEqual(sortSessions(items).map((s) => s.key), ['pinned-new', 'pinned-old', 'main', 'new', 'old'])
  // Server order may already be pinned-first; applying the rule again is stable.
  assert.deepEqual(sortSessions(sortSessions(items)).map((s) => s.key), ['pinned-new', 'pinned-old', 'main', 'new', 'old'])
})

test('sort: pinned main stays ahead of other pinned chats', () => {
  const items = [
    { key: 'pinned-chat', pinned: true, updatedAt: 99 },
    { key: 'main', pinned: true, updatedAt: 1 },
    { key: 'main', updatedAt: 100 },
  ]
  assert.deepEqual(sortSessions(items).map((s) => s.key), ['main', 'pinned-chat', 'main'])
})

test('local activity bump moves a routine chat to the top under main and never moves time backwards', () => {
  const items = [
    { key: 'old', updatedAt: 10 },
    { key: 'main', updatedAt: 5 },
    { key: 'cron:routine-solis', updatedAt: 12 },
    { key: 'new', updatedAt: 30 },
  ]
  const bumped = bumpSessionActivity(items, 'cron:routine-solis', 50)
  assert.deepEqual(sortSessions(bumped).map((s) => s.key), ['main', 'cron:routine-solis', 'new', 'old'])
  assert.equal(bumpSessionActivity(bumped, 'cron:routine-solis', 40), bumped)
  assert.equal(bumpSessionActivity(items, 'missing', 99), items)
})

test('activity bump ignores a tombstoned session', () => {
  const items = [{ key: 'dead', updatedAt: 10 }, { key: 'live', updatedAt: 10 }]
  const now = Date.now()
  const tombstones = { dead: now }
  assert.equal(bumpSessionActivity(items, 'dead', now + 1000, tombstones), items)
  assert.equal(bumpSessionActivity(items, 'live', now + 1000, tombstones)[1]!.updatedAt, now + 1000)
})

test('local pin merge: server pins win, local pins fill unsupported servers', () => {
  const entries = [
    { key: 'a', updatedAt: 1 },
    { key: 'b', pinned: false, updatedAt: 2 },
    { key: 'main', updatedAt: 3 },
  ]
  const merged = applyLocalPins(entries, ['b', 'c'])
  assert.deepEqual(merged.map((e) => [e.key, e.pinned]), [['a', false], ['b', true], ['main', false]])
  const sorted = sortSessions(merged)
  assert.deepEqual(sorted.map((e) => e.key), ['b', 'main', 'a'])
})

test('local pins storage round-trip dedupes and ignores corrupt values', () => {
  const store = memStorage()
  writeLocalPins(['b', 'a', 'b'], store)
  assert.equal(store.data.get(SESSION_PINS_KEY), JSON.stringify(['b', 'a']))
  assert.deepEqual(readLocalPins(store), ['b', 'a'])
  store.setItem(SESSION_PINS_KEY, '{not json')
  assert.deepEqual(readLocalPins(store), [])
  assert.deepEqual(readLocalPins(null), [])
})

test('organize: uses sessions.organize when available', async () => {
  const calls: Array<[string, Record<string, unknown>]> = []
  const rpc = async (method: string, params: Record<string, unknown>) => { calls.push([method, params]) }
  const cache: OrganizeCache = { unsupported: false }
  assert.equal(await callOrganize(rpc, 'session:1', { pinned: true }, cache), 'organize')
  assert.deepEqual(calls, [['sessions.organize', { key: 'session:1', pinned: true }]])
  assert.equal(cache.unsupported, false)
})

test('organize: falls back to sessions.patch once and caches unsupported', async () => {
  const calls: string[] = []
  const rpc = async (method: string) => {
    calls.push(method)
    if (method === 'sessions.organize') throw new Error('unknown method: sessions.organize')
  }
  const cache: OrganizeCache = { unsupported: false }
  assert.equal(await callOrganize(rpc, 'session:1', { pinned: true }, cache), 'patch')
  assert.equal(cache.unsupported, true)
  assert.equal(await callOrganize(rpc, 'session:2', { projectId: 'p1' }, cache), 'patch')
  assert.deepEqual(calls, ['sessions.organize', 'sessions.patch', 'sessions.patch'])
})

test('organize: non-unknown errors propagate and do not poison the cache', async () => {
  const rpc = async () => { throw new Error('session not found') }
  const cache: OrganizeCache = { unsupported: false }
  await assert.rejects(callOrganize(rpc, 'session:1', { projectId: 'missing' }, cache), /session not found/)
  assert.equal(cache.unsupported, false)
  assert.equal(isUnknownMethodError(new Error('no such method')), true)
  assert.equal(isUnknownMethodError({ code: 'UNKNOWN_METHOD', message: 'x' }), true)
  assert.equal(isUnknownMethodError(new Error('permission denied')), false)
})
