// One click handler for every action chip (chat, history, side panel, Launchpad summary, cards):
// sends in the current chat, or opens an explicitly flagged new chat and sends its prompt there.
import { errMsg, uuid } from '~/api/shared'
import { useChatStore } from '~/stores/chat'
import { useSessions } from '~/api/sessions'
import { useToast } from '~/composables/useToast'
import { moltis } from '~/core/rpc'
import { chipTarget, parseChatAction } from '~/utils/chatAction'
import { shouldQueueSend } from '~/utils/outbox'

export interface ChatActionOptions {
  /** Chat the chip belongs to; defaults to the active chat. */
  sessionKey?: string
  /** Runs before sending in the current chat (agent binding); false aborts silently. */
  beforeSend?: () => Promise<boolean> | boolean
  /** Called with a fresh offline session key so the page can stamp the agent. */
  onOfflineSession?: (key: string) => void
  /** Agent to bind when a new-chat chip queues offline. */
  agentId?: string
}

export function useChatAction() {
  const chat = useChatStore()
  const sessions = useSessions()
  const toast = useToast()
  const router = useRouter()

  async function sendToChat(text: string, opts: Pick<ChatActionOptions, 'sessionKey' | 'beforeSend'> = {}): Promise<boolean> {
    const body = text.trim()
    if (!body) return false
    const key = opts.sessionKey || chat.activeKey
    if (opts.beforeSend && !(await opts.beforeSend())) return false
    try {
      const outcome = await chat.send({ text: body, sessionKey: key })
      if (outcome === 'failed') {
        toast.error("Couldn't send that", 'The message did not go through. Try again.')
        return false
      }
      return true
    } catch (e) {
      toast.error("Couldn't send that", errMsg(e))
      return false
    }
  }

  async function openNewChat(title: string, prompt: string, opts: ChatActionOptions = {}): Promise<boolean> {
    const source = opts.sessionKey || chat.activeKey
    const offline = typeof navigator !== 'undefined' && !navigator.onLine
    try {
      if (shouldQueueSend(moltis.state.status, offline)) {
        const key = `session:${uuid()}`
        opts.onOfflineSession?.(key)
        const outcome = await chat.send({ text: prompt, sessionKey: key, newSession: true, agentId: opts.agentId })
        if (outcome === 'failed') {
          toast.error("Couldn't start that chat", 'The prompt was not queued.')
          return false
        }
        await router.push(`/c/${encodeURIComponent(key)}`)
        return true
      }
      const key = await sessions.fork(source, { forkPoint: 0, label: title })
      await router.push({ path: `/c/${encodeURIComponent(key)}`, query: { q: prompt } })
      return true
    } catch (e) {
      toast.error("Couldn't start that chat", errMsg(e))
      return false
    }
  }

  /** Handle a chip/card action. Returns false when nothing was sent (empty or failed). */
  async function handleAction(raw: string, opts: ChatActionOptions = {}): Promise<boolean> {
    const target = chipTarget(parseChatAction(raw), opts.sessionKey || chat.activeKey)
    if (target.kind === 'noop') return false
    if (target.kind === 'send') return sendToChat(target.text, { ...opts, sessionKey: target.sessionKey })
    return openNewChat(target.title, target.prompt, { ...opts, sessionKey: target.sourceKey })
  }

  return { handleAction, sendToChat, openNewChat }
}
