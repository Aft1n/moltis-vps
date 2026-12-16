// Deleted sessions stay deleted: tombstones survive cache and stale list responses, and a fresh
// authoritative list prunes cached rows the server no longer returns.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  TOMBSTONE_KEY, TOMBSTONE_TTL_MS,
  filterTombstoned, isTombstoned, mergeSessionEntries, pruneTombstones, readTombstones, tombstoneKeys, writeTombstones,
  type Tombstones,
} from './sessionTombstones.ts'

function memoryStorage() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
    data,
  }
}

const entry = (key: string, updatedAt = 1) => ({ key, updatedAt, label: key })
const NOW = 1_000_000

test('tombstones: add, persist, expire after 7 days, ignore corrupt storage', () => {
  const storage = memoryStorage()
  const map = tombstoneKeys(['session:a', 'session:b'], storage, NOW)
  assert.deepEqual(Object.keys(map).sort(), ['session:a', 'session:b'])
  assert.deepEqual(readTombstones(storage, NOW + 1000), map)
  assert.equal(storage.data.has(TOMBSTONE_KEY), true)

  const later = NOW + TOMBSTONE_TTL_MS
  assert.deepEqual(pruneTombstones(map, later), {})
  assert.deepEqual(readTombstones(storage, later), {})
  tombstoneKeys(['session:c'], storage, later)
  assert.deepEqual(readTombstones(storage, later), { 'session:c': later })

  storage.setItem(TOMBSTONE_KEY, '{not json')
  assert.deepEqual(readTombstones(storage, later), {})
  writeTombstones({ 'session:bad': 'nope' } as unknown as Tombstones, storage, later)
  assert.deepEqual(readTombstones(storage, later), {})
})

test('merge: authoritative full list prunes cached rows missing from the server', () => {
  const cached = [entry('session:stale', 10), entry('session:kept', 5)]
  const server = [entry('session:kept', 7), entry('session:new', 8)]
  const merged = mergeSessionEntries({ cached, server, now: NOW })
  assert.deepEqual(merged.map((e) => e.key), ['session:new', 'session:kept'])
  assert.equal(merged.find((e) => e.key === 'session:kept')?.updatedAt, 7, 'server refreshes cached row')
})

test('merge: open chat and outbox-pending keys survive a list that omits them', () => {
  const cached = [entry('session:open'), entry('session:queued'), entry('session:gone')]
  const merged = mergeSessionEntries({
    cached,
    server: [],
    keep: new Set(['session:open', 'session:queued']),
    now: NOW,
  })
  assert.deepEqual(merged.map((e) => e.key).sort(), ['session:open', 'session:queued'])
})

test('merge: a paginated page does not prune cached rows', () => {
  const cached = [entry('session:older', 1)]
  const merged = mergeSessionEntries({ cached, server: [entry('session:newer', 2)], authoritative: false, now: NOW })
  assert.deepEqual(merged.map((e) => e.key), ['session:newer', 'session:older'])
})

test('merge: tombstoned keys are filtered from both cache and stale server responses', () => {
  const tombstones = { 'session:dead': NOW }
  const merged = mergeSessionEntries({
    cached: [entry('session:dead'), entry('session:live')],
    server: [entry('session:dead'), entry('session:live')],
    tombstones,
    now: NOW + 1000,
  })
  assert.deepEqual(merged.map((e) => e.key), ['session:live'])

  // After expiry the tombstone no longer hides a server row.
  const expired = mergeSessionEntries({
    cached: [],
    server: [entry('session:dead')],
    tombstones,
    now: NOW + TOMBSTONE_TTL_MS,
  })
  assert.deepEqual(expired.map((e) => e.key), ['session:dead'])
})

test('delete flow: tombstone + local purge survives a stale list, a fresh list prunes neighbours', () => {
  const storage = memoryStorage()
  let cached = [entry('session:a'), entry('session:b'), entry('session:stale')]
  let tomb: Tombstones = {}
  const server = [entry('session:a'), entry('session:b'), entry('session:stale')]

  // User deletes session:a successfully.
  cached = cached.filter((e) => e.key !== 'session:a')
  tomb = tombstoneKeys(['session:a'], storage, NOW)

  // In-flight/stale list still carries session:a: it must not come back.
  const afterStale = mergeSessionEntries({ cached, server, tombstones: tomb, now: NOW + 1 })
  assert.deepEqual(afterStale.map((e) => e.key).sort(), ['session:b', 'session:stale'])

  // Fresh authoritative list no longer has session:stale: it is pruned too.
  const fresh = [entry('session:a'), entry('session:b')]
  const afterFresh = mergeSessionEntries({ cached: afterStale, server: fresh, tombstones: tomb, now: NOW + 2 })
  assert.deepEqual(afterFresh.map((e) => e.key), ['session:b'])
})

test('late session entry event cannot re-add a tombstoned key', () => {
  const tombstones = { 'session:dead': NOW }
  const live = entry('session:alive', 5)
  const lateEntry = { key: 'session:dead', updatedAt: NOW + 50, label: 'Late patch' }
  const merged = mergeSessionEntries({
    cached: [live],
    server: [lateEntry],
    tombstones,
    authoritative: false,
    now: NOW + 60,
  })
  assert.deepEqual(merged.map((e) => e.key), ['session:alive'])
})

test('hydration and save-time filtering drops cached tombstoned rows', () => {
  const tombstones = { 'session:dead': NOW }
  const cached = [entry('session:dead'), entry('session:alive')]
  assert.equal(isTombstoned('session:dead', tombstones, NOW + 1), true)
  assert.equal(isTombstoned('session:alive', tombstones, NOW + 1), false)
  assert.deepEqual(filterTombstoned(cached, tombstones, NOW + 1).map((e) => e.key), ['session:alive'])
  // Expired tombstone no longer hides a row.
  assert.equal(isTombstoned('session:dead', tombstones, NOW + TOMBSTONE_TTL_MS), false)
})
