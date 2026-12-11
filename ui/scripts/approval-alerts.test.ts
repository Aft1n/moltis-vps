// Approval alert harness: pending requests must notify, badge, banner, route, and clear.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ApprovalAlerts,
  approvalBanner,
  approvalTag,
  approvalUrl,
  shouldNotify,
  truncateCommand,
  type ApprovalEffects,
  type ApprovalItem,
} from '../app/utils/approvalAlerts.ts'

const item = (patch: Partial<ApprovalItem> = {}): ApprovalItem => ({
  requestId: 'req-1',
  command: 'touch /tmp/x',
  sessionKey: 'session:abc',
  ...patch,
})

function harness() {
  const events = {
    notifications: [] as { title: string; tag: string; body: string; url: string }[],
    closed: [] as string[],
    badge: -1,
    titleCount: -1,
    opened: [] as string[],
  }
  const effects: ApprovalEffects = {
    showNotification(title, options) {
      events.notifications.push({ title, tag: options.tag, body: options.body, url: options.data.url })
    },
    closeNotifications(tag) { events.closed.push(tag) },
    setBadge(n) { events.badge = n },
    setTitleCount(n) { events.titleCount = n },
    open(url) { events.opened.push(url) },
  }
  return { alerts: new ApprovalAlerts(), effects, events }
}

const hidden = { activeKey: 'session:abc', hidden: true, focused: false, notificationsGranted: true }
const focused = { activeKey: 'session:abc', hidden: false, focused: true, notificationsGranted: true }
const denied = { ...hidden, notificationsGranted: false }

test('hidden page: notification, badge, title and banner for an approval', () => {
  const { alerts, effects, events } = harness()
  alerts.sync([item()], hidden, effects)
  assert.equal(events.notifications.length, 1)
  assert.equal(events.notifications[0]?.tag, 'moltis:approval:req-1')
  assert.equal(events.notifications[0]?.body, 'touch /tmp/x')
  assert.equal(events.notifications[0]?.url, '/c/session%3Aabc')
  assert.equal(events.badge, 1)
  assert.equal(events.titleCount, 1)
  const banner = approvalBanner([item()])
  assert.equal(banner?.label, 'Approval needed: touch /tmp/x')
  assert.equal(banner?.count, 1)
})

test('focused on the same chat: banner and badge, no duplicate OS popup', () => {
  const { alerts, effects, events } = harness()
  alerts.sync([item()], focused, effects)
  assert.equal(events.notifications.length, 0)
  assert.equal(events.badge, 1)
  assert.notEqual(approvalBanner([item()]), null)
})

test('focused on another chat: notify for the unseen chat', () => {
  const { alerts, effects, events } = harness()
  const other = item({ sessionKey: 'session:other' })
  alerts.sync([other], focused, effects)
  assert.equal(events.notifications.length, 1)
  assert.equal(events.notifications[0]?.url, '/c/session%3Aother')
})

test('re-syncing the same list does not duplicate notifications', () => {
  const { alerts, effects, events } = harness()
  alerts.sync([item()], hidden, effects)
  alerts.sync([item()], hidden, effects)
  assert.equal(events.notifications.length, 1)
})

test('resolve removes notification tag, badge, title and banner', () => {
  const { alerts, effects, events } = harness()
  alerts.sync([item()], hidden, effects)
  alerts.sync([], hidden, effects)
  assert.deepEqual(events.closed, ['moltis:approval:req-1'])
  assert.equal(events.badge, 0)
  assert.equal(events.titleCount, 0)
  assert.equal(approvalBanner([]), null)
})

test('multiple pending: banner count, one tag each', () => {
  const { alerts, effects, events } = harness()
  alerts.sync([item(), item({ requestId: 'req-2' })], hidden, effects)
  assert.equal(events.notifications.length, 2)
  assert.equal(approvalBanner([item(), item({ requestId: 'req-2' })])?.count, 2)
})

test('click/open routes to the encoded session', () => {
  const { alerts, effects, events } = harness()
  alerts.open(item({ sessionKey: 'session:with space' }), effects)
  assert.deepEqual(events.opened, ['/c/session%3Awith%20space'])
  alerts.open(item({ sessionKey: null }), effects)
  assert.deepEqual(events.opened, ['/c/session%3Awith%20space', '/'])
})

test('permission missing: badge and banner still apply, no notification', () => {
  const { alerts, effects, events } = harness()
  alerts.sync([item()], denied, effects)
  assert.equal(events.notifications.length, 0)
  assert.equal(events.badge, 1)
})

test('helpers: tag, url, truncation', () => {
  assert.equal(approvalTag('x'), 'moltis:approval:x')
  assert.equal(approvalUrl(null), '/')
  assert.equal(truncateCommand('a\nb'), 'a b')
  assert.ok(truncateCommand('x'.repeat(200)).endsWith('…'))
  assert.equal(shouldNotify(item({ sessionKey: 's2' }), focused), true)
  assert.equal(shouldNotify(item(), focused), false)
})
