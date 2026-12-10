// Moltis service worker (injectManifest): offline shell, agent media cache, web-push handlers.
// Own file instead of the generated Workbox SW so push handlers are guaranteed to be registered.
// Deliberately does NOT intercept app assets (/_nuxt chunks, css, fonts): re-serving them from a
// cache raced the page's own loads and produced random ERR_FAILED / failed dynamic imports.
// TS types `self` as Window; inside a service worker it is the SW global scope.
const sw = self as unknown as ServiceWorkerGlobalScope
sw.importScripts('/sw/push.js')

const PRECACHE = 'moltis-precache'
const MEDIA = 'moltis-media'
const SHELL = '/index.html'
const MEDIA_MAX = 300
const MEDIA_TTL = 30 * 24 * 60 * 60 * 1000

sw.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE).then((cache) => cache.addAll(['/', SHELL, '/manifest.webmanifest'])).then(() => sw.skipWaiting()),
  )
})

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== PRECACHE && k !== MEDIA).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  )
})

async function trimMedia() {
  const cache = await caches.open(MEDIA)
  const entries = await cache.keys()
  if (entries.length <= MEDIA_MAX) return
  await Promise.all(entries.slice(0, entries.length - MEDIA_MAX).map((req) => cache.delete(req)))
}

async function cacheFirst(request: Request, cacheName: string, ttl?: number) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(request)
  const fresh = hit && (!ttl || Date.now() - (Number(hit.headers.get('x-cached-at')) || 0) < ttl)
  if (fresh) return hit
  try {
    const res = await fetch(request)
    // Only plain 2xx responses are cached; opaque (status 0) and errors go straight back untouched.
    if (res && res.ok) {
      try {
        // A network response's headers are immutable (even on a clone), so rebuild with new Headers.
        const copy = res.clone()
        const headers = new Headers(copy.headers)
        headers.set('x-cached-at', String(Date.now()))
        await cache.put(request, new Response(copy.body, { status: copy.status, statusText: copy.statusText, headers }))
        if (cacheName === MEDIA) trimMedia()
      } catch {}
    }
    return res
  } catch (err) {
    if (hit) return hit
    throw err
  }
}

sw.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== sw.location.origin) return
  // Navigations: network first, cached shell only when the network is gone.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => (await caches.match(SHELL)) || (await caches.match('/')) || Response.error()),
    )
    return
  }
  // Agent media only; every app asset goes straight to the network.
  if (url.pathname.startsWith('/api/sessions/') && url.pathname.includes('/media/')) {
    event.respondWith(cacheFirst(req, MEDIA, MEDIA_TTL))
  }
})
