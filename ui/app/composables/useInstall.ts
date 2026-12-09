const DISMISS_KEY = 'moltis-install-dismissed'
const SNOOZE_MS = 14 * 24 * 3600 * 1000

interface PwaLike {
  isPWAInstalled?: boolean
  showInstallPrompt?: boolean
  install?: () => Promise<unknown>
}

/** Install-to-home-screen state. Android/desktop use the native prompt; iOS gets instructions. */
export function useInstall() {
  const pwa = useNuxtApp().$pwa as PwaLike | undefined
  const dismissedAt = useLocalStorage<number>(DISMISS_KEY, 0)
  const standalone = useMediaQuery('(display-mode: standalone)')
  const isIOS = computed(() => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  const installed = computed(() => standalone.value || (navigator as Navigator & { standalone?: boolean }).standalone === true || !!pwa?.isPWAInstalled)
  const canInstall = computed(() => !installed.value && (!!pwa?.showInstallPrompt || isIOS.value))
  const shouldPrompt = computed(() => canInstall.value && Date.now() - dismissedAt.value > SNOOZE_MS)

  async function install() {
    if (pwa?.showInstallPrompt && pwa.install) await pwa.install()
    else dismissedAt.value = Date.now()
  }
  function dismiss() {
    dismissedAt.value = Date.now()
  }
  return { installed, canInstall, shouldPrompt, isIOS, install, dismiss }
}
