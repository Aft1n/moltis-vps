// PWA glue: manual SW registration, "updated" toast after an auto-update reload, push state +
// presence reporting. The @vite-pwa/nuxt client plugin is off (registerPlugin: false) because it also
// registered an unversioned /service-worker.js next to ours; the module still provides a stub `$pwa`,
// so this plugin must NOT provide `pwa` (two providers throw "Cannot redefine property: $pwa").
// The install prompt is captured in app/composables/useInstall.ts.
export default defineNuxtPlugin(() => {
  const toast = useToast()
  const FLAG = 'moltis-sw-updated'

  if (import.meta.dev && 'serviceWorker' in navigator) {
    // Dev has no /service-worker.js (Nuxt's SPA fallback answers with index.html), so a worker left
    // from an earlier build can never update and keeps serving cached /_nuxt modules.
    navigator.serviceWorker.getRegistrations?.().then(async (regs) => {
      const hadController = !!navigator.serviceWorker.controller
      if (!regs.length && !hadController) return
      await Promise.all(regs.map((reg) => reg.unregister()))
      if ('caches' in window) {
        const keys = await caches.keys().catch(() => [])
        await Promise.all(keys.map((key) => caches.delete(key).catch(() => false)))
      }
      if (hadController && !sessionStorage.getItem('moltis-dev-sw-cleared')) {
        sessionStorage.setItem('moltis-dev-sw-cleared', '1')
        location.reload()
      }
    }).catch(() => {})
  } else if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    const hadController = !!navigator.serviceWorker.controller
    // A new worker replaced the old one mid-session: reload once so the page uses the new build.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return
      if (sessionStorage.getItem('moltis-sw-reloaded')) return
      sessionStorage.setItem('moltis-sw-reloaded', '1')
      sessionStorage.setItem(FLAG, '1')
      setTimeout(() => location.reload(), 300)
    })
    // Registered by hand (the PWA module's injectRegister is off): the build-stamped query is a new URL
    // per deploy, so Cloudflare's .js cache cannot hand a phone the previous worker.
    try {
      const version = useRuntimeConfig().public.serviceWorkerVersion
      navigator.serviceWorker.register(`/service-worker.js?v=${encodeURIComponent(version)}`, { scope: '/', updateViaCache: 'none' })
        .then((registration) => {
          registration.addEventListener('updatefound', () => {
            const next = registration.installing
            next?.addEventListener('statechange', () => {
              if (next.state === 'installed') registration.waiting?.postMessage({ type: 'SKIP_WAITING' })
            })
          })
          // Keep the worker fresh while the app is open (mobile browsers keep tabs alive for days).
          const update = () => registration.update().catch(() => {})
          setInterval(update, 60_000)
          document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') update() })
        })
        .catch(() => {})
    } catch {}
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'navigate' && typeof e.data.url === 'string') navigateTo(e.data.url)
    })
  }
  if (sessionStorage.getItem(FLAG)) {
    sessionStorage.removeItem(FLAG)
    setTimeout(() => toast.push({ title: 'Freshly updated', text: 'You are on the newest version of Moltis.', tone: 'accent' }), 800)
  }

  const push = usePush()
  if (push.supported) {
    push.refresh().then(() => push.reportPresence(true)).catch(() => {})
    document.addEventListener('visibilitychange', () => push.reportPresence())
    useRouter().afterEach(() => push.reportPresence())
  }
})
