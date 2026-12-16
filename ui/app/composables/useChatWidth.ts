export type ChatWidth = 'comfortable' | 'wide' | 'full'

const KEY = 'moltis-chat-width'

/** Chat column width preference (persisted). The ui plugin stamps it on <html data-chat-width>. */
export function useChatWidth() {
  const mode = useLocalStorage<ChatWidth>(KEY, 'comfortable')
  return { mode }
}
