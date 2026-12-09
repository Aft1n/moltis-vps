// Moltis service worker (injectManifest): precache the app shell, serve an offline fallback,
// cache agent media, and host the web-push handlers.
// Own file instead of the generated Workbox SW so push handlers are guaranteed to be registered.
// TS types `self` as Window; inside a service worker it is the SW global scope.
const sw = self as unknown as ServiceWorkerGlobalScope & {
  readonly __WB_MANIFEST?: Array<PrecacheEntry | string>
}
sw.importScripts('/sw/push.js')

interface PrecacheEntry { url?: string }
const manifest = sw.__WB_MANIFEST ?? []

const PRECACHE = 'moltis-precache'
const MEDIA = 'moltis-media'
const SHELL = '/index.html'
const MEDIA_MAX = 300
const MEDIA_TTL = 30 * 24 * 60 * 60 * 1000

sw.addEventListener('install', (event) => {
  const urls = manifest
    .map((entry) => (typeof entry === 'string' ? entry : entry.url))
    .filter((url): url is string => Boolean(url))
  event.waitUntil(
    caches.open(PRECACHE).then((cache) => cache.addAll(urls.length ? urls : [SHELL, '/manifest.webmanifest'])).then(() => sw.skipWaiting()),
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
    if (res && (res.ok || res.type === 'opaque')) {
      const copy = new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers })
      copy.headers.set('x-cached-at', String(Date.now()))
      cache.put(request, copy)
      if (cacheName === MEDIA) trimMedia()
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
  // Never touch the live gateway.
  if (url.pathname.startsWith('/api/') && !url.pathname.includes('/media/')) return
  if (url.pathname.startsWith('/ws/') || url.pathname.startsWith('/share/')) return
  if (url.pathname.startsWith('/api/sessions/') && url.pathname.includes('/media/')) {
    event.respondWith(cacheFirst(req, MEDIA, MEDIA_TTL))
    return
  }
  if (url.pathname.startsWith('/_nuxt/') || /\.(css|js|woff2|png|svg|ico)$/.test(url.pathname)) {
    event.respondWith(cacheFirst(req, PRECACHE, 0))
    return
  }
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => (await caches.match(SHELL)) || (await caches.match('/')) || Response.error()),
    )
  }
})
