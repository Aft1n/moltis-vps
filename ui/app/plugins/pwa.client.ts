// PWA glue: "updated" toast after an auto-update reload, push state + presence reporting.
export default defineNuxtPlugin(() => {
  const toast = useToast()
  const FLAG = 'moltis-sw-updated'

  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller
    // A new worker replaced the old one mid-session: reload once so the page uses the new build.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return
      if (sessionStorage.getItem('moltis-sw-reloaded')) return
      sessionStorage.setItem('moltis-sw-reloaded', '1')
      sessionStorage.setItem(FLAG, '1')
      setTimeout(() => location.reload(), 300)
    })
    // Keep the worker fresh while the app is open (mobile browsers keep tabs alive for days).
    const update = () => navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {})
    setInterval(update, 60_000)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') update() })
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
