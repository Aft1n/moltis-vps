// What the user already did with an interactive generative-UI card (confirm, form, poll, choices, actions).
// A card is answered once: afterwards it shows what was chosen and stops accepting clicks, so a stale
// "Send it" cannot fire twice. Stored per device (localStorage), keyed by chat + card content.
import { ref } from 'vue'

export interface GenResolution {
  /** Short label of what was chosen ("Send it", "Cancelled", "Submitted", "Fast"). */
  label: string
  /** 'yes' = went ahead, 'no' = declined, 'done' = submitted/picked something neutral. */
  outcome: 'yes' | 'no' | 'done'
  at: number
}

const KEY = 'moltis:gen-resolved'
const MAX = 300
const entries = ref<Record<string, GenResolution>>({})
let loaded = false

function load() {
  if (loaded || !import.meta.client) return
  loaded = true
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) || '{}')
    if (raw && typeof raw === 'object') entries.value = raw as Record<string, GenResolution>
  } catch { /* private mode or bad data */ }
}

/** FNV-1a over the card JSON: a stable id that survives reloads and streaming re-parses. */
export function genBlockId(chatKey: string, block: unknown): string {
  const s = JSON.stringify(block)
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return `${chatKey}:${(h >>> 0).toString(36)}`
}

export function useGenResolved() {
  load()
  const get = (id: string): GenResolution | undefined => entries.value[id]
  function resolve(id: string, resolution: Omit<GenResolution, 'at'>) {
    const next = { ...entries.value, [id]: { ...resolution, at: Date.now() } }
    const keys = Object.keys(next)
    // Oldest first out: insertion order is chronological for string keys.
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX))) delete next[k]
    entries.value = next
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode */ }
  }
  return { get, resolve }
}
