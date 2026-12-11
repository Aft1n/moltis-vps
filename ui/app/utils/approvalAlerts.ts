// Approval alerts: notify the user about exec approval requests even when the
// chat they belong to is not open, and keep a badge/banner until resolved.
//
// Pure bookkeeping so it can be exercised by a harness without a browser.

export interface ApprovalItem {
  requestId: string
  command: string
  sessionKey?: string | null
}

export interface ApprovalAlertContext {
  activeKey: string
  hidden: boolean
  focused: boolean
  notificationsGranted: boolean
}

export interface ApprovalNotificationOptions {
  body: string
  tag: string
  requireInteraction: boolean
  data: { url: string }
  renotify?: boolean
}

export interface ApprovalEffects {
  showNotification(title: string, options: ApprovalNotificationOptions): void | Promise<void>
  closeNotifications(tag: string): void | Promise<void>
  setBadge(count: number): void
  setTitleCount(count: number): void
  open(url: string): void
}

export const approvalTag = (requestId: string) => `moltis:approval:${requestId}`

export const approvalUrl = (sessionKey?: string | null) =>
  sessionKey ? `/c/${encodeURIComponent(sessionKey)}` : '/'

export function truncateCommand(command: string, max = 120): string {
  const oneLine = command.replace(/\s+/g, ' ').trim()
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine
}

/** Should this approval raise an OS notification? */
export function shouldNotify(item: ApprovalItem, ctx: ApprovalAlertContext): boolean {
  if (!ctx.notificationsGranted) return false
  // Hidden/unfocused, or the request belongs to a chat the user is not reading.
  return ctx.hidden || !ctx.focused || (item.sessionKey ?? null) !== (ctx.activeKey ?? null)
}

export interface ApprovalBanner {
  requestId: string
  label: string
  count: number
  url: string
}

export function approvalBanner(items: ApprovalItem[]): ApprovalBanner | null {
  const first = items[0]
  if (!first) return null
  return {
    requestId: first.requestId,
    label: `Approval needed: ${truncateCommand(first.command, 96)}`,
    count: items.length,
    url: approvalUrl(first.sessionKey),
  }
}

export class ApprovalAlerts {
  private known = new Map<string, ApprovalItem>()

  /** Reconcile alerts with the store's pending approvals. */
  sync(items: ApprovalItem[], ctx: ApprovalAlertContext, effects: ApprovalEffects): void {
    const live = new Map<string, ApprovalItem>()
    for (const item of items) live.set(item.requestId, item)

    for (const [id, item] of this.known) {
      if (live.has(id)) continue
      void effects.closeNotifications(approvalTag(id))
      this.known.delete(id)
      void item
    }

    for (const item of items) {
      if (this.known.has(item.requestId)) continue
      this.known.set(item.requestId, item)
      if (shouldNotify(item, ctx)) {
        void effects.showNotification('Approval needed', {
          body: truncateCommand(item.command),
          tag: approvalTag(item.requestId),
          requireInteraction: true,
          data: { url: approvalUrl(item.sessionKey) },
        })
      }
    }

    effects.setBadge(items.length)
    effects.setTitleCount(items.length)
  }

  open(item: ApprovalItem, effects: ApprovalEffects): void {
    effects.open(approvalUrl(item.sessionKey))
  }
}
