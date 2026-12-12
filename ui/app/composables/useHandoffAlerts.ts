// OS notification + title count for a `browser` handoff card that arrives while you are away. The card
// lives in the chat; the notification's click is routed back there by the service worker (sw/push.js).
import { onScopeDispose, watch } from 'vue'
import { useChatStore } from '~/stores/chat'
import { parseGenUi, splitGenUi, type GenBlock } from '~/utils/genui'
import { genBlockId, useGenResolved } from '~/composables/useGenResolved'
import type { ChatMessage } from '~/api/chat'

function blocksOf(m: ChatMessage): GenBlock[] {
  if (m.role !== 'assistant' || !m.text) return []
  try {
    return splitGenUi(m.text).filter((s) => s.kind === 'ui').flatMap((s) => parseGenUi(s.text))
  } catch {
    return []
  }
}

function hostOf(b: GenBlock): string {
  try {
    const host = new URL(String(b.url ?? '')).hostname.replace(/^www\./, '')
    if (host) return host
  } catch {
    // Fall through to the declared site or title.
  }
  return String(b.site ?? '').trim().replace(/^www\./, '') || String(b.title ?? '').trim() || 'this page'
}

async function show(title: string, body: string, tag: string, url: string): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.ready
    await registration?.showNotification(title, {
      body,
      tag,
      requireInteraction: true,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      data: { url },
    })
  } catch {
    // Notifications are best effort; the card still sits in the chat.
  }
}

export function useHandoffAlerts() {
  const chat = useChatStore()
  const resolved = useGenResolved()
  /** Messages older than this are history, however they reach the store. */
  const startedAt = Date.now()
  let trackedKey = ''
  let prevIds: string[] = []
  /** Assistant messages added while this chat is mounted (history loads are adopted quietly). */
  const fresh = new Set<string>()
  const notified = new Set<string>()
  let count = 0
  let baseTitle: string | null = null

  // Approvals paint their own "(n)" prefix from the bare title; doing the same keeps one clean prefix.
  // shortcut: its next sync can replace our count, upgrade if the two counts must add up.
  function paintTitle(): void {
    if (baseTitle === null) baseTitle = document.title.replace(/^\(\d+\)\s*/, '')
    document.title = count > 0 ? `(${count}) ${baseTitle}` : baseTitle
  }

  function resetTitle(): void {
    if (count === 0) return
    count = 0
    paintTitle()
  }

  function seed(list: readonly ChatMessage[]): void {
    fresh.clear()
    prevIds = list.map((m) => m.id)
  }

  function scan(): void {
    const key = chat.activeKey
    // A chat switch starts a fresh timeline: its history is never a notification.
    if (key !== trackedKey) {
      trackedKey = key
      seed(chat.messages)
      return
    }
    const ids = chat.messages.map((m) => m.id)
    // A plain append is the only way a live message arrives; a replace/merge is a history load.
    if (ids.length < prevIds.length || !prevIds.every((id, i) => ids[i] === id)) {
      // A history reconcile may keep a reply that started after mount: keep watching that one.
      const live = [...fresh].filter((id) => ids.includes(id))
      seed(chat.messages)
      for (const id of live) fresh.add(id)
      return
    }
    for (let i = prevIds.length; i < ids.length; i++) {
      // Creation time is the mount fence: a bulk history merge cannot pass it.
      const m = chat.messages[i]!
      if (m.createdAt >= startedAt) fresh.add(m.id)
    }
    prevIds = ids

    for (const m of chat.messages) {
      if (!fresh.has(m.id) || m.role !== 'assistant' || m.streaming) continue
      fresh.delete(m.id)
      for (const b of blocksOf(m)) {
        if (b.type !== 'browser' && b.type !== 'handoff') continue
        const id = genBlockId(key, b)
        if (notified.has(id) || resolved.get(id)) continue
        notified.add(id)
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') continue
        // Hidden, unfocused, or looking at another page: the card needs a notification, not a title bump only.
        if (!document.hidden && document.hasFocus() && location.pathname === `/c/${encodeURIComponent(key)}`) continue
        count += 1
        paintTitle()
        void show(`Needs you: ${hostOf(b)}`, b.reason || 'The page needs a human check before I can continue.', `moltis:handoff:${id}`, `/c/${encodeURIComponent(key)}`)
      }
    }
  }

  const stop = watch(() => chat.messages, scan, { deep: true, immediate: true })
  const onReturn = () => resetTitle()
  const onVisibility = () => { if (!document.hidden) resetTitle() }
  window.addEventListener('focus', onReturn)
  document.addEventListener('visibilitychange', onVisibility)
  onScopeDispose(() => {
    stop()
    window.removeEventListener('focus', onReturn)
    document.removeEventListener('visibilitychange', onVisibility)
  })
}
