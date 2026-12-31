import type { MaybeRefOrGetter } from 'vue'
import { moltis } from '~/core/rpc'
import { errMsg } from '~/api/shared'
import { browserDoneDigest, normalizeBrowserUrl, screenshotSrc } from '~/utils/browser'

export interface BrowserPage {
  id: string
  port: number
  url: string
  title: string
}

export interface BrowserControlOptions {
  /** Open (or navigate to) this page in a tab of the already-running browser. */
  url?: MaybeRefOrGetter<string | null | undefined>
  /** Frame refresh cadence while the view is open. */
  pollMs?: number
}

interface OpenResponse {
  session: string
  targetId: string
  url: string
  title: string
  width: number
  height: number
  scale: number
  ownedTab: boolean
}

interface FrameResponse {
  ok: true
  screenshot: string
  width: number
  height: number
  scale: number
  url: string
  title: string
  stale?: boolean
}

interface BridgeResult<T> {
  ok: boolean
  status: number
  data: (T & { error?: string }) | null
}

const BASE = '/browser-bridge'

async function bridge<T>(path: string, init?: { method?: 'GET' | 'POST'; body?: unknown }): Promise<BridgeResult<T>> {
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: init?.method ?? 'GET',
      credentials: 'same-origin',
      headers: init?.body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    })
    let data: unknown = null
    try { data = await res.json() } catch { data = null }
    return { ok: res.ok, status: res.status, data: data as (T & { error?: string }) | null }
  } catch {
    return { ok: false, status: 0, data: null }
  }
}

/**
 * Drive the /browser-bridge HTTP endpoints against the ALREADY-RUNNING Chromium.
 * `BrowserControl` owns the bridge session lifecycle; nothing here closes the
 * browser process — detaching only forgets the bridge session (and optionally
 * closes a tab the bridge itself opened).
 */
export function useBrowserControl(options: BrowserControlOptions = {}) {
  const session = ref('')
  const targetId = ref('')
  const ownedTab = ref(false)
  const screenshot = shallowRef<string | null>(null)
  const dpr = ref(1)
  const pageUrl = ref('')
  const pageTitle = ref('')
  const viewportWidth = ref(0)
  const viewportHeight = ref(0)
  const pending = ref(true)
  const opening = ref(false)
  const error = ref<string | null>(null)
  const pages = ref<BrowserPage[]>([])
  /** Gateway session we cold-started ourselves (never the agent's browser session). */
  let startedGatewayId = ''
  const busyCount = ref(0)
  const busy = computed(() => busyCount.value > 0)
  const active = computed(() => !!session.value)
  const visible = ref(typeof document === 'undefined' || document.visibilityState === 'visible')

  const DEFAULT_POLL_MS = 700
  const BURST_POLL_MS = 350
  const BURST_MS = 5000
  let timer: number | null = null
  let pagesTimer: number | null = null
  let polling = false
  let frameInFlight = false
  let fastUntil = 0
  let reattachPending = false

  /** FIFO promise queue: rapid clicks/keys run in order instead of being dropped. */
  let queue: Promise<unknown> = Promise.resolve()
  function enqueue<T>(fn: () => Promise<T>): Promise<T> {
    busyCount.value++
    const run = () => fn().finally(() => { busyCount.value-- })
    const next = queue.then(run, run)
    queue = next.then(() => {}, () => {})
    return next
  }

  /** Gateway/bridge failures the user can act on, in their words. */
  function browserErrorText(e: unknown): string {
    const raw = errMsg(e, 'Could not open the browser')
    if (/pool exhausted|no browser instances|max_instances|memory limit/i.test(raw))
      return `${raw} — close the other browser or wait ~60s for it to idle out, then retry.`
    if (/not connected|disconnected/i.test(raw) || moltis.state.status === 'unauthorized')
      return moltis.state.status === 'unauthorized'
        ? 'Your Moltis session expired — reload the page and sign in again.'
        : 'Not connected to Moltis — retry in a moment, or reload the page.'
    if (/browser support is disabled|unknown method/i.test(raw))
      return 'Browser automation is disabled on the server (tools.browser.enabled=false).'
    if (/no_live_browser/i.test(raw))
      return 'No browser is running yet — the agent needs to open a page first.'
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

  /** Cold-start only: the bridge reported no live browser, so ask the gateway to launch one. */
  async function coldStart(url: string) {
    await ensureConnection()
    const res = await moltis.rpc<{ success?: boolean; error?: string | null; session_id?: string }>(
      'browser.request',
      { action: 'navigate', url },
      60000,
    )
    if (res && res.success === false) throw new Error(res.error || 'Could not start the browser')
    if (res?.session_id) startedGatewayId = res.session_id
  }

  async function refreshPages(): Promise<BrowserPage[]> {
    const res = await bridge<{ pages?: BrowserPage[] }>('/pages')
    if (res.ok && Array.isArray(res.data?.pages)) pages.value = res.data.pages
    return pages.value
  }

  function applyFrame(data: FrameResponse) {
    if (data.screenshot) screenshot.value = screenshotSrc(data.screenshot)
    if (data.scale > 0) dpr.value = data.scale
    if (data.width > 0) viewportWidth.value = data.width
    if (data.height > 0) viewportHeight.value = data.height
    if (data.url) pageUrl.value = data.url
    if (typeof data.title === 'string') pageTitle.value = data.title
  }

  /** POST /open; on 503 (no Chromium yet) cold-starts via Moltis RPC, then retries attaching. */
  async function openSession(request: { url?: string; newTab?: boolean; targetId?: string }): Promise<OpenResponse> {
    const res = await bridge<OpenResponse>('/open', { method: 'POST', body: request })
    if (res.ok && res.data?.session) return res.data
    const code = res.data?.error
    if (res.status !== 503 || (code && code !== 'no_live_browser')) {
      throw new Error(code || `Could not open the browser (${res.status || 'network error'})`)
    }
    await coldStart(request.url || 'about:blank')
    // The cold-start RPC already navigated a tab; attach to the best existing tab
    // instead of opening the URL a second time.
    const delays = [300, 600, 1000, 1500, 2000, 2500]
    let lastError = 'no_live_browser'
    for (const delay of delays) {
      const wait = Promise.withResolvers<void>()
      setTimeout(wait.resolve, delay)
      await wait.promise
      const retry = await bridge<OpenResponse>('/open', { method: 'POST', body: { newTab: false } })
      if (retry.ok && retry.data?.session) return retry.data
      lastError = retry.data?.error || `Could not attach to the browser (${retry.status || 'network error'})`
      if (retry.status === 503) continue
      break
    }
    throw new Error(lastError)
  }

  async function attach(request: { url?: string; newTab?: boolean; targetId?: string }): Promise<boolean> {
    if (opening.value) return false
    opening.value = true
    pending.value = true
    error.value = null
    try {
      const data = await openSession(request)
      session.value = data.session
      targetId.value = data.targetId || ''
      ownedTab.value = !!data.ownedTab
      if (data.url) pageUrl.value = data.url
      if (typeof data.title === 'string') pageTitle.value = data.title
      if (data.width > 0) viewportWidth.value = data.width
      if (data.height > 0) viewportHeight.value = data.height
      if (data.scale > 0) dpr.value = data.scale
      pending.value = false
      error.value = null
      if (polling) arm()
      void refreshPages()
      void refreshFrame()
      return true
    } catch (e) {
      error.value = browserErrorText(e)
      pending.value = false
      return false
    } finally {
      opening.value = false
    }
  }

  async function attachInitial() {
    const raw = toValue(options.url)
    if (raw) {
      const url = normalizeBrowserUrl(raw)
      if (!url) {
        error.value = 'That does not look like a web address.'
        opening.value = false
        pending.value = false
        return
      }
      await attach({ url, newTab: true })
      return
    }
    const live = await refreshPages()
    if (live.length && await attach({ targetId: live[0]!.id, newTab: false })) return
    if (!session.value) await attach({})
  }

  async function refreshFrame(): Promise<void> {
    const id = session.value
    if (!id || frameInFlight) return
    frameInFlight = true
    try {
      const res = await bridge<FrameResponse>(`/frame?session=${encodeURIComponent(id)}`)
      if (session.value !== id) return
      if (res.ok && res.data) {
        applyFrame(res.data)
        error.value = null
        pending.value = false
        return
      }
      if (res.status === 404 && res.data?.error === 'unknown_session') {
        session.value = ''
        targetId.value = ''
        ownedTab.value = false
        reattachPending = true
        return
      }
      // Transient bridge error: keep the last screenshot visible.
    } finally {
      frameInFlight = false
    }
    if (reattachPending) {
      reattachPending = false
      await attachInitial()
    }
  }

  function pollDelay(): number {
    return Date.now() < fastUntil ? BURST_POLL_MS : (options.pollMs ?? DEFAULT_POLL_MS)
  }

  function arm() {
    if (!polling || timer !== null) return
    timer = window.setTimeout(() => {
      timer = null
      if (document.visibilityState === 'visible' && session.value) void refreshFrame()
      arm()
    }, pollDelay())
  }

  function armPages() {
    if (!polling || pagesTimer !== null) return
    pagesTimer = window.setTimeout(() => {
      pagesTimer = null
      if (document.visibilityState === 'visible') void refreshPages()
      armPages()
    }, 4000)
  }

  /** An action usually settles in a few hundred ms: look closely for BURST_MS, then back off. */
  function burst() {
    fastUntil = Date.now() + BURST_MS
    if (!polling) return
    clearTimeout(timer ?? undefined)
    timer = null
    arm()
  }

  async function runAction(body: Record<string, unknown>): Promise<boolean> {
    const id = session.value
    if (!id) return false
    error.value = null
    try {
      const res = await bridge<{ ok?: boolean }>('/action', { method: 'POST', body: { session: id, ...body } })
      if (!res.ok || res.data?.ok === false)
        throw new Error(res.data?.error || `Browser action failed (${res.status || 'network error'})`)
      burst()
      void refreshFrame()
      return true
    } catch (e) {
      error.value = browserErrorText(e)
      return false
    }
  }

  function act(body: Record<string, unknown>): Promise<boolean> {
    return enqueue(() => runAction(body))
  }

  function clickPoint(x: number, y: number, button: 'left' | 'right' | 'middle' = 'left') {
    return act({ type: 'click', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, button })
  }

  function typeText(text: string) {
    if (!text) return Promise.resolve(false)
    return act({ type: 'type', text })
  }

  function pressKey(key: string) {
    return act({ type: 'key', key })
  }

  function scrollBy(deltaY: number, deltaX = 0, x?: number, y?: number) {
    const body: Record<string, unknown> = { type: 'scroll', deltaY, deltaX }
    if (x !== undefined) body.x = x
    if (y !== undefined) body.y = y
    return act(body)
  }

  function navigate(raw: string) {
    const url = normalizeBrowserUrl(raw)
    if (!url) {
      error.value = 'That does not look like a web address.'
      return Promise.resolve(false)
    }
    if (!session.value) return attach({ url, newTab: true })
    return act({ type: 'navigate', url })
  }

  function back() { return act({ type: 'back' }) }
  function forward() { return act({ type: 'forward' }) }
  function reload() { return act({ type: 'reload' }) }

  function setViewport(width: number, height: number, mobile = false) {
    if (!(width > 0) || !(height > 0)) return Promise.resolve(false)
    return act({ type: 'viewport', width: Math.round(width), height: Math.round(height), mobile })
  }

  async function detachSession(id: string, closeTab: boolean) {
    try {
      await bridge('/detach', { method: 'POST', body: { session: id, closeTab } })
    } catch {
      // Bridge gone; the session expires on its own.
    }
  }

  /** Forget the bridge session. Never kills the browser; `closeTab` only closes bridge-owned tabs. */
  async function detach(closeTab = false): Promise<void> {
    stop()
    const id = session.value
    const canClose = closeTab && ownedTab.value
    session.value = ''
    targetId.value = ''
    ownedTab.value = false
    startedGatewayId = ''
    if (id) await detachSession(id, canClose)
  }

  /**
   * Done: detach, then close the gateway session only if we cold-started it
   * ourselves (no browser was running). That flushes cookies to the shared
   * profile; an agent-owned browser is left untouched.
   */
  async function finish(): Promise<void> {
    const gatewayId = startedGatewayId
    await detach(false)
    if (!gatewayId) return
    try {
      await ensureConnection()
      await moltis.rpc('browser.request', { session_id: gatewayId, action: 'close' }, 15000)
    } catch {
      // Gateway already swept it.
    }
  }

  /** Switch to another live tab; keeps polling alive and forgets the old session. */
  async function attachTo(id: string) {
    if (!id || id === targetId.value) return
    const old = session.value
    const ok = await attach({ targetId: id, newTab: false })
    if (ok && old && old !== session.value) void detachSession(old, false)
  }

  /** Close the tab the bridge opened for us (never the browser), then attach to another live page. */
  async function closeTab(): Promise<void> {
    const id = session.value
    if (!id || !ownedTab.value) return
    session.value = ''
    targetId.value = ''
    ownedTab.value = false
    screenshot.value = null
    await detachSession(id, true)
    const live = await refreshPages()
    if (live.length) await attach({ targetId: live[0]!.id, newTab: false })
  }

  /** Done digest for the chat: browser stays open for the agent. */
  function pageDigest(): string {
    return browserDoneDigest(pageTitle.value, pageUrl.value)
  }

  function onVisibility() {
    visible.value = document.visibilityState === 'visible'
    if (!visible.value || !polling) return
    clearTimeout(timer ?? undefined)
    timer = null
    void refreshFrame()
    arm()
  }

  function start() {
    if (polling) return
    polling = true
    visible.value = document.visibilityState === 'visible'
    void attachInitial()
    arm()
    armPages()
  }

  function stop() {
    polling = false
    clearTimeout(timer ?? undefined)
    clearTimeout(pagesTimer ?? undefined)
    timer = null
    pagesTimer = null
  }

  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
  onScopeDispose(() => {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
    stop()
  })

  return {
    session,
    targetId,
    ownedTab,
    screenshot,
    dpr,
    pageUrl,
    pageTitle,
    viewportWidth,
    viewportHeight,
    pending,
    busy,
    opening,
    error,
    pages,
    active,
    visible,
    refreshPages,
    refreshFrame,
    attachInitial,
    attachTo,
    closeTab,
    detach,
    finish,
    navigate,
    back,
    forward,
    reload,
    setViewport,
    pageDigest,
    clickPoint,
    typeText,
    pressKey,
    scrollBy,
    start,
    stop,
  }
}
