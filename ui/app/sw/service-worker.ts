// Moltis service worker (build-sw): offline shell, hashed build assets, agent media, web-push.
// buildSW replaces `self.__WB_MANIFEST` with the hashed build manifest.
export {}
declare global { interface Window { __WB_MANIFEST?: Array<{ url: string; revision?: string | null } | string> } }

// TS types `self` as Window; inside a service worker it is the SW global scope.
const sw = self as unknown as ServiceWorkerGlobalScope
sw.importScripts('/sw/push.js')

const PRECACHE = 'moltis-precache'
const ASSETS = 'moltis-assets'
const MEDIA = 'moltis-media'
const SHELL = '/index.html'
const ASSET_MAX = 400
const MEDIA_MAX = 300
const MEDIA_TTL = 30 * 24 * 60 * 60 * 1000
const ASSET_PATH = /^\/_nuxt\/.*\.(js|css|woff2)$/

// Hashed build files, capped so an unusual build cannot balloon install.
// Manifest entries are root-relative without the leading slash; requests arrive with one.
const assetUrls = (self.__WB_MANIFEST ?? [])
  .map((entry: { url: string } | string) => {
    const clean = (typeof entry === 'string' ? entry : entry.url).split('?')[0] ?? ''
    const path = clean.startsWith('_nuxt/') ? `/${clean}` : clean
    return ASSET_PATH.test(path) ? path : ''
  })
  .filter((url: string) => !!url)
  .slice(0, ASSET_MAX)

sw.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // Each entry is best-effort: one missing file must never fail the whole install.
    const addAll = async (cacheName: string, urls: string[]) => {
      const cache = await caches.open(cacheName)
      await Promise.all(urls.map(async (url) => {
        try { await cache.add(url) } catch {}
      }))
    }
    try {
      await addAll(PRECACHE, ['/', SHELL, '/manifest.webmanifest'])
      await addAll(ASSETS, assetUrls)
    } catch {}
    await sw.skipWaiting()
  })())
})

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== PRECACHE && k !== ASSETS && k !== MEDIA).map((k) => caches.delete(k))))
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
  // Hashed build assets: the precache is the source of truth offline, network fills gaps.
  if (ASSET_PATH.test(url.pathname)) {
    event.respondWith(cacheFirst(req, ASSETS))
    return
  }
  // Agent media only; everything else goes straight to the network.
  if (url.pathname.startsWith('/api/sessions/') && url.pathname.includes('/media/')) {
    event.respondWith(cacheFirst(req, MEDIA, MEDIA_TTL))
  }
})
