// Shared handoff state between a `browser` GenUI block (in the chat) and the
// Canvas browser pane / pop-up overlay / standalone portal window. One UI-owned
// browser.request session is reused per tab.
export const BROWSER_OPEN_EVENT = 'canvas:browser-open'
export const PORTAL_CHANNEL = 'moltis-portal'
/** Where the human hands back: docked panel, overlay in this tab, or a pop-up window. */
export type BrowserHandoffMode = 'panel' | 'modal' | 'window'

export interface BrowserHandoffRequest {
  url: string
  title?: string
  reason?: string
  site?: string
  /** Chat the digest belongs to (the portal posts it there). */
  chatKey?: string
  /** Resolved-card id, so Done marks the card answered. */
  blockId?: string
  /** How the user asked to open it; written by `open`. */
  mode?: BrowserHandoffMode
}

interface BrowserHandoffState {
  request: BrowserHandoffRequest | null
  sessionId: string
  /** Bumped on every open so the dock remounts the pane and re-navigates. */
  nonce: number
  /** True from Solve until the pane has a session or a failure to show. */
  opening: boolean
  digests: Record<string, string>
}

const MODE_KEY = 'moltis:portal-mode'

const state = reactive<BrowserHandoffState>({ request: null, sessionId: '', nonce: 0, opening: false, digests: {} })

/** Host for display/caching; tolerates a malformed URL. */
export function browserHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function storedMode(): BrowserHandoffMode {
  try {
    const m = localStorage.getItem(MODE_KEY)
    if (m === 'panel' || m === 'modal' || m === 'window') return m
  } catch { /* private mode */ }
  return 'panel'
}

function rememberMode(mode: BrowserHandoffMode) {
  try { localStorage.setItem(MODE_KEY, mode) } catch { /* private mode */ }
}

function portalHref(request: BrowserHandoffRequest): string {
  const query = new URLSearchParams({ url: request.url, chat: request.chatKey || 'main' })
  if (request.title) query.set('title', request.title)
  if (request.reason) query.set('reason', request.reason)
  return `/portal?${query}`
}

export function useBrowserHandoff() {
  function open(request: BrowserHandoffRequest, mode: BrowserHandoffMode = request.mode ?? storedMode()) {
    // A blocked pop-up (or no browser) falls back to the in-tab overlay, which always works.
    if (mode === 'window') {
      const popup = typeof window === 'undefined'
        ? null
        : window.open(portalHref(request), 'moltis-portal', 'popup,width=1100,height=800')
      if (popup) {
        rememberMode('window')
        state.request = { ...request, mode: 'window' }
        state.opening = false
        state.nonce++
        return
      }
      mode = 'modal'
    }
    rememberMode(mode)
    state.request = { ...request, mode }
    state.opening = true
    const nonce = ++state.nonce
    // No pane/modal (or nothing listening) must not leave the card stuck on "Opening…".
    setTimeout(() => { if (state.nonce === nonce) state.opening = false }, 25000)
    if (mode === 'panel' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(BROWSER_OPEN_EVENT, { detail: state.request }))
    }
  }

  function digestFor(url: string): string | undefined {
    return state.digests[browserHost(url)]
  }

  function noteDigest(url: string, text: string) {
    if (!url) return
    state.digests[browserHost(url)] = text
  }

  return { state, open, digestFor, noteDigest }
}
