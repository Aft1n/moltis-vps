// Per-agent avatar overrides, persisted locally and shared reactively across every UiAgentAvatar.
import type { AvatarStyle } from '~/utils/avatar'

export interface AgentAvatar { seed: string; style: AvatarStyle }

const KEY = 'moltis:agent-avatars'
const entries = ref<Record<string, AgentAvatar>>({})
let loaded = false

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(entries.value)) } catch { /* private mode */ }
}

export function useAgentAvatars() {
  if (!loaded) {
    loaded = true
    if (import.meta.client) {
      try {
        const raw = localStorage.getItem(KEY)
        if (raw) entries.value = JSON.parse(raw) as Record<string, AgentAvatar>
      } catch { /* private mode or bad data */ }
    }
  }
  const get = (id: string) => entries.value[id]
  const set = (id: string, avatar: AgentAvatar) => {
    entries.value = { ...entries.value, [id]: avatar }
    persist()
  }
  const reset = (id: string) => {
    if (!(id in entries.value)) return
    const next = { ...entries.value }
    delete next[id]
    entries.value = next
    persist()
  }
  const all = () => entries.value
  return { avatars: entries, get, set, reset, all }
}
