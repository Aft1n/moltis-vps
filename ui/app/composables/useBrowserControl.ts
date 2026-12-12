import type { MaybeRefOrGetter } from 'vue'
import { moltis } from '~/core/rpc'
import { errMsg } from '~/api/shared'
import { ACTIVE_REF_SCRIPT, keyScript, normalizeBrowserUrl, pickElement, pointClickScript, screenshotSrc } from '~/utils/browser'
import { browserHost } from '~/composables/useBrowserHandoff'
import type { BrowserAction, BrowserKey, BrowserRefElement, BrowserResponse } from '~/utils/browser'

export interface BrowserControlOptions {
  /** Browser session id from the agent's `browser.request` response, exposed as `session_id`. */
  sessionId?: MaybeRefOrGetter<string | null | undefined>
  /** Screenshot refresh cadence while the view is open. */
  pollMs?: number
}

/**
 * Drive the gateway browser session behind the `browser.request` RPC.
 * Actions need an existing `session_id`; `openUrl` creates a UI-owned session
 * when there is none (the handoff flow, never the agent's page).
 */
export function useBrowserControl(options: BrowserControlOptions = {}) {
  const sessionId = ref(toValue(options.sessionId) || '')
  const screenshot = shallowRef<string | null>(null)
  const dpr = ref(1)
  const pageUrl = ref('')
  const pageTitle = ref('')
  const pending = ref(true)
  const busy = ref(false)
  /** A UI-owned session is being created/navigated; the pane is not Inactive yet. */
  const opening = ref(false)
  const error = ref<string | null>(null)
  const focusedRef = ref<number | null>(null)
  const active = computed(() => !!sessionId.value)

  /** Polling: calm by default, fast for 6s after any action while the page settles. */
  const FAST_MS = 450
  const BURST_MS = 6000
  let timer: number | null = null
  let polling = false
  let ticking = false
  let fastUntil = 0
  const visible = ref(typeof document === 'undefined' || document.visibilityState === 'visible')

  watch(
    () => toValue(options.sessionId) || '',
    (id) => {
      if (id === sessionId.value) return
      sessionId.value = id
      screenshot.value = null
      pending.value = true
      focusedRef.value = null
      if (!id) {
        error.value = null
        return
      }
      void load()
    },
  )

  /** Gateway/browser failures the user can act on, in their words. */
  function browserErrorText(e: unknown): string {
    const raw = errMsg(e, 'Could not open the browser')
    if (/pool exhausted|no browser instances|max_instances|memory limit/i.test(raw))
      return `${raw} — close the other browser (Kill) or wait ~60s for it to idle out, then retry.`
    if (/not connected|disconnected/i.test(raw) || moltis.state.status === 'unauthorized')
      return moltis.state.status === 'unauthorized'
        ? 'Your Moltis session expired — reload the page and sign in again.'
        : 'Not connected to Moltis — retry in a moment, or reload the page.'
    if (/browser support is disabled|unknown method/i.test(raw))
      return 'Browser automation is disabled on the server (tools.browser.enabled=false).'
    return raw
  }

  /** A page that loaded without a socket (failed auth fetch, background tab) never retries on its own. */
  async function ensureConnection(timeoutMs = 5000) {
    if (moltis.state.status === 'connected') return
    moltis.connect()
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (String(moltis.state.status) === 'connected') return
      await new Promise((resolve) => setTimeout(resolve, 150))
    }
    throw new Error(moltis.state.status === 'unauthorized' ? 'unauthorized' : 'not connected')
  }

  function apply(res: BrowserResponse) {
    if (res.screenshot) {
      screenshot.value = screenshotSrc(res.screenshot)
      if (res.screenshot_scale && res.screenshot_scale > 0) dpr.value = res.screenshot_scale
    }
    if (res.snapshot) {
      if (res.snapshot.url) pageUrl.value = res.snapshot.url
      if (res.snapshot.title) pageTitle.value = res.snapshot.title
    }
    if (res.url) pageUrl.value = res.url
    if (typeof res.title === 'string' && res.title) pageTitle.value = res.title
    const info = res.result as { url?: string; title?: string } | null
    if (info && typeof info === 'object') {
      if (typeof info.url === 'string') pageUrl.value = info.url
      if (typeof info.title === 'string') pageTitle.value = info.title
    }
  }

  async function call(action: BrowserAction, timeoutMs = 60000): Promise<BrowserResponse> {
    if (!sessionId.value) throw new Error('No browser session')
    await ensureConnection()
    const res = await moltis.rpc<BrowserResponse>(
      'browser.request',
      { session_id: sessionId.value, ...action },
      timeoutMs,
    )
    if (!res.success) throw new Error(res.error || 'Browser action failed')
    apply(res)
    return res
  }

  async function load() {
    if (!sessionId.value || ticking) return
    ticking = true
    try {
      await call({ action: 'evaluate', code: '({url: location.href, title: document.title})' })
      await call({ action: 'screenshot' })
      error.value = null
    } catch (e) {
      error.value = browserErrorText(e)
    } finally {
      pending.value = false
      ticking = false
    }
  }

  async function act(action: BrowserAction) {
    if (busy.value || !sessionId.value) return
    busy.value = true
    error.value = null
    try {
      await call(action)
      await load()
      burst()
    } catch (e) {
      error.value = browserErrorText(e)
    } finally {
      busy.value = false
    }
  }

  /** Open a UI-owned browser session at `raw` (the handoff flow); reuses the current one. */
  async function openUrl(raw: string) {
    const url = normalizeBrowserUrl(raw)
    if (!url) {
      error.value = 'That does not look like a web address.'
      return
    }
    if (sessionId.value) {
      focusedRef.value = null
      await act({ action: 'navigate', url })
      return
    }
    if (busy.value || opening.value) return
    busy.value = true
    opening.value = true
    error.value = null
    try {
      await ensureConnection()
      const res = await moltis.rpc<BrowserResponse>('browser.request', { action: 'navigate', url }, 60000)
      if (!res.success) throw new Error(res.error || 'Could not open that page')
      if (!res.session_id) throw new Error('The gateway did not return a browser session id.')
      sessionId.value = res.session_id
      apply(res)
      await load()
      burst()
    } catch (e) {
      error.value = browserErrorText(e)
    } finally {
      opening.value = false
      busy.value = false
      pending.value = false
    }
  }

  /** Title + final URL + up to 1500 chars of visible text, for the user's chat message. */
  async function pageDigest(): Promise<string> {
    if (!sessionId.value) throw new Error('No browser session')
    let snap: BrowserResponse['snapshot'] = null
    try {
      const res = await call({ action: 'snapshot' })
      snap = res.snapshot ?? null
    } catch {
      // The address and title we already polled are still worth sending.
    }
    const url = snap?.url || pageUrl.value || '(unknown)'
    const title = snap?.title || pageTitle.value || browserHost(url)
    const text = (snap?.content || '').replace(/\s+/g, ' ').trim().slice(0, 1500)
    return [
      'Bot check solved by user in UI browser',
      `Title: ${title}`,
      `URL: ${url}`,
      text ? `Page text:\n${text}` : 'Page text: (could not read the page body)',
    ].join('\n')
  }

  function navigate(raw: string) {
    const url = normalizeBrowserUrl(raw)
    if (!url) {
      error.value = 'That does not look like a web address.'
      return
    }
    focusedRef.value = null
    void act({ action: 'navigate', url })
  }

  function back() {
    focusedRef.value = null
    void act({ action: 'back' })
  }

  function reload() {
    focusedRef.value = null
    void act({ action: 'refresh' })
  }

  /** `x`/`y` are CSS viewport pixels (BrowserView divides screenshot pixels by `dpr`). */
  async function clickPoint(x: number, y: number) {
    if (busy.value || !sessionId.value) return
    busy.value = true
    error.value = null
    try {
      let target: BrowserRefElement | null = null
      try {
        const snap = await call({ action: 'snapshot' })
        target = pickElement(snap.snapshot?.elements ?? [], x, y)
      } catch {
        target = null
      }
      if (target) {
        await call({ action: 'click', ref_: target.ref_ })
        focusedRef.value = target.ref_
      } else {
        const fallback = await call({ action: 'evaluate', code: pointClickScript(x, y) })
        const result = Number(fallback.result)
        if (!Number.isFinite(result) || result === 0) throw new Error('Nothing clickable at that point.')
      }
      await load()
      burst()
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      busy.value = false
    }
  }

  async function typeText(text: string) {
    if (!text || busy.value || !sessionId.value) return
    busy.value = true
    error.value = null
    try {
      let ref = focusedRef.value
      if (!ref) {
        const res = await call({ action: 'evaluate', code: ACTIVE_REF_SCRIPT })
        ref = Number(res.result)
        if (!Number.isFinite(ref) || ref <= 0) throw new Error('Click a text field in the screenshot first.')
      }
      await call({ action: 'type', ref_: ref, text })
      await load()
      burst()
    } catch (e) {
      error.value = errMsg(e)
    } finally {
      busy.value = false
    }
  }

  function pressKey(key: BrowserKey) {
    void act({ action: 'evaluate', code: keyScript(key) })
  }

  function scrollBy(y: number) {
    void act({ action: 'scroll', y })
  }

  function pollDelay(): number {
    return Date.now() < fastUntil ? FAST_MS : (options.pollMs ?? 1500)
  }

  function arm() {
    if (!polling || timer !== null) return
    timer = window.setTimeout(() => {
      timer = null
      // Polling pauses with the tab hidden; work resumes on the next visible tick.
      if (document.visibilityState === 'visible') void load()
      arm()
    }, pollDelay())
  }

  /** An action usually settles in a few hundred ms: look closely for BURST_MS, then back off. */
  function burst() {
    fastUntil = Date.now() + BURST_MS
    if (!polling) return
    clearTimeout(timer ?? undefined)
    timer = null
    arm()
  }

  function onVisibility() {
    visible.value = document.visibilityState === 'visible'
    if (!visible.value || !polling) return
    clearTimeout(timer ?? undefined)
    timer = null
    void load()
    arm()
  }

  function start() {
    if (polling) return
    polling = true
    visible.value = document.visibilityState === 'visible'
    void load()
    arm()
  }

  function stop() {
    polling = false
    clearTimeout(timer ?? undefined)
    timer = null
  }

  /**
   * Stop polling, then close the session so Chromium exits now instead of
   * waiting out the gateway's idle timeout. Closing an agent-owned session is
   * deliberate: the agent's next browser call relaunches on the same id.
   */
  async function close(): Promise<boolean> {
    stop()
    const id = sessionId.value
    if (!id) return false
    sessionId.value = ''
    screenshot.value = null
    focusedRef.value = null
    try {
      await moltis.rpc<BrowserResponse>('browser.request', { session_id: id, action: 'close' }, 15000)
    } catch {
      // Already gone; the pool sweeps it anyway.
    }
    return true
  }

  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
  onScopeDispose(() => {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    stop()
  })

  return {
    sessionId,
    screenshot,
    dpr,
    pageUrl,
    pageTitle,
    pending,
    busy,
    opening,
    error,
    focusedRef,
    active,
    visible,
    load,
    start,
    stop,
    close,
    navigate,
    back,
    reload,
    openUrl,
    pageDigest,
    clickPoint,
    typeText,
    pressKey,
    scrollBy,
  }
}
