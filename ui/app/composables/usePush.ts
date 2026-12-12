import { api } from '~/core/api'
import { errMsg } from '~/api/shared'

// Web push (server endpoints under /api/push/*, same protocol as the native Moltis UI).
const STATE_CACHE = 'moltis-state'
const ENABLED_KEY = '/__moltis__/push-enabled'
const DISABLED_KEY = '/__moltis__/push-disabled'

const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const isSafari = typeof navigator !== 'undefined' && /Safari/.test(navigator.userAgent) && !/Chrome|CriOS|Edg/.test(navigator.userAgent)
const isStandalone = typeof window !== 'undefined'
  && (window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true)
// Safari only delivers web push to an app added to the Dock / Home Screen; subscribing elsewhere just hangs.
const needsInstall = computed(() => supported && isSafari && !isStandalone)

/** Reject instead of spinning forever when a browser promise never settles. */
function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), ms)
    p.then((v) => { clearTimeout(t); resolve(v) }, (e) => { clearTimeout(t); reject(e) })
  })
}
const subscribed = ref(false)
const busy = ref(false)
const permission = ref<NotificationPermission>(supported ? Notification.permission : 'denied')
/** Why the last enable attempt failed — shown in Settings → Notifications. */
const lastError = ref('')
/** Registration probe: does a controlling worker exist, and does its URL carry the per-build `?v=`? */
const registration = ref<{ ready: boolean; scriptURL: string | null } | null>(null)
const endpoint = ref<string | null>(null)
/** Set when presence had to re-register a subscription the server had forgotten. */
const recovered = ref(false)
let recovering = false
let lastRecoveryAt = 0
const RECOVERY_COOLDOWN_MS = 60_000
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
  endpoint.value = sub?.endpoint ?? null
  subscribed.value = !!sub
}

/** Resolve the worker without hanging: Settings shows whether the phone's registration is live. */
async function probeRegistration() {
  if (!supported) { registration.value = { ready: false, scriptURL: null }; return }
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 4_000)),
  ]).catch(() => null)
  registration.value = { ready: !!reg, scriptURL: reg?.active?.scriptURL ?? null }
}

async function refreshDevice() {
  await refresh()
  await probeRegistration()
}

async function enable() {
  busy.value = true
  lastError.value = ''
  try {
    if (!supported) throw new Error('Notifications are not supported on this device')
    if (needsInstall.value) throw new Error('On Safari, add Moltis to your Dock or Home Screen first, then turn notifications on.')
    if (permission.value === 'denied') throw new Error('Notifications are blocked in your browser settings for this site.')
    permission.value = await withTimeout(Notification.requestPermission(), 10_000, 'The permission prompt did not answer. Try again.')
    if (permission.value !== 'granted') throw new Error('Notifications were blocked. Allow them in your browser settings.')
    const { public_key } = await api<{ public_key: string }>('/api/push/vapid-key')
    const reg = await withTimeout(navigator.serviceWorker.ready, 10_000, "The app is still loading its service worker. Reload once and try again.")
    const existing = await withTimeout(reg.pushManager.getSubscription(), 8_000, "The browser didn't answer about existing notifications. Reload and try again.")
    const sub = existing ?? await withTimeout(
      reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(public_key) }),
      25_000,
      "The browser's push service didn't answer. Check your connection, or try Chrome/Safari with the app installed.",
    )
    await api('/api/push/subscribe', {
      method: 'POST',
      // revive: an explicit Enable clears a durable revocation marker (server answers 410 without it).
      body: { endpoint: sub.endpoint, keys: { p256dh: b64url(sub.getKey('p256dh')), auth: b64url(sub.getKey('auth')) }, revive: true },
    })
    endpoint.value = sub.endpoint
    subscribed.value = true
    await setIntent(true)
    reportPresence(true)
  } catch (e) {
    // Surface the exact text: a silent failure is what left phones unregistered.
    lastError.value = errMsg(e)
    useToast().error("Couldn't enable notifications", lastError.value)
    throw e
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
    endpoint.value = null
    subscribed.value = false
  } finally {
    busy.value = false
  }
}

/** The server revoked this endpoint: forget it locally, without re-registering. */
async function disableRevoked() {
  endpoint.value = null
  subscribed.value = false
  recovered.value = false
  lastPresence = ''
  const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined)
  const sub = await reg?.pushManager.getSubscription().catch(() => undefined)
  await sub?.unsubscribe().catch(() => {})
  await setIntent(false)
}

/** Presence 404: the server forgot this endpoint. Register a fresh subscription once, then re-report. */
async function recoverUnknown(seenEndpoint: string) {
  if (recovering || Date.now() - lastRecoveryAt < RECOVERY_COOLDOWN_MS) return
  recovering = true
  lastRecoveryAt = Date.now()
  lastPresence = ''
  try {
    const reg = await withTimeout(navigator.serviceWorker.ready, 10_000, 'The service worker is not ready.')
    const current = await withTimeout(reg.pushManager.getSubscription(), 8_000, "The browser didn't answer about notifications.")
    // Another tab may already have replaced the subscription: adopt it instead of subscribing again.
    if (current && current.endpoint !== seenEndpoint) {
      endpoint.value = current.endpoint
      subscribed.value = true
      reportPresence(true)
      return
    }
    await current?.unsubscribe().catch(() => {})
    const { public_key } = await api<{ public_key: string }>('/api/push/vapid-key')
    const fresh = await withTimeout(
      reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(public_key) }),
      25_000,
      "The browser's push service didn't answer.",
    )
    await api('/api/push/subscribe', {
      method: 'POST',
      // No revive: a 404 means forgotten, not explicitly revoked.
      body: { endpoint: fresh.endpoint, keys: { p256dh: b64url(fresh.getKey('p256dh')), auth: b64url(fresh.getKey('auth')) } },
    })
    endpoint.value = fresh.endpoint
    subscribed.value = true
    recovered.value = true
    await setIntent(true)
    reportPresence(true)
  } catch {
    // Retry on a later presence event; the cooldown bounds a server that keeps rejecting the fresh one.
  } finally {
    recovering = false
  }
}

/** Tell the server which chat this device is looking at so it doesn't push what you're already reading. */
function reportPresence(force = false, sessionKey: string | null = currentSession()) {
  if (!endpoint.value) return
  const visible = document.visibilityState === 'visible'
  const state = `${visible}:${sessionKey}`
  if (!force && state === lastPresence) return
  lastPresence = state
  const payload = { endpoint: endpoint.value, session_key: visible ? sessionKey : null, visible, client_id: clientId, sequence: ++sequence, intent_generation: 0 }
  fetch('/api/push/presence', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify(payload),
  }).then((response) => {
    if (response.ok) return
    // Let the next focus/visibility event retry the current state.
    lastPresence = ''
    if (response.status === 404) void recoverUnknown(payload.endpoint)
    else if (response.status === 410) void disableRevoked()
  }).catch(() => { lastPresence = '' })
}

function currentSession() {
  const m = location.pathname.match(/^\/c\/([^/]+)/)
  return m ? decodeURIComponent(m[1]!) : null
}

/** `const push = usePush(); await push.enable()`. */
export function usePush() {
  return {
    supported,
    subscribed: readonly(subscribed),
    busy: readonly(busy),
    permission: readonly(permission),
    lastError: readonly(lastError),
    /** The subscription was silently re-registered after the server had forgotten it. */
    recovered: readonly(recovered),
    registration: readonly(registration),
    endpoint: readonly(endpoint),
    needsInstall,
    enable,
    disable,
    refresh,
    probeRegistration,
    refreshDevice,
    reportPresence,
  }
}
