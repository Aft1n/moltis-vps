/* Web push handlers, imported into the generated Workbox service worker (importScripts). */
/* eslint-disable no-restricted-globals */
const STATE_CACHE = 'moltis-state'
const DISABLED_KEY = '/__moltis__/push-disabled'

function tagFor(data) {
  return data.sessionKey ? `moltis:session:${data.sessionKey}` : 'moltis:general'
}

function urlFor(data) {
  if (data.sessionKey) return `/c/${encodeURIComponent(data.sessionKey)}`
  try {
    const u = new URL(data.url || '/', self.location.origin)
    if (u.origin !== self.location.origin) return '/'
    // native UI links look like /chats/<a>/<b>; map to our /c/<key> route
    const m = u.pathname.match(/^\/chats\/(.+)$/)
    return m ? `/c/${encodeURIComponent(m[1].replace(/\//g, ':'))}` : u.pathname + u.search
  } catch {
    return '/'
  }
}

async function sessionVisible(url) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  return clients.some((c) => c.visibilityState === 'visible' && c.focused && new URL(c.url).pathname === url)
}

function cleanBody(text) {
  let s = String(text || '')
  s = s.replace(/(^|\n)[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*(?:ui|moltis-ui|moltis_ui|genui|a2ui)[^\n]*\n[\s\S]*?(?:\n[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*(?=\n|$)|$)/gi, '$1')
  s = s.split('\n').filter((l) => !/["“”'‘’]?blocks["“”'‘’]?\s*:|^\s*[\]}]\s*[\]}]*\s*$/.test(l)).join('\n')
  return s.replace(/\s+/g, ' ').trim()
}

async function show(data) {
  const tag = tagFor(data)
  const url = urlFor(data)
  const existing = (await self.registration.getNotifications({ tag })) || []
  const prev = existing.reduce((n, x) => n + ((x.data && x.data.count) || 1), 0)
  const count = prev + 1
  const cleaned = cleanBody(data.body) || 'New reply from your assistant'
  const body = cleaned + (count > 1 ? `\n… and ${count - 1} earlier message${count === 2 ? '' : 's'}` : '')
  const silent = data.silent === true || (await sessionVisible(url))
  await self.registration.showNotification(data.title || 'Moltis', {
    body,
    tag,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    renotify: !silent,
    silent,
    requireInteraction: data.requireInteraction === true,
    timestamp: data.timestamp ? Date.parse(data.timestamp) || Date.now() : Date.now(),
    data: { url, count, sessionKey: data.sessionKey },
    vibrate: silent ? undefined : [80, 40, 80],
    actions: [{ action: 'open', title: 'Open' }, { action: 'dismiss', title: 'Dismiss' }],
  })
  if (self.navigator.setAppBadge) {
    const all = await self.registration.getNotifications()
    self.navigator.setAppBadge(all.reduce((n, x) => n + ((x.data && x.data.count) || 1), 0)).catch(() => {})
  }
}

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(show(data))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  if (event.action === 'dismiss') return
  // Only allow same-origin in-app paths from notification payloads.
  let url = '/'
  try {
    const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin)
    if (target.origin === self.location.origin && (target.pathname.startsWith('/c/') || target.pathname === '/')) {
      url = target.pathname + target.search + target.hash
    }
  } catch {
    url = '/'
  }
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const client = clients.find((c) => new URL(c.url).origin === self.location.origin)
    if (client) {
      await client.focus()
      client.postMessage({ type: 'navigate', url })
      return
    }
    await self.clients.openWindow(url)
  })())
})

self.addEventListener('notificationclose', () => {
  if (!self.navigator.clearAppBadge) return
  self.registration.getNotifications().then((all) => {
    if (!all.length) self.navigator.clearAppBadge().catch(() => {})
  })
})

// Browser rotated the endpoint: re-register unless the user turned push off.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const state = await caches.open(STATE_CACHE)
    if (await state.match(DISABLED_KEY)) return
    let sub = event.newSubscription
    if (!sub) {
      const r = await fetch('/api/push/vapid-key')
      if (!r.ok) return
      const { public_key } = await r.json()
      sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: public_key })
    }
    const json = sub.toJSON()
    await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint, keys: json.keys, replaces: event.oldSubscription && event.oldSubscription.endpoint }),
    })
  })().catch(() => {}))
})
