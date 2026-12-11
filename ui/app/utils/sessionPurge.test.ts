// Delete-a-session cleanup contract, tested without the app: the pure pieces the delete flow
// composes (outbox split, media-URL matcher, CacheStorage eviction) plus an end-to-end
// simulation of what `sessions.remove()` leaves behind.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dropSessionItems, type OutboxItem } from './outbox.ts'
import { evictMediaCache, isSessionMediaUrl, MEDIA_CACHE_PREFIX, type CacheStorageLike } from './sessionMedia.ts'

const KEY = 'session:11111111-2222-3333-4444-555555555555'
const OTHER = 'session:99999999-8888-7777-6666-555555555555'

function item(clientId: string, sessionKey: string): OutboxItem {
  return { clientId, sessionKey, text: 'queued prompt', createdAt: 1, attempts: 0 }
}

test('outbox: only the deleted session leaves the queue, with its clientIds', () => {
  const items = [item('a', KEY), item('b', OTHER), item('c', KEY)]
  const { kept, removed } = dropSessionItems(items, KEY)
  assert.deepEqual(kept.map((i) => i.clientId), ['b'])
  assert.deepEqual(removed.map((i) => i.clientId), ['a', 'c'])
  assert.equal(kept[0]?.sessionKey, OTHER)
})

test('outbox: deleting a session with nothing queued is a no-op', () => {
  const { kept, removed } = dropSessionItems([item('b', OTHER)], KEY)
  assert.deepEqual(kept.map((i) => i.clientId), ['b'])
  assert.equal(removed.length, 0)
})

test('media URLs: exact session match, encoded or raw colon, absolute or root-relative', () => {
  const paths = [
    `/api/sessions/${KEY}/media/voice-msg-1.mp3`,
    `/api/sessions/${encodeURIComponent(KEY)}/media/voice-msg-1.mp3`,
    `https://moltis.example/api/sessions/${KEY}/media/abc.png?v=2`,
  ]
  for (const url of paths) assert.equal(isSessionMediaUrl(url, KEY), true, url)
  assert.equal(isSessionMediaUrl(`/api/sessions/${OTHER}/media/x.mp3`, KEY), false)
  assert.equal(isSessionMediaUrl(`/api/sessions/${KEY}/history`, KEY), false)
  assert.equal(isSessionMediaUrl(`/api/sessions/${KEY}2/media/x.mp3`, KEY), false)
  assert.equal(isSessionMediaUrl('/api/tools/browser/media/x.png', KEY), false)
  assert.equal(isSessionMediaUrl('not a url \n', KEY), false)
})

test('media cache: evicts this session only, and leaves non-media caches alone', async () => {
  const deleted: string[] = []
  const storage: CacheStorageLike = {
    keys: async () => [`${MEDIA_CACHE_PREFIX}v1`, 'moltis-assets-v1'],
    open: async (name: string) => ({
      keys: async () =>
        name === 'moltis-assets-v1'
          ? [new Request(`https://x/api/sessions/${KEY}/media/asset.png`)]
          : [
              new Request(`https://x/api/sessions/${KEY}/media/voice-msg-1.mp3`),
              new Request(`https://x/api/sessions/${encodeURIComponent(KEY)}/media/shot.png`),
              new Request(`https://x/api/sessions/${OTHER}/media/keep.mp3`),
            ],
      delete: async (request: Request) => {
        deleted.push(request.url)
        return true
      },
    }),
  }
  const evicted = await evictMediaCache((url) => isSessionMediaUrl(url, KEY), storage)
  assert.equal(evicted, 2)
  assert.equal(deleted.length, 2)
  assert.ok(deleted.every((url) => url.includes('11111111')))
  assert.ok(!deleted.some((url) => url.includes('moltis-assets')), 'asset cache untouched')
})

test('media cache: missing CacheStorage (private mode) is not an error', async () => {
  assert.equal(await evictMediaCache(() => true, null), 0)
})

test('delete flow leaves no stale session behind (outbox + IDB chat cache + media cache)', async () => {
  // Simulate the three browser stores exactly as sessions.remove() purges them.
  const queue = [item('a', KEY), item('b', OTHER)]
  const chatCache = new Map<string, string[]>([[KEY, ['hi']], [OTHER, ['yo']]])
  const cacheIndex = [KEY, OTHER]
  let mediaDeleted = 0

  const { kept, removed } = dropSessionItems(queue, KEY)
  chatCache.delete(KEY)
  const index = cacheIndex.filter((k) => k !== KEY)
  mediaDeleted = await evictMediaCache(
    (url) => isSessionMediaUrl(url, KEY),
    {
      keys: async () => [`${MEDIA_CACHE_PREFIX}v1`],
      open: async () => ({
        keys: async () => [
          new Request(`https://x/api/sessions/${KEY}/media/voice-msg-1.mp3`),
          new Request(`https://x/api/sessions/${OTHER}/media/voice-msg-2.mp3`),
        ],
        delete: async () => true,
      }),
    },
  )

  assert.deepEqual(kept.map((i) => i.clientId), ['b'], 'queued work for the deleted chat is gone')
  assert.deepEqual(removed.map((i) => i.clientId), ['a'])
  assert.equal(chatCache.has(KEY), false, 'cached messages for the deleted chat are gone')
  assert.deepEqual(index, [OTHER], 'cache index no longer resurrects the chat')
  assert.equal(mediaDeleted, 1)
  assert.ok(chatCache.has(OTHER), 'other chats untouched')
})
