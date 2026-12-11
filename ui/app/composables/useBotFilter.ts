// Sidebar bot filter: which persona's (or team's) chats the sidebar shows, and who a new chat starts with.
// One app-wide ref, persisted so the choice survives reloads. `null` = all chats.
import type { Ref } from 'vue'
import type { CrewMember } from '~/composables/useCrew'

let botId: Ref<string | null> | undefined

export function useBotFilter() {
  botId ??= useLocalStorage<string | null>('moltis:sidebar-bot', null)
  const id = botId
  const select = (next: string | null) => { id.value = next && next !== id.value ? next : null }
  const clear = () => { id.value = null }
  return { botId: id, select, clear }
}

/** Agent ids whose chats belong to `m`: itself, plus every member when it is a team. */
export const botScope = (m: CrewMember) => [m.id, ...(m.team?.members ?? [])]
