import { api } from '~/core/api'

// Web push (server endpoints under /api/push/*, same protocol as the native Moltis UI).
const STATE_CACHE = 'moltis-state'
const ENABLED_KEY = '/__moltis__/push-enabled'
const DISABLED_KEY = '/__moltis__/push-disabled'

const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const subscribed = ref(false)
const busy = ref(false)
const permission = ref<NotificationPermission>(supported ? Notification.permission : 'denied')
let endpoint: string | null = null
let sequence = 0
let lastPresence = ''
const clientId = (() => {
  try {
    const k = 'moltis-presence-client-id'
    const v = sessionStorage.getItem(k) ?? crypto.randomUUID()
    sessionStorage.setItem(k, v)
    return v
  } catch {
    return `${Date.now()}-${Math.random()}`
  }
})()

function b64url(buf: ArrayBuffer | null) {
  if (!buf) return ''
  let s = ''
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function keyBytes(b64: string) {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64.length / 4) * 4, '='))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}
async function setIntent(enabled: boolean) {
  try {
    const cache = await caches.open(STATE_CACHE)
    await Promise.all(enabled
      ? [cache.put(ENABLED_KEY, new Response('1')), cache.delete(DISABLED_KEY)]
      : [cache.put(DISABLED_KEY, new Response('1')), cache.delete(ENABLED_KEY)])
  } catch { /* the worker falls back to defaults */ }
}

async function refresh() {
  if (!supported) return
  permission.value = Notification.permission
  // Never touch pushManager without permission: on some platforms it can hang the renderer.
  if (permission.value !== 'granted') {
    subscribed.value = false
    return
  }
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  endpoint = sub?.endpoint ?? null
  subscribed.value = !!sub
}

async function enable() {
  if (!supported) throw new Error('Notifications are not supported on this device')
  busy.value = true
  try {
    permission.value = await Notification.requestPermission()
    if (permission.value !== 'granted') throw new Error('Notifications were blocked. Allow them in your browser settings.')
    const { public_key } = await api<{ public_key: string }>('/api/push/vapid-key')
    const reg = await navigator.serviceWorker.ready
    const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(public_key) })
    await api('/api/push/subscribe', {
      method: 'POST',
      // revive: an explicit Enable clears a durable revocation marker (server answers 410 without it).
      body: { endpoint: sub.endpoint, keys: { p256dh: b64url(sub.getKey('p256dh')), auth: b64url(sub.getKey('auth')) }, revive: true },
    })
    endpoint = sub.endpoint
    subscribed.value = true
    await setIntent(true)
    reportPresence(true)
  } finally {
    busy.value = false
  }
}

async function disable() {
  if (!supported) return
  busy.value = true
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await sub.unsubscribe().catch(() => {})
      await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {})
    }
    await setIntent(false)
    endpoint = null
    subscribed.value = false
  } finally {
    busy.value = false
  }
}

/** Tell the server which chat this device is looking at so it doesn't push what you're already reading. */
function reportPresence(force = false, sessionKey: string | null = currentSession()) {
  if (!endpoint) return
  const visible = document.visibilityState === 'visible'
  const state = `${visible}:${sessionKey}`
  if (!force && state === lastPresence) return
  lastPresence = state
  fetch('/api/push/presence', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({ endpoint, session_key: visible ? sessionKey : null, visible, client_id: clientId, sequence: ++sequence, intent_generation: 0 }),
  }).catch(() => { lastPresence = '' })
}

function currentSession() {
  const m = location.pathname.match(/^\/c\/([^/]+)/)
  return m ? decodeURIComponent(m[1]!) : null
}

/** `const push = usePush(); await push.enable()`. */
export function usePush() {
  return { supported, subscribed: readonly(subscribed), busy: readonly(busy), permission: readonly(permission), enable, disable, refresh, reportPresence }
}
