// Wire approval bookkeeping to the browser: OS notification via the app's
// service worker, app/tab badge, title count, and routing to the chat.

import { onScopeDispose, watch } from 'vue'
import { useChatStore } from '~/stores/chat'
import { ApprovalAlerts, approvalUrl, type ApprovalEffects, type ApprovalItem } from '~/utils/approvalAlerts'

type BadgeNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
}

async function showNotification(title: string, options: NotificationOptions): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.ready
    if (registration) {
      await registration.showNotification(title, options)
      return
    }
    if (typeof Notification !== 'undefined') new Notification(title, options)
  } catch {
    // Notifications are best effort; the banner and badge still apply.
  }
}

async function closeNotifications(tag: string): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.ready
    const notes = await registration?.getNotifications({ tag })
    notes?.forEach((n) => n.close())
  } catch {
    // ignore
  }
}

export function useApprovalAlerts() {
  const chat = useChatStore()
  const alerts = new ApprovalAlerts()
  let baseTitle: string | null = null

  const effects: ApprovalEffects = {
    showNotification,
    closeNotifications,
    setBadge(count) {
      const nav = navigator as BadgeNavigator
      const pending = count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.()
      void pending?.catch(() => {})
    },
    setTitleCount(count) {
      if (baseTitle === null) baseTitle = document.title
      document.title = count > 0 ? `(${count}) ${baseTitle}` : baseTitle
    },
    open(url) {
      void navigateTo(url)
    },
  }

  function context() {
    return {
      activeKey: chat.activeKey,
      hidden: document.hidden,
      focused: document.hasFocus(),
      notificationsGranted: typeof Notification !== 'undefined' && Notification.permission === 'granted',
    }
  }

  function sync(): void {
    alerts.sync(chat.approvals as ApprovalItem[], context(), effects)
  }

  const stop = watch(() => chat.approvals, sync, { deep: true, immediate: true })
  onScopeDispose(stop)

  return {
    open(item: ApprovalItem) {
      alerts.open(item, effects)
    },
    approvalUrl,
  }
}
