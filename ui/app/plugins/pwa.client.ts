// PWA glue: "updated" toast after an auto-update reload, push state + presence reporting.
export default defineNuxtPlugin(() => {
  const toast = useToast()
  const FLAG = 'moltis-sw-updated'

  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) sessionStorage.setItem(FLAG, '1')
    })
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
