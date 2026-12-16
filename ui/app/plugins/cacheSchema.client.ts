// One-time cache schema bump: drop old session/message caches so deleted or old mock-gateway rows
// cannot survive a reload. Keeps outbox queue/files, auth/bootstrap, pins, theme and other settings.
import { del, delWhere, get, keys, set } from '~/core/persist'
import { BTW_KEY } from '~/utils/ephemeral'
import { isAudioFile } from '~/utils/audio'
import type { OutboxFile } from '~/utils/outbox'

const SCHEMA_KEY = 'moltis:cache-schema'
const SCHEMA_VERSION = 3

export default defineNuxtPlugin(async () => {
  let current = 0
  try { current = Number(localStorage.getItem(SCHEMA_KEY) || '0') || 0 } catch { /* private mode */ }
  if (current >= SCHEMA_VERSION) return

  try {
    for (const k of Object.keys(localStorage)) {
      if (k === 'moltis:ui:sessions' || k.startsWith('moltis:ui:chat-keys')) localStorage.removeItem(k)
    }
  } catch { /* private mode */ }
  // Server-backed sidechat copies rehydrate from the server; keep device-local threads.
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(BTW_KEY) || '[]')
    if (Array.isArray(raw)) {
      const kept = raw.filter((t) => t && typeof t === 'object' && !('serverKey' in (t as Record<string, unknown>)))
      if (kept.length !== raw.length) localStorage.setItem(BTW_KEY, JSON.stringify(kept))
    }
  } catch {
    try { localStorage.removeItem(BTW_KEY) } catch { /* private mode */ }
  }
  await delWhere((key) => !key.startsWith('outbox-files:'))
  // v3: audio is never stored in chats; drop cached message history (clears legacy audio refs).
  await delWhere((key) => key.startsWith('chat:'))
  for (const key of await keys((k) => k.startsWith('outbox-files:'))) {
    const files = (await get<OutboxFile[]>(key))?.data ?? []
    const kept = files.filter((f) => !isAudioFile(f))
    if (kept.length === files.length) continue
    if (kept.length) await set(key, kept)
    else await del(key)
  }
  try { localStorage.setItem(SCHEMA_KEY, String(SCHEMA_VERSION)) } catch { /* private mode */ }
})
