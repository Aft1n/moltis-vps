const DISMISS_KEY = 'moltis-install-dismissed'
const SNOOZE_MS = 14 * 24 * 3600 * 1000

// beforeinstallprompt fires once, before any composable is called, so it is captured at module scope
// (one listener for all callers). Deliberately not a Nuxt plugin: `$pwa` is already provided by
// @vite-pwa/nuxt, and a second `provide: { pwa }` throws "Cannot redefine property: $pwa".
const installPrompt = shallowRef(false)
let deferred: (Event & { prompt: () => Promise<void>; userChoice?: Promise<unknown> }) | null = null
if (import.meta.client) {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as Event & { prompt: () => Promise<void> }
    installPrompt.value = true
  })
  window.addEventListener('appinstalled', () => { deferred = null; installPrompt.value = false })
}

interface PwaLike {
  isPWAInstalled?: boolean
}

/** Install-to-home-screen state. Android/desktop use the native prompt; iOS gets instructions. */
export function useInstall() {
  const pwa = useNuxtApp().$pwa as PwaLike | undefined
  const dismissedAt = useLocalStorage<number>(DISMISS_KEY, 0)
  const standalone = useMediaQuery('(display-mode: standalone)')
  const isIOS = computed(() => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  const installed = computed(() => standalone.value || (navigator as Navigator & { standalone?: boolean }).standalone === true || !!pwa?.isPWAInstalled)
  const canInstall = computed(() => !installed.value && (installPrompt.value || isIOS.value))
  const shouldPrompt = computed(() => canInstall.value && Date.now() - dismissedAt.value > SNOOZE_MS)

  async function install() {
    const prompt = deferred
    if (prompt) {
      deferred = null
      installPrompt.value = false
      await prompt.prompt()
      await prompt.userChoice?.catch?.(() => {})
      return
    }
    dismissedAt.value = Date.now()
  }
  function dismiss() {
    dismissedAt.value = Date.now()
  }
  return { installed, canInstall, shouldPrompt, isIOS, install, dismiss }
}
