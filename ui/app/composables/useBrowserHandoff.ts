// Shared handoff state between a `browser` GenUI block (in the chat) and the
// Canvas browser pane. One UI-owned browser.request session is reused per tab.
export const BROWSER_OPEN_EVENT = 'canvas:browser-open'

export interface BrowserHandoffRequest {
  url: string
  title?: string
  reason?: string
  site?: string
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

const state = reactive<BrowserHandoffState>({ request: null, sessionId: '', nonce: 0, opening: false, digests: {} })

/** Host for display/caching; tolerates a malformed URL. */
export function browserHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function useBrowserHandoff() {
  function open(request: BrowserHandoffRequest) {
    state.request = request
    state.opening = true
    const nonce = ++state.nonce
    // No dock (or nothing listening) must not leave the card stuck on "Opening…".
    setTimeout(() => { if (state.nonce === nonce) state.opening = false }, 25000)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(BROWSER_OPEN_EVENT, { detail: request }))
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
